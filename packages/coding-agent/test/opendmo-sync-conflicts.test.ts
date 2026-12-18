import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import spawn from "cross-spawn";
import { afterAll, describe, expect, it } from "vitest";
import { syncRepo } from "../src/opendmo/cli.ts";

// B3 regression (2026-07-12 live walk, scenario 29): two machines raced the
// same backlog pickup; the loser's pull conflicted, and rerunning sync (as
// the error message instructs) staged git's conflict markers and PUSHED
// unparseable yaml to the hub — every machine's task surface broke.
// syncRepo now resolves merges SEMANTICALLY: hub wins for task state,
// append-only union for activity logs, hard refusal for anything else.

const root = mkdtempSync(join(tmpdir(), "opendmo-sync-race-"));

function gitOk(cwd: string, ...args: string[]): void {
	const result = spawn.sync("git", args, { cwd, encoding: "utf8" });
	expect(result.status, `git ${args.join(" ")} in ${cwd}:\n${result.stderr}`).toBe(0);
}

function makeOffice(name: string): { hub: string; a: string; b: string } {
	const hub = join(root, `${name}-hub`);
	gitOk(root, "init", "-q", "--bare", "--initial-branch=main", hub);
	const seed = join(root, `${name}-seed`);
	gitOk(root, "clone", "-q", hub, seed);
	gitOk(seed, "config", "user.name", "seed");
	gitOk(seed, "config", "user.email", "seed@dmo");
	const task = ["id: t-race", "title: Sweep", "workflow: task", "state: queued", "department_id: catalog", ""].join(
		"\n",
	);
	spawn.sync("mkdir", ["-p", join(seed, "system", "tasks"), join(seed, "system", "activity")]);
	writeFileSync(join(seed, "system", "entity.md"), "# Seed Office\n");
	writeFileSync(join(seed, "system", "tasks", "t-race.yaml"), task);
	writeFileSync(join(seed, "system", "activity", "log.jsonl"), '{"seed":true}\n');
	gitOk(seed, "add", "-A");
	gitOk(seed, "commit", "-qm", "seed");
	gitOk(seed, "push", "-q", "origin", "main");
	const a = join(root, `${name}-a`);
	const b = join(root, `${name}-b`);
	for (const clone of [a, b]) {
		gitOk(root, "clone", "-q", hub, clone);
		gitOk(clone, "config", "user.name", clone.endsWith("-a") ? "jood" : "yazeed");
		gitOk(clone, "config", "user.email", "x@dmo");
		writeFileSync(
			join(clone, "me.md"),
			`---\nemployee_id: "${clone.endsWith("-a") ? "4150" : "4151"}"\nname: ${clone.endsWith("-a") ? "Jood" : "Yazeed"}\n---\n`,
		);
	}
	return { hub, a, b };
}

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

describe("sync conflict semantics (B3)", () => {
	it("the pickup-race loser converges to the hub's task state — no markers, one run", () => {
		const { a, b } = makeOffice("pickup");
		// Both machines claim the same card.
		writeFileSync(
			join(a, "system", "tasks", "t-race.yaml"),
			'id: t-race\ntitle: Sweep\nworkflow: task\nstate: assigned\ndepartment_id: catalog\nowner_employee_id: "4150"\n',
		);
		expect(syncRepo(a).pushed).toBe(true); // Jood's push lands first
		writeFileSync(
			join(b, "system", "tasks", "t-race.yaml"),
			'id: t-race\ntitle: Sweep\nworkflow: task\nstate: assigned\ndepartment_id: catalog\nowner_employee_id: "4151"\n',
		);
		const lost = syncRepo(b); // Yazeed's sync hits the conflict — must self-heal
		expect(lost.conflict).toBeUndefined();
		expect(lost.pushed).toBe(true);
		const file = readFileSync(join(b, "system", "tasks", "t-race.yaml"), "utf8");
		expect(file).not.toContain("<<<<<<<");
		expect(file.match(/owner_employee_id/g)).toHaveLength(1);
		expect(file).toContain('"4150"'); // the hub's winner
	});

	it("conflicting activity logs union both sides (append-only)", () => {
		const { a, b } = makeOffice("logs");
		writeFileSync(join(a, "system", "activity", "log.jsonl"), '{"seed":true}\n{"from":"a"}\n');
		expect(syncRepo(a).pushed).toBe(true);
		writeFileSync(join(b, "system", "activity", "log.jsonl"), '{"seed":true}\n{"from":"b"}\n');
		const merged = syncRepo(b);
		expect(merged.conflict).toBeUndefined();
		expect(merged.pushed).toBe(true);
		const log = readFileSync(join(b, "system", "activity", "log.jsonl"), "utf8");
		expect(log).toContain('{"from":"a"}');
		expect(log).toContain('{"from":"b"}');
		expect(log).not.toContain("<<<<<<<");
	});

	it("push contention reports busy (sync again), never a merge conflict to resolve", () => {
		// S95 storm (2026-07-13 live walk): 13 concurrent syncs; losers of the
		// second push race got the busy text wrapped in the merge-conflict frame
		// ("Resolve the conflict in ...") with nothing to resolve. busy is a
		// distinct outcome now.
		const { hub, a } = makeOffice("busy");
		writeFileSync(join(hub, "hooks", "pre-receive"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
		writeFileSync(join(a, "system", "activity", "log.jsonl"), '{"seed":true}\n{"from":"storm"}\n');
		const result = syncRepo(a);
		expect(result.busy).toBe(true);
		expect(result.pushed).toBe(false);
		expect(result.conflict).toContain("hub is busy");
		expect(result.conflict).not.toContain("resolve");
	});

	it("an unreachable hub reports offline (work committed, unpublished), not a conflict", () => {
		// S96: the hub goes dark; a sync must name the outage and promise the
		// local commit publishes later — never the resolve-a-conflict frame.
		const { a } = makeOffice("dark");
		gitOk(a, "remote", "set-url", "origin", join(root, "no-such-hub"));
		writeFileSync(join(a, "system", "activity", "log.jsonl"), '{"seed":true}\n{"from":"outage"}\n');
		const result = syncRepo(a);
		expect(result.offline).toBe(true);
		expect(result.committed).toBe(true);
		expect(result.pushed).toBe(false);
		const log = spawn.sync("git", ["-C", a, "log", "--oneline"], { encoding: "utf8" }).stdout;
		expect(log).toContain("sync:"); // the local commit exists, waiting
	});

	it("a conflict outside the known-safe surfaces refuses instead of committing markers", () => {
		const { a, b } = makeOffice("other");
		writeFileSync(join(a, "system", "entity.md"), "# Jood Office\n");
		gitOk(a, "add", "system/entity.md");
		gitOk(a, "commit", "-qm", "a edits entity.md");
		gitOk(a, "push", "-q", "origin", "main");
		writeFileSync(join(b, "system", "entity.md"), "# Yazeed Office\n");
		gitOk(b, "add", "system/entity.md");
		gitOk(b, "commit", "-qm", "b edits entity.md");
		const refused = syncRepo(b);
		expect(refused.conflict).toContain("unresolved merge");
		// And the file still carries both sides for the human, unstaged as markers.
		const entity = readFileSync(join(b, "system", "entity.md"), "utf8");
		expect(entity).toContain("<<<<<<<");
	});
});

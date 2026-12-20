import { spawn as spawnAsync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import spawn from "cross-spawn";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHub } from "../src/opendmo/hub.ts";

// B2 regression (2026-07-12 live walk): concurrent pushes to the updateInstead
// hub half-applied and left the hub index staged-dirty; every later push
// office-wide was rejected with "Working directory has staged changes" until
// someone hand-committed ON the hub. The shared-key forced command
// (system/office-git) now serializes receives and heals that exact signature.
//
// The tests drive real `git push` through the wrapper with git's ext::
// transport — the same stdio contract sshd's forced command gets.

let root = "";

const OFFICE = {
	entity: "DMO Office",
	endpoint: "http://llm.internal:11434/v1",
	model: "glm-5.2:cloud",
	host: "10.0.0.5",
};

interface RunResult {
	ok: boolean;
	out: string;
}

function run(cwd: string, cmd: string, ...args: string[]): RunResult {
	const result = spawn.sync(cmd, args, { cwd, encoding: "utf8" });
	return { ok: result.status === 0, out: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

function gitOk(cwd: string, ...args: string[]): RunResult {
	const result = run(cwd, "git", ...args);
	expect(result.ok, `git ${args.join(" ")} in ${cwd}:\n${result.out}`).toBe(true);
	return result;
}

function runAsync(cwd: string, cmd: string, args: string[]): Promise<RunResult> {
	return new Promise((resolvePromise) => {
		const child = spawnAsync(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
		let out = "";
		child.stdout?.on("data", (chunk) => {
			out += chunk;
		});
		child.stderr?.on("data", (chunk) => {
			out += chunk;
		});
		child.on("error", (error) => resolvePromise({ ok: false, out: `${out}${error.message}` }));
		child.on("close", (code) => resolvePromise({ ok: code === 0, out }));
	});
}

/** A clone whose pushes travel through the office-git wrapper (ext:: shim). */
function cloneThroughWrapper(name: string, repoDir: string, wrapper: string): string {
	const shim = join(root, `${name}-shim.sh`);
	writeFileSync(shim, `#!/bin/sh\nSSH_ORIGINAL_COMMAND="$1 '${repoDir}'" exec '${wrapper}'\n`, { mode: 0o755 });
	const clone = join(root, name);
	gitOk(root, "clone", "-q", repoDir, clone);
	gitOk(clone, "config", "user.name", name);
	gitOk(clone, "config", "user.email", `${name}@open-dmo.local`);
	gitOk(clone, "config", "protocol.ext.allow", "always");
	gitOk(clone, "remote", "set-url", "origin", `ext::sh ${shim} %S`);
	return clone;
}

function hubStatus(repoDir: string): string {
	return run(repoDir, "git", "status", "--porcelain").out.trim();
}

// office-git is a POSIX /bin/sh forced command relying on flock + git-shell
// (Linux/macOS hub servers); Windows hub servers use scripts/setup-hub.ps1.
describe.runIf(process.platform !== "win32")("hub receive under concurrency (B2)", () => {
	beforeAll(() => {
		root = mkdtempSync(join(tmpdir(), "opendmo-hub-race-"));
	});

	afterAll(() => {
		if (root) rmSync(root, { recursive: true, force: true });
	});
	it("heals a receive that moved the ref but died before the index update (marker present)", () => {
		const dir = join(root, "heal-hub");
		const hub = createHub({ ...OFFICE, dir, sshDir: join(root, "heal-ssh"), sharedKey: true });
		const wrapper = join(dir, "system", "office-git");

		// Synthesize the exact wedge the live walk produced, the way the
		// wrapper would encounter it: a receive recorded pre-HEAD in the
		// marker, moved the ref (and worktree), then died before the index
		// caught up — status shows staged changes nobody made, and stock
		// updateInstead rejects every push from here on.
		const clone = cloneThroughWrapper("healer", hub.repoDir, wrapper);
		writeFileSync(join(clone, "system", "activity", "wedge.jsonl"), '{"seed":1}\n');
		gitOk(clone, "add", "-A");
		gitOk(clone, "commit", "-q", "-m", "first push");
		gitOk(clone, "push", "-q", "origin", "main");
		const preHead = run(hub.repoDir, "git", "rev-parse", "HEAD~1").out.trim();
		gitOk(hub.repoDir, "read-tree", "HEAD~1");
		writeFileSync(join(dir, "system", "office-receive.marker"), preHead);
		expect(hubStatus(hub.repoDir)).not.toBe(""); // wedged: staged-dirty

		writeFileSync(join(clone, "system", "activity", "after.jsonl"), '{"seed":2}\n');
		gitOk(clone, "add", "-A");
		gitOk(clone, "commit", "-q", "-m", "push into a wedged hub");
		gitOk(clone, "push", "-q", "origin", "main");

		expect(hubStatus(hub.repoDir)).toBe("");
		expect(readFileSync(join(hub.repoDir, "system", "activity", "after.jsonl"), "utf8")).toContain('"seed":2');
	});

	it("never heals an admin's index-only state (git rm --cached, worktree == HEAD)", () => {
		const dir = join(root, "cached-hub");
		const hub = createHub({ ...OFFICE, dir, sshDir: join(root, "cached-ssh"), sharedKey: true });
		const wrapper = join(dir, "system", "office-git");
		const clone = cloneThroughWrapper("cached", hub.repoDir, wrapper);

		// The pathological admin state the tree-equality signature ALONE would
		// misread as a wedge: index differs from HEAD while the worktree does
		// not. No receive marker + no ref movement → the wrapper must leave it.
		gitOk(hub.repoDir, "rm", "--cached", "-q", "system", "-r");
		const staged = hubStatus(hub.repoDir);
		expect(staged).not.toBe("");

		writeFileSync(join(clone, "note.md"), "employee push\n");
		gitOk(clone, "add", "-A");
		gitOk(clone, "commit", "-q", "-m", "push during admin index-only state");
		const push = run(clone, "git", "push", "-q", "origin", "main");

		expect(push.ok).toBe(false); // gate holds
		expect(hubStatus(hub.repoDir)).toBe(staged); // admin state untouched
	});

	it("a REAL admin mid-edit still blocks the push (clean-tree gate preserved)", () => {
		const dir = join(root, "gate-hub");
		const hub = createHub({ ...OFFICE, dir, sshDir: join(root, "gate-ssh"), sharedKey: true });
		const wrapper = join(dir, "system", "office-git");
		const clone = cloneThroughWrapper("gated", hub.repoDir, wrapper);

		// Admin edits a tracked file on the hub and does not commit.
		writeFileSync(join(hub.repoDir, "system", "entity.md"), "# mid-edit\n");
		writeFileSync(join(clone, "note.md"), "employee push\n");
		gitOk(clone, "add", "-A");
		gitOk(clone, "commit", "-q", "-m", "employee push during admin edit");
		const push = run(clone, "git", "push", "-q", "origin", "main");

		expect(push.ok).toBe(false); // updateInstead rejects, exactly as documented
		expect(hubStatus(hub.repoDir)).toContain("entity.md"); // admin edit untouched
	});

	it("parallel pushers all land and the hub ends clean", async () => {
		const dir = join(root, "race-hub");
		const hub = createHub({ ...OFFICE, dir, sshDir: join(root, "race-ssh"), sharedKey: true });
		const wrapper = join(dir, "system", "office-git");

		const PUSHERS = 5;
		const clones = Array.from({ length: PUSHERS }, (_, i) => cloneThroughWrapper(`racer-${i}`, hub.repoDir, wrapper));
		await Promise.all(
			clones.map(async (clone, i) => {
				writeFileSync(join(clone, `racer-${i}.md`), `work from racer ${i}\n`);
				gitOk(clone, "add", "-A");
				gitOk(clone, "commit", "-q", "-m", `racer ${i}`);
				// The employee sync posture: rebase onto the hub, push, retry on a
				// lost race — but NEVER hand-fix the hub. The hub must stay clean
				// on its own, and the B2 rejection must never appear on ANY
				// attempt (retry-masking it would defeat the regression).
				for (let attempt = 0; attempt < PUSHERS + 2; attempt++) {
					const pull = await runAsync(clone, "git", ["pull", "-q", "--rebase", "origin", "main"]);
					expect(pull.out).not.toContain("Working directory has staged changes");
					const push = await runAsync(clone, "git", ["push", "-q", "origin", "main"]);
					expect(push.out).not.toContain("Working directory has staged changes");
					if (push.ok) return;
				}
				throw new Error(`racer ${i} never landed`);
			}),
		);

		expect(hubStatus(hub.repoDir)).toBe("");
		for (let i = 0; i < PUSHERS; i++) {
			expect(readFileSync(join(hub.repoDir, `racer-${i}.md`), "utf8")).toContain(`racer ${i}`);
		}
	});
});

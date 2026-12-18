import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import spawn from "cross-spawn";
import { afterAll, describe, expect, it } from "vitest";
import { initClient, initHub, syncRepo } from "../src/opendmo/cli.ts";

const root = mkdtempSync(join(tmpdir(), "opendmo-init-sync-"));
const hubPath = join(root, "hub.git");
const saraDir = join(root, "sara-home", ".open-dmo");
const salemDir = join(root, "salem-home", ".open-dmo");

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

function gitLsFiles(dir: string): string[] {
	const result = spawn.sync("git", ["ls-files"], { cwd: dir, encoding: "utf8" });
	return (result.stdout ?? "").toString().trim().split("\n").filter(Boolean);
}

describe("opendmo init --hub / init / sync", () => {
	it("init --hub scaffolds a bare hub from the bundled seed", () => {
		initHub(hubPath);
		expect(existsSync(join(hubPath, "HEAD"))).toBe(true);
	});

	it("init joins the hub: shared layer synced, personal layer written", () => {
		initClient({
			remote: hubPath,
			me: { name: "Sara Alharbi", employee_id: "sara", language: "English" },
			dir: saraDir,
		});
		expect(existsSync(join(saraDir, "system", "entity.md"))).toBe(true);
		expect(existsSync(join(saraDir, "me.md"))).toBe(true);
		expect(existsSync(join(saraDir, "config.yaml"))).toBe(true);
		expect(existsSync(join(saraDir, "scratch"))).toBe(true);
		expect(existsSync(join(saraDir, "knowledge-base", "capabilities"))).toBe(true);
		expect(existsSync(join(saraDir, "knowledge-base", "expertise"))).toBe(true);
		expect(existsSync(join(saraDir, "departments"))).toBe(true);
		expect(existsSync(join(saraDir, "system", "admin"))).toBe(true);
		expect(existsSync(join(saraDir, "knowledge-base"))).toBe(true);
	});

	it("personal layer is never tracked by the hub repo", () => {
		const tracked = gitLsFiles(saraDir);
		expect(tracked).toContain("system/entity.md");
		expect(tracked).not.toContain("me.md");
		expect(tracked).not.toContain("config.yaml");
	});

	it("sync pushes local activity to the hub", () => {
		mkdirSync(join(saraDir, "system", "activity"), { recursive: true });
		writeFileSync(
			join(saraDir, "system", "activity", "2026-07-03-sara-governance.jsonl"),
			`${JSON.stringify({ ts: "2026-07-03T18:00Z", actor: "sara-governance", action: "draft_written" })}\n`,
		);
		const result = syncRepo(saraDir);
		expect(result.committed).toBe(true);
		expect(result.pulled).toBe(true);
		expect(result.pushed).toBe(true);
	});

	it("a second user's init sees the first user's synced activity", () => {
		initClient({
			remote: hubPath,
			me: { name: "Salem Alqahtani", employee_id: "salem" },
			dir: salemDir,
		});
		expect(existsSync(join(salemDir, "system", "activity", "2026-07-03-sara-governance.jsonl"))).toBe(true);
	});

	it("activity flows both ways: salem pushes, sara pulls", () => {
		writeFileSync(
			join(salemDir, "system", "activity", "2026-07-03-salem-manager.jsonl"),
			`${JSON.stringify({ ts: "2026-07-03T18:05Z", actor: "salem-manager", action: "dispatched" })}\n`,
		);
		expect(syncRepo(salemDir).pushed).toBe(true);
		expect(syncRepo(saraDir).pulled).toBe(true);
		expect(existsSync(join(saraDir, "system", "activity", "2026-07-03-salem-manager.jsonl"))).toBe(true);
	});

	it("re-running init is idempotent for the personal layer", () => {
		const before = readFileSync(join(saraDir, "me.md"), "utf8");
		initClient({
			remote: hubPath,
			me: { name: "Omar Alzahrani", employee_id: "omar" },
			dir: saraDir,
		});
		expect(readFileSync(join(saraDir, "me.md"), "utf8")).toBe(before);
	});
});

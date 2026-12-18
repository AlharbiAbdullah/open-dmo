import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createSandbox } from "../src/opendmo/sandbox.ts";

const root = mkdtempSync(join(tmpdir(), "opendmo-sandbox-"));
const layer = join(root, "layer");
const outside = join(root, "outside");
const project = join(root, "project");

for (const dir of [join(layer, "system", "output"), join(layer, "knowledge-base"), outside, project]) {
	mkdirSync(dir, { recursive: true });
}
writeFileSync(join(layer, "knowledge-base", "ndmo.yaml"), "framework: ndmo");
writeFileSync(join(outside, "secret.txt"), "not yours");
writeFileSync(join(project, "data.csv"), "a,b");

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

// Windows grants symlink creation only to admins or Developer Mode — probe
// once and skip the escape test where unavailable (no symlinks, no escapes).
const canSymlink = (() => {
	try {
		symlinkSync(outside, join(root, "probe-link"));
		return true;
	} catch {
		return false;
	}
})();

describe("sandbox reads", () => {
	const sandbox = createSandbox(layer, project);

	it("allows reads inside the layer (relative + absolute)", () => {
		expect(sandbox.resolveRead("knowledge-base/ndmo.yaml")).toContain("ndmo.yaml");
		expect(sandbox.resolveRead(join(layer, "knowledge-base", "ndmo.yaml"))).toContain("ndmo.yaml");
	});

	it("allows reads in the configured project dir", () => {
		expect(sandbox.resolveRead(join(project, "data.csv"))).toContain("data.csv");
	});

	it("rejects traversal escapes", () => {
		expect(() => sandbox.resolveRead("../outside/secret.txt")).toThrow(/denied/i);
		expect(() => sandbox.resolveRead("knowledge-base/../../outside/secret.txt")).toThrow(/denied/i);
	});

	it("rejects absolute paths outside all roots", () => {
		expect(() => sandbox.resolveRead("/etc/passwd")).toThrow(/denied/i);
	});

	it.runIf(canSymlink)("rejects symlink escapes", () => {
		symlinkSync(outside, join(layer, "sneaky"));
		expect(() => sandbox.resolveRead("sneaky/secret.txt")).toThrow(/denied/i);
	});
});

describe("sandbox writes", () => {
	const sandbox = createSandbox(layer);

	it("allows writes only under system/output/, system/activity/, scratch/", () => {
		expect(sandbox.resolveWrite("system/output/governance-policy/v1.md")).toContain("v1.md");
		expect(sandbox.resolveWrite("system/activity/2026-07-03-sara.jsonl")).toContain("sara");
		expect(sandbox.resolveWrite("scratch/notes.md")).toContain("notes");
	});

	it("rejects writes to the KB, capabilities, templates, entity.md", () => {
		for (const path of [
			"knowledge-base/ndmo.yaml",
			"capabilities/data-governance-manager.md",
			"templates/x.md",
			"entity.md",
			"me.md",
		]) {
			expect(() => sandbox.resolveWrite(path)).toThrow(/denied/i);
		}
	});

	it("rejects write traversal out of allowed subtrees", () => {
		expect(() => sandbox.resolveWrite("system/output/../ndmo.yaml")).toThrow(/denied/i);
		expect(() => sandbox.resolveWrite("/tmp/evil.txt")).toThrow(/denied/i);
	});
});

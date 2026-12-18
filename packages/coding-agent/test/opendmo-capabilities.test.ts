import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildCapabilityTree, loadCapabilities } from "../src/opendmo/capabilities.ts";
import { loadExpertise } from "../src/opendmo/expertise.ts";
import { officeV2Dir } from "./opendmo-fixtures.ts";

const tempRoot = mkdtempSync(join(tmpdir(), "opendmo-capabilities-"));
let tempCount = 0;

afterAll(() => {
	rmSync(tempRoot, { recursive: true, force: true });
});

function writeCapability(dir: string, name: string, parent: string | null, extraKeys = ""): void {
	mkdirSync(join(dir, "knowledge-base", "capabilities"), { recursive: true });
	writeFileSync(
		join(dir, "knowledge-base", "capabilities", `${name}.yaml`),
		`name: ${name}
display_name: ${name}
tools:
  read: []
  write: []
frameworks: []
templates: []
parent: ${parent === null ? "null" : parent}
reports_to_capability: null
workflows: []
expertise: []
charter: |
  Charter of ${name}.
${extraKeys}`,
	);
}

function tempDir(): string {
	const dir = join(tempRoot, `case-${++tempCount}`);
	mkdirSync(dir, { recursive: true });
	return dir;
}

describe("capabilities v2 (fixture)", () => {
	const capabilities = loadCapabilities(officeV2Dir());
	const tree = buildCapabilityTree(capabilities);

	it("loads all 15 fixture capabilities", () => {
		expect(capabilities.size).toBe(15);
		// bi-lead expertise straight from the ideas doc §4.3
		expect(capabilities.get("bi-lead")?.expertise).toEqual([
			"sql",
			"dashboard-design",
			"semantic-modeling",
			"kpi-design",
		]);
		expect(capabilities.get("cdo")?.default_tier).toBe("guarded");
		expect(capabilities.get("cdo")?.display_name_ar).toBeTruthy();
	});

	it("tree is single-rooted at cdo", () => {
		expect(tree.root).toBe("cdo");
		expect(tree.childrenOf("dmo-manager").sort()).toEqual([
			"bi-manager",
			"data-governance-manager",
			"data-management-manager",
			"data-sharing-manager",
			"strategy-manager",
		]);
	});

	it("chainUp walks to the root", () => {
		expect(tree.chainUp("bi-developer")).toEqual(["bi-developer", "bi-lead", "bi-manager", "dmo-manager", "cdo"]);
	});
});

describe("capabilities v2 (rejects)", () => {
	it("rejects v1 keys (tier, reports_to) — clean break", () => {
		const dir = tempDir();
		writeCapability(dir, "cdo", null, "tier: 1\n");
		expect(() => loadCapabilities(dir)).toThrow(/invalid capability/);

		const dir2 = tempDir();
		writeCapability(dir2, "cdo", null, "reports_to: dmo-manager\n");
		expect(() => loadCapabilities(dir2)).toThrow(/invalid capability/);
	});

	it("rejects a stale md capability, naming the remedy", () => {
		const dir = tempDir();
		writeCapability(dir, "cdo", null);
		writeFileSync(
			join(dir, "knowledge-base", "capabilities", "data-steward.md"),
			"---\nname: data-steward\n---\nOld format.\n",
		);
		expect(() => loadCapabilities(dir)).toThrow(/YAML since pack 0\.4\.0.*markdown is for expertise/s);
	});

	it("rejects a whitespace-only charter", () => {
		const dir = tempDir();
		writeCapability(dir, "cdo", null);
		const path = join(dir, "knowledge-base", "capabilities", "cdo.yaml");
		writeFileSync(
			path,
			readFileSync(path, "utf8").replace(/charter: \|\n {2}Charter of cdo\.\n/, 'charter: "   "\n'),
		);
		expect(() => loadCapabilities(dir)).toThrow(/charter is empty/);
	});

	it("rejects a capability without a charter", () => {
		const dir = tempDir();
		mkdirSync(join(dir, "knowledge-base", "capabilities"), { recursive: true });
		writeFileSync(
			join(dir, "knowledge-base", "capabilities", "cdo.yaml"),
			"name: cdo\ndisplay_name: cdo\ntools:\n  read: []\n  write: []\nframeworks: []\ntemplates: []\nparent: null\nreports_to_capability: null\nworkflows: []\nexpertise: []\n",
		);
		expect(() => loadCapabilities(dir)).toThrow(/invalid capability/);
	});

	it("rejects an orphan (unknown parent)", () => {
		const dir = tempDir();
		writeCapability(dir, "cdo", null);
		writeCapability(dir, "data-steward", "ghost");
		expect(() => buildCapabilityTree(loadCapabilities(dir))).toThrow(/unknown parent "ghost" \(orphan\)/);
	});

	it("rejects a cycle", () => {
		const dir = tempDir();
		writeCapability(dir, "cdo", null);
		writeCapability(dir, "bi-lead", "bi-developer");
		writeCapability(dir, "bi-developer", "bi-lead");
		expect(() => buildCapabilityTree(loadCapabilities(dir))).toThrow(/cycle detected/);
	});

	it("rejects two roots", () => {
		const dir = tempDir();
		writeCapability(dir, "cdo", null);
		writeCapability(dir, "dmo-manager", null);
		expect(() => buildCapabilityTree(loadCapabilities(dir))).toThrow(/exactly one root/);
	});

	it("rejects duplicate names", () => {
		const dir = tempDir();
		writeCapability(dir, "cdo", null);
		writeFileSync(
			join(dir, "knowledge-base", "capabilities", "cdo-copy.yaml"),
			`name: cdo\ndisplay_name: cdo\ntools:\n  read: []\n  write: []\nframeworks: []\ntemplates: []\nparent: null\nreports_to_capability: null\nworkflows: []\nexpertise: []\ncharter: |\n  Copy.\n`,
		);
		expect(() => loadCapabilities(dir)).toThrow(/duplicate capability name "cdo"/);
	});
});

describe("expertise", () => {
	it("loads all 11 shipped expertise notes by filename id", () => {
		const expertise = loadExpertise(officeV2Dir());
		expect([...expertise.keys()].sort()).toEqual([
			"dashboard-design",
			"data-classification",
			"data-modeling",
			"etl",
			"kpi-design",
			"ndmo",
			"oracle",
			"pdpl",
			"semantic-modeling",
			"sql",
			"strategy-planning",
		]);
		expect(expertise.get("sql")).toContain("# SQL");
	});

	it("a hub without expertise/ has zero skills", () => {
		expect(loadExpertise(tempDir()).size).toBe(0);
	});
});

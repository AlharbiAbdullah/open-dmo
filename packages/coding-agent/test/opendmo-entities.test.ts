import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmdirSync,
	rmSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { loadAdmin } from "../src/opendmo/admin.ts";
import { buildCapabilityTree, loadCapabilities } from "../src/opendmo/capabilities.ts";
import { loadTemplates } from "../src/opendmo/deliverables.ts";
import { loadExpertise } from "../src/opendmo/expertise.ts";
import { loadKb } from "../src/opendmo/knowledge-base.ts";
import { checkOfficeIntegrity, loadOffice, type Office } from "../src/opendmo/office.ts";
import { loadOfficePolicy } from "../src/opendmo/office-policy.ts";
import { composePacks, discoverPacks, scanSkeletons } from "../src/opendmo/packs.ts";
import { resolveTier } from "../src/opendmo/policy.ts";
import { loadWorkflows } from "../src/opendmo/workflows.ts";

/**
 * The CI face of the two-entity acceptance fixture: each overlay in
 * test-env/entities/ must produce a fully loadable office profile on the
 * SAME kernel — different offices, policies, and template edits, zero code
 * differences. Since P2 the overlays carry full v2 offices (alpha = the
 * stock five-branch office, beta = four branches, no BI, an extra steward),
 * so every P1 loader runs against both.
 */

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const entitiesDir = join(repoRoot, "test-env", "entities");
const root = mkdtempSync(join(tmpdir(), "opendmo-entities-"));

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

/** Compose base, then apply the overlay the way apply_entity does. */
function hubFor(entity: string): string {
	const hub = join(root, entity);
	mkdirSync(hub, { recursive: true });
	composePacks(discoverPacks(join(repoRoot, "packs")), hub);
	const overlay = join(entitiesDir, entity);
	const walk = (rel: string) => {
		for (const entry of readdirSync(join(overlay, rel), { withFileTypes: true })) {
			const relPath = rel ? `${rel}/${entry.name}` : entry.name;
			if (entry.isDirectory()) walk(relPath);
			else if (relPath !== "delete.list") {
				mkdirSync(dirname(join(hub, relPath)), { recursive: true });
				writeFileSync(join(hub, relPath), readFileSync(join(overlay, relPath)));
			}
		}
	};
	walk("");
	const deleteList = join(overlay, "delete.list");
	if (existsSync(deleteList)) {
		for (const line of readFileSync(deleteList, "utf8").split("\n")) {
			const rel = line.trim();
			if (rel && !rel.startsWith("#")) {
				unlinkSync(join(hub, rel));
				// A branch folder emptied by deletions must go too — loadOffice
				// treats every departments/* dir as a branch.
				try {
					rmdirSync(dirname(join(hub, rel)));
				} catch {
					// not empty — keep it
				}
			}
		}
	}
	return hub;
}

/** Every P1 loader over the composed hub; returns the office for entity-specific asserts. */
function assertProfileLoads(hub: string): Office {
	loadOfficePolicy(hub);
	const workflows = loadWorkflows(hub);
	expect(workflows.has("task")).toBe(true);
	loadTemplates(hub, { workflows });
	loadKb(hub);
	const office = loadOffice(hub);
	const capabilities = loadCapabilities(hub);
	expect(buildCapabilityTree(capabilities).root).toBe("cdo");
	expect(capabilities.size).toBe(40);
	const expertise = loadExpertise(hub);
	expect(expertise.size).toBe(95);
	expect(loadAdmin(hub).views).toBeDefined();
	expect(checkOfficeIntegrity(office, capabilities, expertise)).toEqual([]);
	expect(scanSkeletons(hub)).toEqual([]);
	return office;
}

describe("entity alpha (stock five-branch office, filled profile, edited template)", () => {
	const hub = hubFor("alpha");

	it("loads end to end with no unfilled skeletons", () => {
		const office = assertProfileLoads(hub);
		// 5 overlay branches + the pack's opendmo-administration (ships empty).
		expect(office.departments.size).toBe(6);
		expect(office.employees.size).toBe(8);
		expect(readFileSync(join(hub, "system", "entity.md"), "utf8")).toContain("Alpha Digital Authority");
	});

	it("keeps the office-edited template loadable, with the shipped approver chain", () => {
		const template = loadTemplates(hub).get("governance-policy");
		expect(template?.body).toContain("Alpha Digital Authority note");
		expect(template?.approvers).toContain("data-governance-manager");
	});

	it("kernel defaults: nothing clamps", () => {
		const policy = loadOfficePolicy(hub);
		expect(resolveTier("guarded", "autonomous", policy, "data-governance-manager")).toEqual({
			tier: "autonomous",
			clamped: false,
		});
	});
});

describe("entity beta (no BI branch, extra steward, balanced ceiling)", () => {
	const hub = hubFor("beta");

	it("loads end to end with a structurally different office", () => {
		const office = assertProfileLoads(hub);
		// 4 overlay branches + the pack's opendmo-administration (ships empty).
		expect(office.departments.size).toBe(5);
		expect(office.departments.has("bi-data-analytics")).toBe(false);
		expect(office.agents.has("khalid.data-governance.data-steward")).toBe(true);
	});

	it("the office ceiling clamps everyone to balanced", () => {
		const policy = loadOfficePolicy(hub);
		expect(resolveTier("guarded", "autonomous", policy, "data-classification-specialist")).toEqual({
			tier: "balanced",
			clamped: true,
		});
	});

	it("the office-added deliverable type carries the tight approver chain", () => {
		const template = loadTemplates(hub, { workflows: loadWorkflows(hub) }).get("beta-privacy-charter");
		expect(template?.approvers).toEqual(["cdo", "dmo-director"]);
	});
});

describe("the office-blind guard (CI face)", () => {
	it("kernel code never names an entity", () => {
		const src = join(repoRoot, "packages", "coding-agent", "src", "opendmo");
		const offenders: string[] = [];
		const walk = (dir: string) => {
			for (const entry of readdirSync(dir, { withFileTypes: true })) {
				const path = join(dir, entry.name);
				if (entry.isDirectory()) walk(path);
				else if (/\balpha\b|\bbeta\b/i.test(readFileSync(path, "utf8"))) offenders.push(path);
			}
		};
		walk(src);
		expect(offenders).toEqual([]);
	});
});

import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { buildCapabilityTree, loadCapabilities } from "../src/opendmo/capabilities.ts";
import { officeContentChecks } from "../src/opendmo/doctor.ts";
import { loadExpertise } from "../src/opendmo/expertise.ts";
import { checkOfficeIntegrity, loadOffice } from "../src/opendmo/office.ts";
import { composePacks, discoverPacks } from "../src/opendmo/packs.ts";
import { loadWorkflows } from "../src/opendmo/workflows.ts";

/**
 * The shipped-office contract: Layer 1 (test-env/cloud/linux/hub-installation)
 * seeds the hub with the base pack plus the shipped office overlay — office
 * data ONLY (14 departments — 13 DMO plus the empty opendmo-administration —
 * and 91 seats). Workflows and Board tasks are
 * not overlaid: the pack ships them. This test assembles that exact hub
 * locally and proves it loads clean through every loader and doctor content
 * check, so a provisioned hub is green before any VM exists.
 */

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const shippedOffice = join(repoRoot, "test-env", "cloud", "linux", "hub-installation", "office");
const hub = mkdtempSync(join(tmpdir(), "opendmo-shipped-office-"));
composePacks(discoverPacks(join(repoRoot, "packs")), hub);
// The same overlay provision.sh performs: replace departments/ with the
// shipped ones (each department carries its own employees.yaml).
rmSync(join(hub, "departments"), { recursive: true, force: true });
cpSync(join(shippedOffice, "departments"), join(hub, "departments"), { recursive: true });

afterAll(() => {
	rmSync(hub, { recursive: true, force: true });
});

const capabilities = loadCapabilities(hub);
const expertise = loadExpertise(hub);
const office = loadOffice(hub);

describe("shipped office: the seeded hub loads clean", () => {
	it("91 seats wear 91 agents across the 14 units (opendmo-administration ships empty)", () => {
		expect(office.employees.size).toBe(91);
		expect(office.agents.size).toBe(91);
		expect(office.departments.size).toBe(14);
		expect(office.assets.size).toBeGreaterThan(0);
	});

	it("every office reference resolves against the pack", () => {
		expect(checkOfficeIntegrity(office, capabilities, expertise)).toEqual([]);
	});

	it("the capability tree roots at cdo and the CDO (4101) manages the root department", () => {
		expect(buildCapabilityTree(capabilities).root).toBe("cdo");
		expect(office.managerOf("cdo-office-data-strategy-performance")?.id).toBe("4101");
		expect(office.employees.get("4101")?.reports_to ?? []).toEqual([]);
		// the escalation graph roots at the CDO office
		expect(office.parentsOf("cdo-office-data-strategy-performance")).toEqual([]);
		expect(office.descendants("cdo-office-data-strategy-performance").size).toBe(12);
	});

	it("every unit manager reports to the DMO Director (4102), so every unit escalates to the CDO office", () => {
		const unitManagers = [
			"4105",
			"4108",
			"4111",
			"4114",
			"4117",
			"4120",
			"4123",
			"4126",
			"4129",
			"4132",
			"4135",
			"4138",
		];
		for (const id of unitManagers) {
			expect(office.employees.get(id)?.reports_to, id).toEqual(["4102"]);
			const home = office.homeDepartment(id) as string;
			expect(office.managerOf(home)?.id, home).toBe(id);
			expect(office.parentsOf(home), home).toEqual(["cdo-office-data-strategy-performance"]);
		}
	});

	it("every asset owner resolves and workflows ride as assets", () => {
		expect(office.assets.get("data-platform")?.owner).toBe("4135");
		expect(office.assets.get("pipeline-build")?.type).toBe("workflow");
	});

	it("no workflow or task overlay: the pack's task workflow is the only loaded one", () => {
		expect([...loadWorkflows(hub).keys()]).toEqual(["task"]);
	});

	it("every doctor content check passes", () => {
		for (const check of officeContentChecks(hub)) {
			expect(check.ok, `${check.name}: ${check.detail}`).toBe(true);
		}
	});
});

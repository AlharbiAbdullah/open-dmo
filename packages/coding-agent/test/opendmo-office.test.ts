import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { loadCapabilities } from "../src/opendmo/capabilities.ts";
import { loadExpertise } from "../src/opendmo/expertise.ts";
import { checkOfficeIntegrity, loadOffice, type Office } from "../src/opendmo/office.ts";
import { officeV2Dir } from "./opendmo-fixtures.ts";

// Reject-case scaffolds speak the SAME office vocabulary as the v2 fixture —
// its employees, departments, capabilities. Only the breakage is synthetic.

const tempRoot = mkdtempSync(join(tmpdir(), "opendmo-office-"));
let tempCount = 0;

afterAll(() => {
	rmSync(tempRoot, { recursive: true, force: true });
});

const FIXTURE_CAPS = loadCapabilities(officeV2Dir());
const FIXTURE_SKILLS = loadExpertise(officeV2Dir());

const EMPLOYEES_OK = `employees:
  - id: salem
    name: Salem Alqahtani
    authority: manager
    reports_to: []
    status: active
  - id: maha
    name: Maha Alotaibi
    authority: member
    reports_to: [salem]
    status: active
`;

interface DepartmentFiles {
	department?: string;
	/** Omitted → the shared test roster on the FIRST folder, `employees: []` after. */
	employees?: string;
	/** Omitted → `agents: []`; `false` → file NOT written (missing-file cases). */
	agents?: string | false;
	/** Omitted → `assets: []`; `false` → file NOT written (missing-file cases). */
	assets?: string | false;
}

/** Write a minimal office tree into a fresh temp dir; returns the layer dir.
 * Per-department rosters: the shared test roster rides the FIRST folder; a
 * roster-only case (no departments) gets a carrier department. */
function writeOffice(employeesYaml: string, departments: Record<string, DepartmentFiles>): string {
	const dir = join(tempRoot, `case-${++tempCount}`);
	mkdirSync(join(dir, "departments"), { recursive: true });
	if (Object.keys(departments).length === 0) {
		const carrier = join(dir, "departments", "roster-carrier");
		mkdirSync(carrier, { recursive: true });
		writeFileSync(
			join(carrier, "department.yaml"),
			"id: roster-carrier\nname: Roster Carrier\npurpose: Carries the roster under test.\nwip_limit: 5\n",
		);
		writeFileSync(join(carrier, "employees.yaml"), employeesYaml);
		writeFileSync(join(carrier, "agents.yaml"), "agents: []\n");
		writeFileSync(join(carrier, "assets.yaml"), "assets: []\n");
	}
	let first = true;
	for (const [folder, files] of Object.entries(departments)) {
		const departmentDir = join(dir, "departments", folder);
		mkdirSync(departmentDir, { recursive: true });
		writeFileSync(
			join(departmentDir, "department.yaml"),
			files.department ?? `id: ${folder}\nname: ${folder}\npurpose: Department under test.\nwip_limit: 5\n`,
		);
		writeFileSync(
			join(departmentDir, "employees.yaml"),
			files.employees ?? (first ? employeesYaml : "employees: []\n"),
		);
		first = false;
		if (files.agents !== false) {
			writeFileSync(join(departmentDir, "agents.yaml"), files.agents ?? "agents: []\n");
		}
		if (files.assets !== false) {
			writeFileSync(join(departmentDir, "assets.yaml"), files.assets ?? "assets: []\n");
		}
	}
	return dir;
}

function agentYaml(overrides: Partial<Record<string, string | number | null>> = {}): string {
	const row: Record<string, string | number | null> = {
		id: "maha.data-governance.data-classification-specialist",
		employee_id: "maha",
		capability_id: "data-classification-specialist",
		capacity: 4,
		status: "available",
		...overrides,
	};
	const lines = Object.entries(row).map(([k, v]) => `    ${k}: ${v === null ? "null" : v}`);
	return `agents:\n  - ${lines.join("\n").trimStart()}\n`;
}

const ASSETS_OK = `assets:
  - id: policy-register
    name: Policy Register
    type: register
    owner: maha
`;

describe("office loaders (fixture happy path)", () => {
	const office = loadOffice(officeV2Dir());

	it("loads the whole dummy office", () => {
		expect(office.employees.size).toBe(8);
		expect(office.departments.size).toBe(5);
		expect(office.agents.size).toBe(15);
		expect(office.assets.size).toBe(4);
	});

	it("computes agentsByEmployee (the me.md v2 allowed-agents source)", () => {
		const ids = office
			.agentsByEmployee("abdullah")
			.map((row) => row.id)
			.sort();
		expect(ids).toEqual([
			"abdullah.bi-data-analytics.bi-lead",
			"abdullah.data-management.data-management-manager",
			"abdullah.data-sharing-collection.data-sharing-specialist",
		]);
		expect(office.agentsByEmployee("nobody")).toEqual([]);
	});

	it("stamps department_id from the folder and infers membership from agents.yaml", () => {
		const members = office.membersOf("data-management").map((row) => row.employee_id);
		expect(members.sort()).toEqual(["abdullah", "faisal", "nora"]);
		expect(office.agents.get("sara.strategy.cdo")?.department_id).toBe("strategy");
	});

	it("loads assets with their department and owner", () => {
		const platform = office.assets.get("data-platform");
		expect(platform?.department_id).toBe("data-management");
		expect(platform?.owner).toBe("abdullah");
		expect(office.assets.get("executive-dashboard")?.type).toBe("dashboard");
	});

	it("resolves the home department and the department manager", () => {
		expect(office.homeDepartment("abdullah")).toBe("data-management");
		expect(office.managerOf("bi-data-analytics")?.id).toBe("nora");
		expect(office.managerOf("strategy")?.id).toBe("sara");
	});

	it("skips an emptied department folder (a removed skeleton git left behind)", () => {
		// Deleting the shipped example-department (delete.list) removes its yaml
		// but git cannot drop the now-empty dir on the machine that did the delete.
		const dir = writeOffice(EMPLOYEES_OK, {
			"data-governance": { agents: agentYaml(), assets: ASSETS_OK },
		});
		mkdirSync(join(dir, "departments", "example-department"), { recursive: true });
		const loaded = loadOffice(dir);
		expect(loaded.departments.has("example-department")).toBe(false);
		expect(loaded.departments.has("data-governance")).toBe(true);
	});
});

describe("office loaders (rejects, path-and-reason)", () => {
	it("rejects a missing employee field", () => {
		const dir = writeOffice("employees:\n  - id: salem\n    status: active\n", {});
		expect(() => loadOffice(dir)).toThrow(/employees\.yaml/);
	});

	it("a comment-only file gets the teaching skeleton error, not a schema dump", () => {
		const dir = writeOffice("## SKELETON (FILL-ME): list the office's humans here.\n# employees:\n", {});
		expect(() => loadOffice(dir)).toThrow(/employees\.yaml: unfilled skeleton.*FILL-ME/s);
	});

	it("rejects a wrong enum value", () => {
		const dir = writeOffice(
			"employees:\n  - id: salem\n    name: Salem Alqahtani\n    authority: manager\n    status: busy\n",
			{},
		);
		expect(() => loadOffice(dir)).toThrow(/employees\.yaml/);
	});

	it("rejects a wrong authority enum", () => {
		const dir = writeOffice(
			"employees:\n  - id: salem\n    name: Salem Alqahtani\n    authority: boss\n    status: active\n",
			{},
		);
		expect(() => loadOffice(dir)).toThrow(/employees\.yaml/);
	});

	it("rejects duplicate employee ids", () => {
		const dir = writeOffice(
			"employees:\n  - id: salem\n    name: Salem Alqahtani\n    authority: manager\n    status: active\n  - id: salem\n    name: Salem Two\n    authority: member\n    reports_to: [salem]\n    status: active\n",
			{},
		);
		expect(() => loadOffice(dir)).toThrow(/duplicate employee id "salem"/);
	});

	it("accepts any unique agent id string (ids are opaque; format is the office's choice)", () => {
		const dir = writeOffice(EMPLOYEES_OK, {
			"data-governance": { agents: agentYaml({ id: "1200-GOVR-4105" }) },
		});
		expect(loadOffice(dir).agents.has("1200-GOVR-4105")).toBe(true);
	});

	it("rejects duplicate agent ids office-wide", () => {
		const dir = writeOffice(EMPLOYEES_OK, {
			"data-governance": {
				agents: `${agentYaml()}  - ${agentYaml().split("  - ")[1]}`,
			},
		});
		expect(() => loadOffice(dir)).toThrow(/duplicate agent id/);
	});

	it("rejects duplicate asset ids office-wide", () => {
		const dir = writeOffice(EMPLOYEES_OK, {
			"data-governance": { assets: ASSETS_OK },
			"bi-data-analytics": { assets: ASSETS_OK },
		});
		expect(() => loadOffice(dir)).toThrow(/duplicate asset id "policy-register"/);
	});

	it("rejects a department.yaml id that mismatches the folder name", () => {
		const dir = writeOffice(EMPLOYEES_OK, {
			"data-governance": { department: "id: strategy\nname: Strategy\npurpose: Wrong folder.\nwip_limit: 5\n" },
		});
		expect(() => loadOffice(dir)).toThrow(/does not match its folder name/);
	});

	it("rejects a department.yaml without wip_limit", () => {
		const dir = writeOffice(EMPLOYEES_OK, {
			"data-governance": { department: "id: data-governance\nname: Governance\npurpose: No wip.\n" },
		});
		expect(() => loadOffice(dir)).toThrow(/department\.yaml/);
	});

	it("rejects a department folder missing agents.yaml or assets.yaml", () => {
		const noAgents = writeOffice(EMPLOYEES_OK, { "data-governance": { agents: false } });
		expect(() => loadOffice(noAgents)).toThrow(/agents\.yaml: missing/);

		const noAssets = writeOffice(EMPLOYEES_OK, { "data-governance": { assets: false } });
		expect(() => loadOffice(noAssets)).toThrow(/assets\.yaml: missing/);
	});

	it("rejects a malformed assets.yaml with path-and-reason, not a raw TypeError", () => {
		const dir = writeOffice(EMPLOYEES_OK, { "data-governance": { assets: "assets: {}\n" } });
		expect(() => loadOffice(dir)).toThrow(/assets\.yaml: invalid/);
	});
});

describe("org graph (derived escalation)", () => {
	const office = loadOffice(officeV2Dir());

	it("derives department escalation from the manager's reports_to", () => {
		// nora (BI manager) reports to salem, whose home is strategy.
		expect(office.parentsOf("bi-data-analytics")).toEqual(["strategy"]);
		expect(office.parentsOf("strategy")).toEqual([]); // sara reports to no one — the root
	});

	it("computes descendants (transitive escalators-in)", () => {
		expect([...office.descendants("strategy")].sort()).toEqual([
			"bi-data-analytics",
			"data-governance",
			"data-management",
			"data-sharing-collection",
		]);
		expect(office.descendants("data-governance").size).toBe(0);
	});

	it("rejects an escalation cycle at construction", () => {
		const dir = writeOffice(EMPLOYEES_OK, {
			"data-governance": {
				employees: `employees:
  - id: salem
    name: Salem Alqahtani
    authority: manager
    reports_to: [maha]
    status: active
`,
			},
			"bi-data-analytics": {
				employees: `employees:
  - id: maha
    name: Maha Alotaibi
    authority: manager
    reports_to: [salem]
    status: active
`,
			},
		});
		expect(() => loadOffice(dir)).toThrow(/escalation cycle/i);
	});

	it("rejects an unknown reports_to target", () => {
		const dir = writeOffice(
			"employees:\n  - id: salem\n    name: Salem Alqahtani\n    authority: manager\n    reports_to: [ghost]\n    status: active\n",
			{},
		);
		expect(() => loadOffice(dir)).toThrow(/reports_to unknown employee "ghost"/);
	});

	it("rejects an employee reporting to themselves", () => {
		const dir = writeOffice(
			"employees:\n  - id: salem\n    name: Salem Alqahtani\n    authority: manager\n    reports_to: [salem]\n    status: active\n",
			{},
		);
		expect(() => loadOffice(dir)).toThrow(/reports_to themselves/);
	});

	it("rejects two managers in one department", () => {
		const dir = writeOffice(
			`employees:
  - id: salem
    name: Salem Alqahtani
    authority: manager
    status: active
  - id: maha
    name: Maha Alotaibi
    authority: manager
    status: active
`,
			{},
		);
		expect(() => loadOffice(dir)).toThrow(/two managers/);
	});

	it("rejects a department with employees but no manager", () => {
		const dir = writeOffice(
			"employees:\n  - id: maha\n    name: Maha Alotaibi\n    authority: member\n    status: active\n",
			{},
		);
		expect(() => loadOffice(dir)).toThrow(/no manager/);
	});
});

describe("department-scoped authority", () => {
	const office = loadOffice(officeV2Dir());

	it("home standing is the declared rank; elsewhere an agent row grants member only", () => {
		expect(office.authorityIn("abdullah", "data-management")).toBe("manager"); // home
		expect(office.authorityIn("abdullah", "bi-data-analytics")).toBe("member"); // agent row only
		expect(office.authorityIn("abdullah", "data-governance")).toBeUndefined(); // neither
	});

	it("authority never travels across departments", () => {
		// sara manages the office at home (strategy) but is a plain member in governance.
		expect(office.authorityIn("sara", "strategy")).toBe("manager");
		expect(office.authorityIn("sara", "data-governance")).toBe("member");
		expect(office.holdsAtLeast("sara", "data-governance", "lead")).toBe(false);
	});

	it("orders member < lead < manager", () => {
		expect(office.holdsAtLeast("sara", "strategy", "manager")).toBe(true);
		expect(office.holdsAtLeast("salem", "strategy", "lead")).toBe(true); // lead at home
		expect(office.holdsAtLeast("salem", "strategy", "manager")).toBe(false);
		expect(office.holdsAtLeast("faisal", "bi-data-analytics", "lead")).toBe(false);
		expect(office.holdsAtLeast("faisal", "bi-data-analytics", "member")).toBe(true);
	});
});

describe("referential integrity (the doctor list)", () => {
	const office = loadOffice(officeV2Dir());

	it("fixture office is clean", () => {
		expect(checkOfficeIntegrity(office, FIXTURE_CAPS, FIXTURE_SKILLS)).toEqual([]);
	});

	function brokenOffice(mutate: (agents: string, assets: string) => [string, string]): Office {
		const [agents, assets] = mutate(agentYaml(), ASSETS_OK);
		const dir = writeOffice(EMPLOYEES_OK, { "data-governance": { agents, assets } });
		return loadOffice(dir);
	}

	it("flags an unknown employee_id", () => {
		const office = brokenOffice((a, s) => [
			a
				.replace("employee_id: maha", "employee_id: ghost")
				.replace(
					"id: maha.data-governance.data-classification-specialist",
					"id: ghost.data-governance.data-classification-specialist",
				),
			s,
		]);
		const errors = checkOfficeIntegrity(office, FIXTURE_CAPS, FIXTURE_SKILLS);
		expect(errors.some((e) => e.message.includes('employee_id "ghost"'))).toBe(true);
	});

	it("flags an unknown capability_id", () => {
		const office = brokenOffice((a, s) => [a, s]);
		const errors = checkOfficeIntegrity(office, new Map(), new Map());
		expect(errors.some((e) => e.message.includes('capability_id "data-classification-specialist"'))).toBe(true);
	});

	it("flags an asset owner who is not an employee", () => {
		const office = brokenOffice((a, s) => [a, s.replace("owner: maha", "owner: ghost")]);
		const errors = checkOfficeIntegrity(office, FIXTURE_CAPS, FIXTURE_SKILLS);
		expect(errors.some((e) => e.message.includes('asset "policy-register": owner "ghost"'))).toBe(true);
	});

	it("flags a capability referencing a missing expertise note", () => {
		const errors = checkOfficeIntegrity(office, FIXTURE_CAPS, new Map());
		expect(errors.some((e) => e.message.includes('expertise "sql" has no expertise/sql.md'))).toBe(true);
	});

	it("flags an unknown reports_to_capability", () => {
		const capabilities = new Map(FIXTURE_CAPS);
		const cdo = capabilities.get("cdo");
		if (!cdo) throw new Error("cdo missing");
		capabilities.set("cdo", { ...cdo, reports_to_capability: "ghost" });
		const errors = checkOfficeIntegrity(office, capabilities, FIXTURE_SKILLS);
		expect(errors.some((e) => e.message.includes('reports_to_capability "ghost"'))).toBe(true);
	});
});

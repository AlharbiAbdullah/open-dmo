/**
 * The office loader — `departments/<d>/{department,employees,agents,
 * assets}.yaml` composed into ONE Office object. The model is HUMAN-centric:
 * the org chart lives on employees (authority, reports_to), an agent row is a
 * pure work assignment (person × capability), and assets name what a
 * department owns (each with ONE owning employee). Each department rosters
 * its own people (an employee is DEFINED once, in their home department;
 * agents in other departments reference the id — ids are office-wide unique).
 * `loadOffice()` is the only door; a structurally broken office (bad schema,
 * id-format mismatch, duplicate ids, dangling reports_to, broken escalation
 * graph) cannot be constructed. Checks that also need capabilities and
 * expertise live in `checkOfficeIntegrity()` — the list the doctor renders.
 *
 * Authority is department-scoped by construction: an employee holds their
 * declared authority in their HOME department and plain member standing in
 * any other department they hold an agent row in. Escalation is DERIVED,
 * never stored: a department escalates to the home department(s) of its
 * manager's reports_to. `reports_to` is org context, never permissions.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import { parse as parseYaml } from "yaml";
import type { Capability } from "./capabilities.ts";

// ---------------------------------------------------------------------------
// Schemas (one per hub file; open meta: block preserved per ARCHITECTURE.md)
// ---------------------------------------------------------------------------

export const AUTHORITY_ORDER = ["member", "lead", "manager"] as const;
export type Authority = (typeof AUTHORITY_ORDER)[number];

/**
 * The hub's admin department — people homed here are the ONLY hub admins
 * (`opendmo hub ...` commands, working on the hub machine itself). Seeded by
 * `opendmo hub create`; a fixed name, never configured.
 */
export const ADMIN_DEPARTMENT = "opendmo-administration";

export const EmployeeSchema = Type.Object(
	{
		id: Type.String({ minLength: 1 }),
		name: Type.String({ minLength: 1 }),
		/** Human job title (e.g. "Data Engineer") — office-owned, shown at welcome. */
		title: Type.Optional(Type.String()),
		email: Type.Optional(Type.String()),
		/** Org rank. Exactly one manager per department; leads are free-form. */
		authority: Type.Union(AUTHORITY_ORDER.map((a) => Type.Literal(a))),
		/** Employee ids this person reports to (a lead and/or the manager). [] at the top. */
		reports_to: Type.Optional(Type.Array(Type.String({ minLength: 1 }))),
		status: Type.Union([Type.Literal("active"), Type.Literal("inactive")]),
		meta: Type.Optional(Type.Unknown()),
	},
	{ additionalProperties: false },
);
export type Employee = Static<typeof EmployeeSchema>;

const EmployeesFileSchema = Type.Object({ employees: Type.Array(EmployeeSchema) }, { additionalProperties: false });

export const DepartmentSchema = Type.Object(
	{
		id: Type.String({ minLength: 1 }),
		name: Type.String({ minLength: 1 }),
		purpose: Type.String({ minLength: 1 }),
		/** Board WIP pressure line for this department — displayed, never enforced. */
		wip_limit: Type.Number(),
		meta: Type.Optional(Type.Unknown()),
	},
	{ additionalProperties: false },
);
export type Department = Static<typeof DepartmentSchema>;

export const AgentRowSchema = Type.Object(
	{
		/** Any office-chosen unique id (e.g. "2100-ANYL-4132"). Opaque to the kernel. */
		id: Type.String({ minLength: 1 }),
		employee_id: Type.String({ minLength: 1 }),
		capability_id: Type.String({ minLength: 1 }),
		capacity: Type.Number(),
		status: Type.Union([Type.Literal("available"), Type.Literal("out-of-office"), Type.Literal("unavailable")]),
		meta: Type.Optional(Type.Unknown()),
	},
	{ additionalProperties: false },
);
export type AgentRowDef = Static<typeof AgentRowSchema>;

/** An agent row as loaded: its definition plus the department folder it lives in. */
export interface AgentRow extends AgentRowDef {
	department_id: string;
}

const AgentsFileSchema = Type.Object({ agents: Type.Array(AgentRowSchema) }, { additionalProperties: false });

export const AssetSchema = Type.Object(
	{
		id: Type.String({ minLength: 1 }),
		name: Type.String({ minLength: 1 }),
		/** Free vocabulary: system, dashboard, dataset, workflow, page, ... */
		type: Type.String({ minLength: 1 }),
		/** The ONE accountable employee. "Who owns X" is this field. */
		owner: Type.String({ minLength: 1 }),
		meta: Type.Optional(Type.Unknown()),
	},
	{ additionalProperties: false },
);
export type AssetDef = Static<typeof AssetSchema>;

/** An asset as loaded: its definition plus the department folder it lives in. */
export interface Asset extends AssetDef {
	department_id: string;
}

const AssetsFileSchema = Type.Object({ assets: Type.Array(AssetSchema) }, { additionalProperties: false });

// ---------------------------------------------------------------------------
// The Office object
// ---------------------------------------------------------------------------

export interface Office {
	employees: Map<string, Employee>;
	departments: Map<string, Department>;
	/** Keyed by agent id (an office-chosen unique string). */
	agents: Map<string, AgentRow>;
	/** Keyed by asset id — ids are unique office-wide. */
	assets: Map<string, Asset>;
	/** The employee's home department (where their row is defined). */
	homeDepartment(employeeId: string): string | undefined;
	/** The department's manager — the ONE homed employee with authority: manager. */
	managerOf(departmentId: string): Employee | undefined;
	/** The computed allowed-agents list me.md v2 rides on. */
	agentsByEmployee(employeeId: string): AgentRow[];
	/** The agent instance for a (employee, department, capability) triple — the runtime-inferred agent, or undefined when none exists. */
	matchingAgent(employeeId: string, departmentId: string, capabilityId: string): AgentRow | undefined;
	/** Membership is INFERRED from agent rows in the department — never declared. */
	membersOf(departmentId: string): AgentRow[];
	/** Direct escalation targets: home departments of the manager's reports_to (derived, sorted). */
	parentsOf(departmentId: string): string[];
	/** Top of the escalation graph: managed departments with no parents — the office's root (the CDO office). Derived, never configured. */
	rootDepartments(): string[];
	/** Departments transitively escalating INTO `departmentId` (downstream visibility). */
	descendants(departmentId: string): Set<string>;
	/** The employee's standing in a department: their authority at home, member elsewhere they hold an agent row; undefined when neither. */
	authorityIn(employeeId: string, departmentId: string): Authority | undefined;
	holdsAtLeast(employeeId: string, departmentId: string, level: Authority): boolean;
}

function parseFile<T extends ReturnType<typeof Type.Object>>(path: string, schema: T): Static<T> {
	const raw = parseYaml(readFileSync(path, "utf8"));
	// A comment-only file is the shipped skeleton, not a malformed office —
	// teach the fix instead of "(root) expected object".
	if (raw === null || raw === undefined) {
		throw new Error(
			`${path}: unfilled skeleton — this file is still all comments; fill it in (see the FILL-ME header).`,
		);
	}
	if (!Value.Check(schema, raw)) {
		const first = [...Value.Errors(schema, raw)][0];
		throw new Error(
			`${path}: invalid: ${first ? `${first.instancePath || "(root)"} ${first.message}` : "schema mismatch"}`,
		);
	}
	return raw as Static<T>;
}

/** Load, validate, and compose the whole office. Throws path-and-reason on the first structural fault. */
export function loadOffice(dir: string): Office {
	// departments/<d>/{department,employees,agents,assets}.yaml
	const departmentsDir = join(dir, "departments");
	if (!existsSync(departmentsDir)) {
		throw new Error(
			`No departments/ directory at ${departmentsDir} — is the hub synced? Run \`opendmo office sync\`.`,
		);
	}
	const employees = new Map<string, Employee>();
	const employeeHome = new Map<string, string>();
	const departments = new Map<string, Department>();
	const agents = new Map<string, AgentRow>();
	const assets = new Map<string, Asset>();
	const assetHome = new Map<string, string>();
	const byEmployee = new Map<string, AgentRow[]>();
	const byDepartment = new Map<string, AgentRow[]>();
	const managerByDepartment = new Map<string, Employee>();

	const departmentFolders = readdirSync(departmentsDir).filter((entry) =>
		statSync(join(departmentsDir, entry)).isDirectory(),
	);
	for (const folder of departmentFolders.sort()) {
		// A department folder emptied of its files is a removed skeleton, not a
		// department: git cannot track empty dirs, so deleting the shipped
		// example-department (delete.list) leaves one behind on the machine that
		// did the delete. Skip a TRULY empty dir only — a folder with any content
		// but no department.yaml is a real misconfiguration and still errors.
		const departmentDir = join(departmentsDir, folder);
		if (readdirSync(departmentDir).length === 0) {
			continue;
		}
		const departmentPath = join(departmentDir, "department.yaml");
		if (!existsSync(departmentPath)) {
			throw new Error(`${departmentPath}: missing — every department folder needs a department.yaml.`);
		}
		const department = parseFile(departmentPath, DepartmentSchema);
		if (department.id !== folder) {
			throw new Error(
				`${departmentPath}: department id "${department.id}" does not match its folder name ("${folder}").`,
			);
		}
		if (departments.has(department.id)) {
			throw new Error(`${departmentPath}: duplicate department id "${department.id}".`);
		}
		departments.set(department.id, department);

		// departments/<d>/employees.yaml — the department's own roster. One
		// home department per person; other departments reference the id.
		const employeesPath = join(departmentsDir, folder, "employees.yaml");
		if (!existsSync(employeesPath)) {
			throw new Error(
				`${employeesPath}: missing — every department folder needs employees.yaml (use "employees: []" for none).`,
			);
		}
		for (const employee of parseFile(employeesPath, EmployeesFileSchema).employees) {
			if (employees.has(employee.id)) {
				throw new Error(
					`${employeesPath}: duplicate employee id "${employee.id}" (already defined in departments/${employeeHome.get(employee.id)}/employees.yaml — one home department per person).`,
				);
			}
			if ((employee.reports_to ?? []).includes(employee.id)) {
				throw new Error(`${employeesPath}: employee "${employee.id}" reports_to themselves.`);
			}
			employees.set(employee.id, employee);
			employeeHome.set(employee.id, folder);
			if (employee.authority === "manager") {
				const existing = managerByDepartment.get(department.id);
				if (existing) {
					throw new Error(
						`${employeesPath}: department "${department.id}" has two managers ("${existing.id}" and "${employee.id}") — exactly one employee per department holds authority: manager.`,
					);
				}
				managerByDepartment.set(department.id, employee);
			}
		}

		// The department layout is all four files — a missing one is a broken
		// hub, never an empty default (write `agents: []` / `assets: []`).
		const agentsPath = join(departmentsDir, folder, "agents.yaml");
		if (!existsSync(agentsPath)) {
			throw new Error(
				`${agentsPath}: missing — every department folder needs agents.yaml (use "agents: []" for none).`,
			);
		}
		for (const def of parseFile(agentsPath, AgentsFileSchema).agents) {
			if (agents.has(def.id)) {
				throw new Error(`${agentsPath}: duplicate agent id "${def.id}" (agent ids are unique office-wide).`);
			}
			// The folder IS the department — no department_id column to drift.
			const row: AgentRow = { ...def, department_id: department.id };
			agents.set(row.id, row);
			byEmployee.set(row.employee_id, [...(byEmployee.get(row.employee_id) ?? []), row]);
			byDepartment.set(department.id, [...(byDepartment.get(department.id) ?? []), row]);
		}

		const assetsPath = join(departmentsDir, folder, "assets.yaml");
		if (!existsSync(assetsPath)) {
			throw new Error(
				`${assetsPath}: missing — every department folder needs assets.yaml (use "assets: []" for none).`,
			);
		}
		for (const def of parseFile(assetsPath, AssetsFileSchema).assets) {
			if (assets.has(def.id)) {
				throw new Error(
					`${assetsPath}: duplicate asset id "${def.id}" (already defined in departments/${assetHome.get(def.id)}/assets.yaml — asset ids are unique office-wide).`,
				);
			}
			assets.set(def.id, { ...def, department_id: department.id });
			assetHome.set(def.id, folder);
		}
	}

	// Org-graph validation — a broken graph is unconstructible. Faults name
	// the employees.yaml they live in.
	const employeesFile = (employeeId: string) =>
		join(departmentsDir, employeeHome.get(employeeId) ?? "?", "employees.yaml");
	for (const employee of employees.values()) {
		for (const target of employee.reports_to ?? []) {
			if (!employees.has(target)) {
				throw new Error(
					`${employeesFile(employee.id)}: employee "${employee.id}" reports_to unknown employee "${target}".`,
				);
			}
		}
	}
	// A department with people needs its manager — escalation derives from them.
	for (const [departmentId] of departments) {
		const homed = [...employeeHome.entries()].some(([, home]) => home === departmentId);
		if (homed && !managerByDepartment.has(departmentId)) {
			throw new Error(
				`${join(departmentsDir, departmentId, "employees.yaml")}: department "${departmentId}" has employees but no manager — exactly one employee with authority: manager.`,
			);
		}
	}

	// Derived escalation: department -> home departments of its manager's
	// reports_to. Validate acyclicity now so board scope can walk freely.
	const parentsOf = (departmentId: string): string[] => {
		if (!departments.has(departmentId)) throw new Error(`Unknown department "${departmentId}".`);
		const manager = managerByDepartment.get(departmentId);
		if (!manager) return [];
		const parents = new Set<string>();
		for (const target of manager.reports_to ?? []) {
			const home = employeeHome.get(target);
			if (home !== undefined && home !== departmentId) parents.add(home);
		}
		return [...parents].sort();
	};
	{
		const walk = (departmentId: string, trail: string[]): void => {
			if (trail.includes(departmentId)) {
				throw new Error(
					`${join(departmentsDir, departmentId, "employees.yaml")}: escalation cycle detected at department "${departmentId}" (${[...trail, departmentId].join(" → ")}) — derived from managers' reports_to.`,
				);
			}
			for (const parent of parentsOf(departmentId)) {
				walk(parent, [...trail, departmentId]);
			}
		};
		for (const departmentId of departments.keys()) {
			walk(departmentId, []);
		}
	}

	const ancestorsOf = (departmentId: string): Set<string> => {
		const seen = new Set<string>();
		const queue = [...parentsOf(departmentId)];
		while (queue.length > 0) {
			const next = queue.pop() as string;
			if (seen.has(next)) continue;
			seen.add(next);
			queue.push(...parentsOf(next));
		}
		return seen;
	};

	const authorityIn = (employeeId: string, departmentId: string): Authority | undefined => {
		const employee = employees.get(employeeId);
		if (!employee) return undefined;
		// Home standing is the declared rank; elsewhere an agent row grants
		// member standing only — authority never travels across departments.
		if (employeeHome.get(employeeId) === departmentId) return employee.authority;
		const worksThere = (byEmployee.get(employeeId) ?? []).some((row) => row.department_id === departmentId);
		return worksThere ? "member" : undefined;
	};

	return {
		employees,
		departments,
		agents,
		assets,
		homeDepartment: (employeeId) => employeeHome.get(employeeId),
		managerOf: (departmentId) => managerByDepartment.get(departmentId),
		agentsByEmployee: (employeeId) => byEmployee.get(employeeId) ?? [],
		matchingAgent: (employeeId, departmentId, capabilityId) =>
			(byEmployee.get(employeeId) ?? []).find(
				(row) => row.department_id === departmentId && row.capability_id === capabilityId,
			),
		membersOf: (departmentId) => byDepartment.get(departmentId) ?? [],
		parentsOf,
		rootDepartments: () =>
			[...departments.keys()].filter((id) => managerByDepartment.has(id) && parentsOf(id).length === 0).sort(),
		descendants(departmentId: string): Set<string> {
			if (!departments.has(departmentId)) throw new Error(`Unknown department "${departmentId}".`);
			const result = new Set<string>();
			for (const other of departments.keys()) {
				if (other !== departmentId && ancestorsOf(other).has(departmentId)) {
					result.add(other);
				}
			}
			return result;
		},
		authorityIn,
		holdsAtLeast(employeeId, departmentId, level) {
			const held = authorityIn(employeeId, departmentId);
			return held !== undefined && AUTHORITY_ORDER.indexOf(held) >= AUTHORITY_ORDER.indexOf(level);
		},
	};
}

// ---------------------------------------------------------------------------
// Cross-module referential integrity (the list doctor v2 renders)
// ---------------------------------------------------------------------------

export interface IntegrityError {
	file: string;
	message: string;
}

/**
 * Row-level referential checks across office + capabilities + expertise.
 * Returns ALL findings (never throws) so the doctor can render the list;
 * buildContext throws when the list is non-empty.
 */
export function checkOfficeIntegrity(
	office: Office,
	capabilities: Map<string, Capability>,
	expertise: Map<string, string>,
): IntegrityError[] {
	const errors: IntegrityError[] = [];
	const agentsFile = (row: AgentRow) => `departments/${row.department_id}/agents.yaml`;

	for (const row of office.agents.values()) {
		if (!office.employees.has(row.employee_id)) {
			errors.push({
				file: agentsFile(row),
				message: `agent "${row.id}": employee_id "${row.employee_id}" not defined in any departments/*/employees.yaml.`,
			});
		}
		if (!capabilities.has(row.capability_id)) {
			errors.push({
				file: agentsFile(row),
				message: `agent "${row.id}": capability_id "${row.capability_id}" has no capabilities/${row.capability_id}.yaml.`,
			});
		}
	}

	for (const asset of office.assets.values()) {
		if (!office.employees.has(asset.owner)) {
			errors.push({
				file: `departments/${asset.department_id}/assets.yaml`,
				message: `asset "${asset.id}": owner "${asset.owner}" not defined in any departments/*/employees.yaml.`,
			});
		}
	}

	for (const capability of capabilities.values()) {
		const file = `capabilities/${capability.name}.yaml`;
		for (const note of capability.expertise) {
			if (!expertise.has(note)) {
				errors.push({
					file,
					message: `capability "${capability.name}": expertise "${note}" has no expertise/${note}.md.`,
				});
			}
		}
		if (capability.reports_to_capability !== null && !capabilities.has(capability.reports_to_capability)) {
			errors.push({
				file,
				message: `capability "${capability.name}": reports_to_capability "${capability.reports_to_capability}" does not exist.`,
			});
		}
	}

	return errors;
}

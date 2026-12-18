/**
 * The tasks store — `tasks/` on the hub is the STATE (one YAML file per
 * task, filename = id); activity is the AUDIT (creation and every
 * transition also log an entry). Task state mutates ONLY through this
 * module (the tasks.create/tasks.update tools and the CLI): `tasks/` is
 * deliberately outside the sandbox write roots, so a raw filesystem.write
 * cannot bypass canTransition. Ids are `<YYYYMMDD>-<human-slug>-<n>`,
 * collision-free across un-synced clients the same way per-user-per-day
 * activity files are — and exclusive-create (`wx`) makes same-machine
 * races mint the next number instead of overwriting.
 *
 * A task is owned by an EMPLOYEE or, with no owner set, sits on its
 * DEPARTMENT's backlog. Authority resolves against the owning department —
 * the task's own department_id, always.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { actorSlug, appendActivity } from "./activity.ts";
import { loadCapabilities } from "./capabilities.ts";
import { type AgentRow, loadOffice, type Office } from "./office.ts";
import { canTransition, loadWorkflows, requireWorkflow, type WorkflowDef } from "./workflows.ts";

export const TaskSchema = Type.Object(
	{
		id: Type.String({ minLength: 1 }),
		title: Type.String({ minLength: 1 }),
		workflow: Type.String({ minLength: 1 }),
		state: Type.String({ minLength: 1 }),
		/** The owning person; absent = the department's backlog. */
		owner_employee_id: Type.Optional(Type.String({ minLength: 1 })),
		department_id: Type.String({ minLength: 1 }),
		capability_id: Type.String({ minLength: 1 }),
		created_by_employee_id: Type.String({ minLength: 1 }),
		/** The agent that drafted it through its paired employee, when one did. */
		created_by_agent_id: Type.Optional(Type.Union([Type.String({ minLength: 1 }), Type.Null()])),
		created_ts: Type.String({ minLength: 1 }),
		priority: Type.Optional(
			Type.Union([Type.Literal("low"), Type.Literal("normal"), Type.Literal("high"), Type.Literal("urgent")]),
		),
		due: Type.Optional(Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" })),
		/** Pointers into activity/deliverables/tasks (free-form refs). */
		refs: Type.Optional(Type.Array(Type.String())),
		/** Open block: office-specific structure, preserved untouched. */
		meta: Type.Optional(Type.Unknown()),
	},
	// The old v1 task keys fail additionalProperties — clean break.
	{ additionalProperties: false },
);
export type Task = Static<typeof TaskSchema>;

export const DEFAULT_TASK_WORKFLOW = "task";

/** Minted-id shape (unicode names allowed, path separators impossible). */
const TASK_ID_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u;

function tasksDir(layerDir: string): string {
	return join(layerDir, "system", "tasks");
}

/** The ONE id → path door; a non-id never becomes a path component. */
function taskPath(layerDir: string, id: string): string {
	if (!TASK_ID_PATTERN.test(id)) {
		throw new Error(`Invalid task id "${id}".`);
	}
	return join(tasksDir(layerDir), `${id}.yaml`);
}

/** `<YYYYMMDD>-<actor-slug>-<n>`, n = highest existing suffix + 1. */
function nextTaskId(layerDir: string, ts: string, actor: string): string {
	const day = ts.slice(0, 10).replace(/-/g, "");
	if (!/^\d{8}$/.test(day)) {
		throw new Error(`Task ts must start with an ISO date (got "${ts}").`);
	}
	const prefix = `${day}-${actorSlug(actor)}-`;
	const dir = tasksDir(layerDir);
	const suffixes = existsSync(dir)
		? readdirSync(dir)
				.filter((f) => f.startsWith(prefix))
				.map((f) => Number(f.slice(prefix.length).replace(/\.ya?ml$/, "")))
				.filter((n) => Number.isInteger(n) && n > 0)
		: [];
	return `${prefix}${Math.max(0, ...suffixes) + 1}`;
}

/** Validate + overwrite an EXISTING task's file (transitions). */
function writeTask(layerDir: string, task: Task): void {
	const id = task.id;
	if (!Value.Check(TaskSchema, task)) {
		const first = [...Value.Errors(TaskSchema, task)][0];
		throw new Error(
			`Refusing to write invalid task "${id}": ${first ? `${first.instancePath || "(root)"} ${first.message}` : "schema mismatch"}`,
		);
	}
	mkdirSync(tasksDir(layerDir), { recursive: true });
	writeFileSync(taskPath(layerDir, task.id), stringifyYaml(task));
}

/**
 * Mint an id and create the file EXCLUSIVELY (`wx`): a concurrent creator
 * gets EEXIST and re-mints, so no write ever lands on someone else's file —
 * which also makes rollback-by-delete safe (we only delete what we created).
 */
function writeNewTask(layerDir: string, ts: string, idActor: string, build: (id: string) => Task): Task {
	mkdirSync(tasksDir(layerDir), { recursive: true });
	for (let attempt = 0; attempt < 50; attempt++) {
		const id = nextTaskId(layerDir, ts, idActor);
		const task = build(id);
		if (!Value.Check(TaskSchema, task)) {
			const first = [...Value.Errors(TaskSchema, task)][0];
			throw new Error(
				`Refusing to create invalid task: ${first ? `${first.instancePath || "(root)"} ${first.message}` : "schema mismatch"}`,
			);
		}
		try {
			writeFileSync(taskPath(layerDir, id), stringifyYaml(task), { flag: "wx" });
			return task;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "EEXIST") continue; // raced — re-mint
			throw error;
		}
	}
	throw new Error(`Could not mint a task id for "${idActor}" after 50 attempts.`);
}

export function loadTask(layerDir: string, id: string): Task {
	const path = taskPath(layerDir, id);
	if (!existsSync(path)) {
		throw new Error(`No task "${id}" (nothing at ${path}).`);
	}
	const raw = parseYaml(readFileSync(path, "utf8"));
	if (!Value.Check(TaskSchema, raw)) {
		const first = [...Value.Errors(TaskSchema, raw)][0];
		throw new Error(
			`${path}: invalid task: ${first ? `${first.instancePath || "(root)"} ${first.message}` : "schema mismatch"}`,
		);
	}
	if (raw.id !== id) {
		throw new Error(`${path}: task id "${raw.id}" does not match its filename ("${id}").`);
	}
	return raw;
}

export function listTasks(layerDir: string): Task[] {
	const dir = tasksDir(layerDir);
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.filter((f) => f.endsWith(".yaml") || f.endsWith(".yml"))
		.map((f) => loadTask(layerDir, f.replace(/\.ya?ml$/, "")))
		.sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * The task's owning department: its own department_id, validated. An owned
 * task also resolves the owner's matching agent row; no match = the error
 * state the Board (P4) and doctor (P6) surface; transitions are blocked
 * except a manager re-owning the task.
 */
export function resolveOwnership(
	task: Task,
	office: Office,
): { departmentId: string; ownerAgent?: AgentRow } | { error: string } {
	// Creation validates this reference, but task files are hand-editable —
	// a dangling department must surface as broken, never vanish.
	if (!office.departments.has(task.department_id)) {
		return {
			error:
				`Task ${task.id}: department_id "${task.department_id}" does not exist ` +
				`under departments/ — no owning department resolvable.`,
		};
	}
	if (task.owner_employee_id === undefined) {
		return { departmentId: task.department_id };
	}
	const ownerAgent = office.matchingAgent(task.owner_employee_id, task.department_id, task.capability_id);
	if (!ownerAgent) {
		return {
			error:
				`Task ${task.id}: ${task.owner_employee_id} owns this task, but has no ` +
				`${task.capability_id} agent in ${task.department_id} — the owner cannot act on it.`,
		};
	}
	return { departmentId: task.department_id, ownerAgent };
}

export interface CreateTaskOptions {
	title: string;
	/** The owning person; omit for the department's backlog. */
	ownerEmployeeId?: string;
	departmentId: string;
	capabilityId: string;
	createdByEmployeeId: string;
	/** The agent drafting through its paired employee, when one is. */
	createdByAgentId?: string;
	/**
	 * Uniqueness key for the id — ALWAYS the human behind the action
	 * (decisions.md): agent actor strings repeat across laptops, human names
	 * carry the same per-person guarantee activity files ride on.
	 */
	idActor: string;
	ts: string;
	workflow?: string;
	refs?: string[];
	priority?: Task["priority"];
	due?: string;
	meta?: unknown;
}

/** Validate the office references and return the id-less task fields. */
function prepareTaskFields(
	layerDir: string,
	options: CreateTaskOptions,
): { def: WorkflowDef; fields: Omit<Task, "id"> } {
	const workflowName = options.workflow ?? DEFAULT_TASK_WORKFLOW;
	const def = requireWorkflow(loadWorkflows(layerDir), workflowName, layerDir);
	const office = loadOffice(layerDir);
	if (!office.departments.has(options.departmentId)) {
		throw new Error(
			`Unknown department "${options.departmentId}" — departments: ${[...office.departments.keys()].join(", ")}.`,
		);
	}
	if (!loadCapabilities(layerDir).has(options.capabilityId)) {
		throw new Error(`Unknown capability "${options.capabilityId}" (nothing in capabilities/).`);
	}
	if (options.ownerEmployeeId !== undefined && !office.employees.has(options.ownerEmployeeId)) {
		throw new Error(`Unknown owner employee "${options.ownerEmployeeId}" (not in office/employees.yaml).`);
	}
	// Deliberately NOT required: a matching agent row for the owner triple —
	// creation ahead of hiring is legal; transitions enforce resolvability.
	const fields: Omit<Task, "id"> = {
		title: options.title,
		workflow: def.name,
		state: def.initial,
		...(options.ownerEmployeeId !== undefined ? { owner_employee_id: options.ownerEmployeeId } : {}),
		department_id: options.departmentId,
		capability_id: options.capabilityId,
		created_by_employee_id: options.createdByEmployeeId,
		...(options.createdByAgentId !== undefined ? { created_by_agent_id: options.createdByAgentId } : {}),
		created_ts: options.ts,
		...(options.priority !== undefined ? { priority: options.priority } : {}),
		...(options.due !== undefined ? { due: options.due } : {}),
		...(options.refs !== undefined ? { refs: options.refs } : {}),
		...(options.meta !== undefined ? { meta: options.meta } : {}),
	};
	return { def, fields };
}

/** Create at the workflow's initial state; logs `task_created` to activity. */
export function createTask(layerDir: string, options: CreateTaskOptions): Task {
	const { def, fields } = prepareTaskFields(layerDir, options);
	const task = writeNewTask(layerDir, options.ts, options.idActor, (id) => ({ id, ...fields }));
	const ownership = resolveOwnership(task, loadOffice(layerDir));
	try {
		appendActivity(layerDir, {
			ts: options.ts,
			actor: options.idActor,
			action: "task_created",
			subject: options.title,
			task: task.id,
			workflow: def.name,
			employee: options.createdByEmployeeId,
			...(options.createdByAgentId !== undefined && options.createdByAgentId !== null
				? { agent: options.createdByAgentId }
				: {}),
			...("departmentId" in ownership ? { department: ownership.departmentId } : {}),
			downstream: [options.ownerEmployeeId ?? options.departmentId],
			tags: ["task"],
		});
	} catch (error) {
		// State without audit is worse than no state: undo the creation
		// (safe: `wx` guarantees this file is ours).
		rmSync(taskPath(layerDir, task.id), { force: true });
		throw error;
	}
	return task;
}

export interface TransitionTaskOptions {
	id: string;
	to: string;
	/** The employee performing the move. */
	actorEmployeeId: string;
	/** The human behind the action — recorded as approver on `human: true` transitions. */
	actorHuman: string;
	/** The agent acting through its paired employee, when one is (audit only). */
	actorAgentId?: string;
	ts: string;
	/** Sets a new owner employee (assign from backlog, or reassignment riding an authorized move). */
	newOwnerEmployeeId?: string;
	/** Context override applied atomically with the owner (`/assign --department`); authority still resolves against the pre-move owning department. */
	newDepartmentId?: string;
	newCapabilityId?: string;
	/**
	 * True when an AGENT tool is the caller. `human: true` transitions are
	 * then rejected outright: a human approval must come through a human
	 * surface (the /board or `opendmo task move`), never be stamped by
	 * an autonomous agent on the human's behalf.
	 */
	viaAgentTool?: boolean;
}

/**
 * Validate against the task's workflow and the office graph, write the task
 * file FIRST (state is truth), then log `workflow_transition` to activity
 * (audit) — undoing the state write if the audit append fails.
 */
export function transitionTask(layerDir: string, options: TransitionTaskOptions): Task {
	const task = loadTask(layerDir, options.id);
	const def = requireWorkflow(loadWorkflows(layerDir), task.workflow, layerDir);
	const office = loadOffice(layerDir);
	if (options.newOwnerEmployeeId !== undefined && !office.employees.has(options.newOwnerEmployeeId)) {
		throw new Error(`Unknown new owner "${options.newOwnerEmployeeId}" (not in office/employees.yaml).`);
	}
	if (options.newDepartmentId !== undefined && !office.departments.has(options.newDepartmentId)) {
		throw new Error(
			`Unknown department "${options.newDepartmentId}" — departments: ${[...office.departments.keys()].join(", ")}.`,
		);
	}
	if (options.newCapabilityId !== undefined && !loadCapabilities(layerDir).has(options.newCapabilityId)) {
		throw new Error(`Unknown capability "${options.newCapabilityId}" (nothing in capabilities/).`);
	}
	const ownership = resolveOwnership(task, office);
	let transition: WorkflowDef["transitions"][number];
	let owningDepartmentId: string | undefined;
	if ("error" in ownership) {
		// Broken ownership: blocked except a manager re-owning the task over a
		// declared edge. canTransition cannot run against a broken owner, so
		// the edge is checked here.
		const edge = def.transitions.find((t) => t.from === task.state && t.to === options.to);
		const managerInDepartment = office.holdsAtLeast(options.actorEmployeeId, task.department_id, "manager");
		if (options.newOwnerEmployeeId === undefined || edge === undefined || !managerInDepartment) {
			throw new Error(
				`${ownership.error} Transitions are blocked until a manager in the ${task.department_id} ` +
					`department re-owns it (move it with a new owner set).`,
			);
		}
		transition = edge;
	} else {
		owningDepartmentId = ownership.departmentId;
		const check = canTransition(def, task.state, options.to, {
			actorEmployeeId: options.actorEmployeeId,
			office,
			owningDepartmentId: ownership.departmentId,
			ownerEmployeeId: task.owner_employee_id,
		});
		if (!check.ok) {
			throw new Error(check.reason);
		}
		transition = check.transition;
		// A `department` edge authorizes taking work YOURSELF (pickup is
		// self-assign, decisions.md); handing it to someone ELSE is lead+
		// territory. Gate on the ACTOR'S AUTHORITY, not on which edge
		// canTransition happened to match first — workflow edge order is
		// office-editable, so a `by: department` pickup edge ordered before a
		// `by: lead+` assign edge must not veto an authorized lead+ assignment.
		if (
			options.newOwnerEmployeeId !== undefined &&
			options.newOwnerEmployeeId !== options.actorEmployeeId &&
			!office.holdsAtLeast(options.actorEmployeeId, ownership.departmentId, "lead")
		) {
			throw new Error(
				`A department edge self-assigns — you can take this task yourself, but assigning it to ` +
					`${options.newOwnerEmployeeId} needs lead+ in ${ownership.departmentId} ` +
					`(you hold ${office.authorityIn(options.actorEmployeeId, ownership.departmentId) ?? "no standing there"}).`,
			);
		}
	}
	if (transition.human === true && options.viaAgentTool === true) {
		throw new Error(
			`Workflow "${def.name}" gates ${task.state} → ${options.to} behind a human approver — ` +
				`the human runs: opendmo task move ${task.id} --to ${options.to}`,
		);
	}
	const from = task.state;
	const updated: Task = { ...task, state: options.to };
	if (options.newOwnerEmployeeId !== undefined) {
		// Assign-from-backlog / reassignment: one atomic task write.
		updated.owner_employee_id = options.newOwnerEmployeeId;
	}
	// Context override (`/assign --department --capability`): rides the same write.
	if (options.newDepartmentId !== undefined) updated.department_id = options.newDepartmentId;
	if (options.newCapabilityId !== undefined) updated.capability_id = options.newCapabilityId;
	writeTask(layerDir, updated);
	// Audit names the owning department — after a re-own it may have become
	// resolvable even when the pre-move state was broken.
	const auditDepartment =
		owningDepartmentId ??
		(() => {
			const after = resolveOwnership(updated, office);
			return "departmentId" in after ? after.departmentId : undefined;
		})();
	try {
		appendActivity(layerDir, {
			ts: options.ts,
			actor: options.actorHuman,
			action: "workflow_transition",
			subject: task.title,
			task: task.id,
			workflow: def.name,
			employee: options.actorEmployeeId,
			...(options.actorAgentId !== undefined ? { agent: options.actorAgentId } : {}),
			...(auditDepartment !== undefined ? { department: auditDepartment } : {}),
			from,
			to: options.to,
			...(transition.human === true ? { human_approver: options.actorHuman } : {}),
			tags: ["task"],
		});
	} catch (error) {
		// State without audit is worse than no state: restore the old state.
		writeTask(layerDir, task);
		throw error;
	}
	return updated;
}

export interface CreateHandoffOptions {
	sourceTaskId: string;
	toEmployeeId: string;
	departmentId: string;
	capabilityId: string;
	title?: string;
	workflow?: string;
	actorEmployeeId: string;
	actorHuman: string;
	idActor: string;
	ts: string;
}

/**
 * Handoff (decisions.md): a NEW linked task owned by the target employee
 * with new department + capability context. `refs` link both directions; the
 * source task moves through its own workflow normally — never auto-moved
 * here. ONE `handoff` activity entry covers the whole mechanic (it IS the
 * new task's creation audit), so a failed append can roll back both files
 * without orphaning audit lines.
 */
export function createHandoff(layerDir: string, options: CreateHandoffOptions): Task {
	const source = loadTask(layerDir, options.sourceTaskId);
	const { fields } = prepareTaskFields(layerDir, {
		title: options.title ?? `Handoff: ${source.title}`,
		ownerEmployeeId: options.toEmployeeId,
		departmentId: options.departmentId,
		capabilityId: options.capabilityId,
		createdByEmployeeId: options.actorEmployeeId,
		idActor: options.idActor,
		ts: options.ts,
		workflow: options.workflow,
		refs: [`handoff-from:${options.sourceTaskId}`],
	});
	const created = writeNewTask(layerDir, options.ts, options.idActor, (id) => ({ id, ...fields }));
	const ownership = resolveOwnership(created, loadOffice(layerDir));
	try {
		writeTask(layerDir, { ...source, refs: [...(source.refs ?? []), `handoff-to:${created.id}`] });
		appendActivity(layerDir, {
			ts: options.ts,
			actor: options.actorHuman,
			action: "handoff",
			subject: `${options.sourceTaskId} → ${created.id} ("${created.title}")`,
			task: options.sourceTaskId,
			workflow: created.workflow,
			employee: options.actorEmployeeId,
			...("departmentId" in ownership ? { department: ownership.departmentId } : {}),
			downstream: [options.toEmployeeId],
			tags: ["task", "handoff"],
		});
	} catch (error) {
		// Undo BOTH sides: the new task and the source's back-ref
		// (safe: `wx` guarantees the new file is ours).
		rmSync(taskPath(layerDir, created.id), { force: true });
		writeTask(layerDir, source);
		throw error;
	}
	return created;
}

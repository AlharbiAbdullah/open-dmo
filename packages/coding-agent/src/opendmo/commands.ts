/**
 * The office command surface — the P5 deep module (mirrors board.ts). Slash
 * commands and their CLI equivalents resolve their intent here: the task
 * verbs (assign, take, handoff, review, done, move), the /office summary,
 * /switch validation + suggestion, and runtime agent inference. Every
 * function is pure over a layer dir, returns a human string, and throws
 * teaching errors on refusal. WRITES go through the P3 engine
 * (`transitionTask`, `createHandoff`) — the one validated path; commands
 * never touch `tasks/` directly. extension.ts and cli.ts stay one-liners.
 *
 * The named verbs are sugar over `moveTask` + structural transition selectors
 * (workflows.ts): the kernel never hardcodes an office's action or state
 * names, so `/move <task> <state>` is the general escape hatch and the loop's
 * every hop is reachable.
 */

import { type Capability, loadCapabilities } from "./capabilities.ts";
import { setActiveAgentId } from "./config.ts";
import { type AgentRow, loadOffice, type Office } from "./office.ts";
import { createHandoff, listTasks, loadTask, type Task, transitionTask } from "./tasks.ts";
import {
	assignTargetFrom,
	isTerminal,
	loadWorkflows,
	requireWorkflow,
	reviewTargetFrom,
	terminalTargetFrom,
	type WorkflowDef,
} from "./workflows.ts";

/** The human behind a typed command: the layer, their employee id, their name. */
export interface ActorContext {
	layerDir: string;
	employeeId: string;
	humanName: string;
}

interface MoveOptions {
	newOwnerEmployeeId?: string;
	newDepartmentId?: string;
	newCapabilityId?: string;
}

/**
 * The core move: transition `taskId` to `toState`, recording the actor's
 * INFERRED agent (matching their employee + the task's department + capability)
 * so the activity trail carries agent context (section-9 exit criterion).
 * viaAgentTool is left false — a human typed this, so human-gated moves pass.
 */
export function moveTask(actor: ActorContext, taskId: string, toState: string, opts: MoveOptions = {}): string {
	const office = loadOffice(actor.layerDir);
	const task = loadTask(actor.layerDir, taskId);
	const inferredAgent = office.matchingAgent(actor.employeeId, task.department_id, task.capability_id);
	const updated = transitionTask(actor.layerDir, {
		id: taskId,
		to: toState,
		actorEmployeeId: actor.employeeId,
		actorHuman: actor.humanName,
		actorAgentId: inferredAgent?.id,
		ts: new Date().toISOString(),
		newOwnerEmployeeId: opts.newOwnerEmployeeId,
		newDepartmentId: opts.newDepartmentId,
		newCapabilityId: opts.newCapabilityId,
	});
	const ownerNote = opts.newOwnerEmployeeId !== undefined ? ` (owner: ${updated.owner_employee_id})` : "";
	// Re-owning to someone with no matching agent is legal (hire later) but
	// must never be SILENT: the owner cannot act until the hat exists or a
	// manager re-scopes. Same note on every surface that can set an owner.
	if (
		opts.newOwnerEmployeeId !== undefined &&
		!office.matchingAgent(opts.newOwnerEmployeeId, updated.department_id, updated.capability_id)
	) {
		const note = describeMissingAgent(
			office,
			loadCapabilities(actor.layerDir),
			opts.newOwnerEmployeeId,
			updated.department_id,
			updated.capability_id,
		);
		return `${updated.id} → ${updated.state}${ownerNote}\n${note}`;
	}
	return `${updated.id} → ${updated.state}${ownerNote}`;
}

/** States reachable from `state`, for teaching errors. */
function reachableFrom(def: WorkflowDef, state: string): string {
	const targets = [...new Set(def.transitions.filter((t) => t.from === state).map((t) => t.to))];
	return targets.length > 0 ? targets.join(", ") : "(none — terminal state)";
}

/** `/assign <task> employee:<id> [--department --capability]` — a backlog handoff to a person. */
export function assignTask(
	actor: ActorContext,
	taskId: string,
	toEmployeeId: string,
	opts: { departmentId?: string; capabilityId?: string } = {},
): string {
	const task = loadTask(actor.layerDir, taskId);
	requireBacklog(task, "/assign");
	const def = requireWorkflow(loadWorkflows(actor.layerDir), task.workflow, actor.layerDir);
	const target = requireAssignTarget(def, task.state, "/assign");
	// The hire-later note (assigning without a matching agent) is appended by
	// moveTask itself — one note, every owner-setting surface.
	return moveTask(actor, taskId, target, {
		newOwnerEmployeeId: toEmployeeId,
		newDepartmentId: opts.departmentId,
		newCapabilityId: opts.capabilityId,
	});
}

/** `/take <task>` — self-assign from your own department's backlog. */
export function takeTask(actor: ActorContext, taskId: string): string {
	const task = loadTask(actor.layerDir, taskId);
	requireBacklog(task, "/take");
	const def = requireWorkflow(loadWorkflows(actor.layerDir), task.workflow, actor.layerDir);
	const target = requireAssignTarget(def, task.state, "/take");
	return moveTask(actor, taskId, target, { newOwnerEmployeeId: actor.employeeId });
}

/** `/review <task>` — submit into the workflow's review state. */
export function reviewTask(actor: ActorContext, taskId: string): string {
	const task = loadTask(actor.layerDir, taskId);
	const def = requireWorkflow(loadWorkflows(actor.layerDir), task.workflow, actor.layerDir);
	const target = reviewTargetFrom(def, task.state);
	if (target === undefined) {
		throw new Error(
			`/review: no review state is reachable from "${task.state}" in workflow "${def.name}" ` +
				`(reachable: ${reachableFrom(def, task.state)}). Use /move <task> <state> for intermediate steps.`,
		);
	}
	return moveTask(actor, taskId, target);
}

/** `/done <task>` — move into the terminal state (joiner + authority gates surface verbatim). */
export function markDone(actor: ActorContext, taskId: string): string {
	const task = loadTask(actor.layerDir, taskId);
	const def = requireWorkflow(loadWorkflows(actor.layerDir), task.workflow, actor.layerDir);
	const target = terminalTargetFrom(def, task.state);
	if (target === undefined) {
		throw new Error(
			`/done: no terminal state is reachable from "${task.state}" in workflow "${def.name}" ` +
				`(reachable: ${reachableFrom(def, task.state)}). Use /move <task> <state> to advance it.`,
		);
	}
	return moveTask(actor, taskId, target);
}

/** `/handoff <task> employee:<id> --department <id> --capability <id>` — the P3 handoff mechanic. */
export function handoffTask(
	actor: ActorContext,
	taskId: string,
	toEmployeeId: string,
	departmentId: string,
	capabilityId: string,
): string {
	const created = createHandoff(actor.layerDir, {
		sourceTaskId: taskId,
		toEmployeeId,
		departmentId,
		capabilityId,
		actorEmployeeId: actor.employeeId,
		actorHuman: actor.humanName,
		idActor: actor.humanName,
		ts: new Date().toISOString(),
	});
	return `handoff ${taskId} → ${created.id} (owner ${toEmployeeId}, ${departmentId}/${capabilityId})`;
}

function requireBacklog(task: Task, command: string): void {
	if (task.owner_employee_id !== undefined) {
		throw new Error(
			`${command}: task ${task.id} already has an owner (${task.owner_employee_id}). ` +
				`/handoff moves work downstream and /move changes its state — reassigning an owned task is a later phase.`,
		);
	}
}

function requireAssignTarget(def: WorkflowDef, state: string, command: string): string {
	const target = assignTargetFrom(def, state);
	if (target === undefined) {
		throw new Error(
			`${command}: "${state}" has no single next state in workflow "${def.name}" ` +
				`(reachable: ${reachableFrom(def, state)}). Use /move <task> <state>.`,
		);
	}
	return target;
}

// ---------------------------------------------------------------------------
// Inference, office summary, /switch
// ---------------------------------------------------------------------------

/** The ideas-doc miss message: "<name> owns this task, but has no <capability> agent in <branch>." */
export function describeMissingAgent(
	office: Office,
	capabilities: Map<string, Capability>,
	employeeId: string,
	departmentId: string,
	capabilityId: string,
): string {
	const name = office.employees.get(employeeId)?.name ?? employeeId;
	const capabilityDisplay = capabilities.get(capabilityId)?.display_name ?? capabilityId;
	const departmentName = office.departments.get(departmentId)?.name ?? departmentId;
	return `${name} owns this task, but has no ${capabilityDisplay} agent in ${departmentName}.`;
}

/** `/office` — structure summary: departments (manager + inferred members + assets), totals. */
export function renderOffice(layerDir: string): string {
	const office = loadOffice(layerDir);
	const lines = [
		`Office: ${office.employees.size} employees, ${office.agents.size} agents, ${office.departments.size} departments, ${office.assets.size} assets.`,
	];
	for (const department of [...office.departments.values()].sort((a, b) => a.id.localeCompare(b.id))) {
		lines.push(`\n${department.name} (${department.id})`);
		const manager = office.managerOf(department.id);
		const members = office.membersOf(department.id).length;
		const assets = [...office.assets.values()].filter((a) => a.department_id === department.id).length;
		lines.push(
			`  manager ${manager ? manager.name : "none"}, ${members} member${members === 1 ? "" : "s"}` +
				(assets > 0 ? `, ${assets} asset${assets === 1 ? "" : "s"}` : ""),
		);
	}
	return lines.join("\n");
}

/**
 * The agent to pair with for my current work: the first of my active
 * (non-terminal) owned tasks whose department + capability matches one of my
 * computed agents. "Active" is office-blind (non-terminal), not a hardcoded
 * state name.
 */
export function suggestAgent(
	office: Office,
	workflows: Map<string, WorkflowDef>,
	tasks: Task[],
	employeeId: string,
): { agentId: string; reason: string } | undefined {
	for (const task of tasks) {
		if (task.owner_employee_id !== employeeId) continue;
		const def = workflows.get(task.workflow);
		if (def && isTerminal(def, task.state)) continue;
		const agent = office.matchingAgent(employeeId, task.department_id, task.capability_id);
		if (agent) {
			return {
				agentId: agent.id,
				reason: `you have an active task ${task.id} in ${task.department_id} needing ${task.capability_id}`,
			};
		}
	}
	return undefined;
}

/** `/switch <id>` core: validate against computed agents, persist, return the row. */
export function switchAgent(layerDir: string, employeeId: string, agentId: string): AgentRow {
	const office = loadOffice(layerDir);
	const allowed = office.agentsByEmployee(employeeId);
	const row = allowed.find((candidate) => candidate.id === agentId);
	if (!row) {
		throw new Error(
			`"${agentId}" is not one of your computed agents (${allowed.map((r) => r.id).join(", ") || "none"}). ` +
				`Agents are computed from departments/*/agents.yaml for your employee_id.`,
		);
	}
	setActiveAgentId(layerDir, agentId);
	return row;
}

/** `/switch` (no arg): current employee + agent, available agents, and the suggestion. */
export function switchStatus(layerDir: string, employeeId: string, activeAgentId?: string): string {
	const office = loadOffice(layerDir);
	const allowed = office.agentsByEmployee(employeeId);
	const lines = [
		`Current employee: ${employeeId}`,
		`Current agent: ${activeAgentId ?? "none"}`,
		`Available:`,
		...allowed.map((row) => `  - ${row.id} — ${row.capability_id} in ${row.department_id}`),
	];
	const suggestion = suggestAgent(office, loadWorkflows(layerDir), listTasks(layerDir), employeeId);
	if (suggestion) lines.push(`Suggested: ${suggestion.agentId} — ${suggestion.reason}`);
	lines.push("Usage: /switch <agent-id>");
	return lines.join("\n");
}

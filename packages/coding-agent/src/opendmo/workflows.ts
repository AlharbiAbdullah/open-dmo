/**
 * Workflows as data — named state machines loaded from the hub
 * (workflows/*.yaml) and validated here. Apart from reading those files the
 * module is PURE: it is the ONE decider of who may move what between which
 * states. Callers (tasks.ts, the P4 Board, P5 commands) perform their own
 * writes and log their own activity entries; no flow is hardcoded.
 *
 * `by:` vocabulary, resolved against the task's OWNING DEPARTMENT (the
 * task's department_id): `assignee` (the owner employee), `department` (any
 * member of the owning department), and the authority thresholds `lead+`,
 * `manager` via office.holdsAtLeast. `human: true` marks transitions that
 * require a human approver. `review_states` lists the states the /review
 * intent selector targets.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import { parse as parseYaml } from "yaml";
import type { Authority, Office } from "./office.ts";

export const WorkflowTransitionSchema = Type.Object({
	from: Type.String({ minLength: 1 }),
	to: Type.String({ minLength: 1 }),
	action: Type.String({ minLength: 1 }),
	by: Type.String({ minLength: 1 }),
	human: Type.Optional(Type.Boolean()),
});
export type WorkflowTransition = Static<typeof WorkflowTransitionSchema>;

export const WorkflowDefSchema = Type.Object({
	name: Type.String({ minLength: 1 }),
	states: Type.Array(Type.String({ minLength: 1 }), { minItems: 1 }),
	initial: Type.String({ minLength: 1 }),
	transitions: Type.Array(WorkflowTransitionSchema),
	/** States the /review intent selector treats as review gateways. */
	review_states: Type.Optional(Type.Array(Type.String({ minLength: 1 }))),
	/** Open block: office-specific structure, preserved untouched. */
	meta: Type.Optional(Type.Unknown()),
});
export type WorkflowDef = Static<typeof WorkflowDefSchema>;

/** The `by:` vocabulary — the only terms a workflow may use. */
const BY_TERMS = new Set(["assignee", "department", "lead+", "manager"]);
/** Threshold terms → the authority level holdsAtLeast resolves. */
const THRESHOLDS: Record<string, Authority> = { "lead+": "lead", manager: "manager" };

/** Validate one definition beyond the schema: state and vocabulary references must resolve. */
function validateDef(def: WorkflowDef, source: string): void {
	const states = new Set(def.states);
	if (states.size !== def.states.length) {
		throw new Error(`${source}: workflow "${def.name}" lists a duplicate state.`);
	}
	if (!states.has(def.initial)) {
		throw new Error(`${source}: workflow "${def.name}" initial state "${def.initial}" is not in states.`);
	}
	for (const t of def.transitions) {
		for (const state of [t.from, t.to]) {
			if (!states.has(state)) {
				throw new Error(
					`${source}: workflow "${def.name}" transition "${t.action}" references unknown state "${state}".`,
				);
			}
		}
		if (!BY_TERMS.has(t.by)) {
			throw new Error(
				`${source}: workflow "${def.name}" transition "${t.action}" uses unknown by: term "${t.by}" — ` +
					`the vocabulary is assignee | department | lead+ | manager.`,
			);
		}
	}
	for (const state of def.review_states ?? []) {
		if (!states.has(state)) {
			throw new Error(`${source}: workflow "${def.name}" review_states names unknown state "${state}".`);
		}
	}
}

/** Load and validate every knowledge-base/workflows/*.yaml under `dir`, keyed by workflow name. */
export function loadWorkflows(dir: string): Map<string, WorkflowDef> {
	const workflowsDir = join(dir, "knowledge-base", "workflows");
	const workflows = new Map<string, WorkflowDef>();
	if (!existsSync(workflowsDir)) return workflows;
	for (const file of readdirSync(workflowsDir).filter((f) => f.endsWith(".yaml") || f.endsWith(".yml"))) {
		const path = join(workflowsDir, file);
		const raw = parseYaml(readFileSync(path, "utf8"));
		// Comment-only files are shipped skeletons (uncomment to adopt) —
		// skipped, same policy as office-policy.ts's null-parse defaults.
		if (raw === null || raw === undefined) continue;
		if (!Value.Check(WorkflowDefSchema, raw)) {
			const first = [...Value.Errors(WorkflowDefSchema, raw)][0];
			throw new Error(
				`${path}: invalid workflow: ${first ? `${first.instancePath || "(root)"} ${first.message}` : "schema mismatch"}`,
			);
		}
		validateDef(raw, path);
		if (workflows.has(raw.name)) {
			throw new Error(`${path}: duplicate workflow name "${raw.name}".`);
		}
		workflows.set(raw.name, raw);
	}
	return workflows;
}

/** A required workflow missing from the hub is a provisioning error, not a fallback case. */
export function requireWorkflow(workflows: Map<string, WorkflowDef>, name: string, dir: string): WorkflowDef {
	const def = workflows.get(name);
	if (!def) {
		throw new Error(
			`No "${name}" workflow on this hub (${join(dir, "knowledge-base", "workflows")}). ` +
				`The hub predates the pack layout — re-provision it or run \`opendmo hub update-packs\`.`,
		);
	}
	return def;
}

export interface TransitionContext {
	/** The employee performing the move. */
	actorEmployeeId: string;
	/** The office graph the authority terms resolve against. */
	office: Office;
	/** The task's owning department (its department_id). */
	owningDepartmentId: string;
	/** The task's owner employee, when it has one ("by: assignee"). */
	ownerEmployeeId?: string;
}

export type TransitionCheck = { ok: true; transition: WorkflowTransition } | { ok: false; reason: string };

/** A state with no outgoing transitions is terminal. */
export function isTerminal(def: WorkflowDef, state: string): boolean {
	return !def.transitions.some((t) => t.from === state);
}

function authorizes(by: string, ctx: TransitionContext): boolean {
	if (by === "assignee") {
		return ctx.ownerEmployeeId !== undefined && ctx.actorEmployeeId === ctx.ownerEmployeeId;
	}
	if (by === "department") {
		return ctx.office.membersOf(ctx.owningDepartmentId).some((row) => row.employee_id === ctx.actorEmployeeId);
	}
	const level = THRESHOLDS[by];
	return level !== undefined && ctx.office.holdsAtLeast(ctx.actorEmployeeId, ctx.owningDepartmentId, level);
}

/**
 * The actor's standing in the owning department, for teaching refusals.
 * Standing has two axes: authority (employees.yaml home) and working-roster
 * membership (an agent row). A new hire is homed before she is seated, and
 * the refusal must name the missing agent row, not just echo her authority.
 */
function standing(ctx: TransitionContext): string {
	const authority = ctx.office.authorityIn(ctx.actorEmployeeId, ctx.owningDepartmentId);
	if (authority === undefined) return "no standing there";
	const onRoster = ctx.office.membersOf(ctx.owningDepartmentId).some((row) => row.employee_id === ctx.actorEmployeeId);
	return onRoster ? authority : `${authority}, but no agent row — the working roster is departments/*/agents.yaml`;
}

/** May `actorEmployeeId` move `from` → `to`? First authorized transition wins. */
export function canTransition(def: WorkflowDef, from: string, to: string, ctx: TransitionContext): TransitionCheck {
	for (const state of [from, to]) {
		if (!def.states.includes(state)) {
			return { ok: false, reason: `Workflow "${def.name}" has no state "${state}".` };
		}
	}
	const candidates = def.transitions.filter((t) => t.from === from && t.to === to);
	if (candidates.length === 0) {
		return { ok: false, reason: `Workflow "${def.name}" does not allow ${from} → ${to}.` };
	}
	const authorized = candidates.find((transition) => authorizes(transition.by, ctx));
	if (!authorized) {
		const allowed = [...new Set(candidates.map((t) => t.by))].join(", ");
		return {
			ok: false,
			reason:
				`Workflow "${def.name}": ${from} → ${to} may only be done by: ${allowed} ` +
				`(resolved in department "${ctx.owningDepartmentId}"). ` +
				`Your standing there: ${standing(ctx)}.`,
		};
	}
	return { ok: true, transition: authorized };
}

/**
 * May the actor take EXACTLY this transition? canTransition answers "may I
 * move from → to via ANY edge"; the Board's approvals bucket must ask about
 * the specific `human: true` edge — a same-edge non-human transition (e.g.
 * `by: assignee` next to a gated `by: lead+`) must not smuggle a task into
 * someone's approvals.
 */
export function canTransitionVia(
	def: WorkflowDef,
	transition: WorkflowTransition,
	ctx: TransitionContext,
): TransitionCheck {
	if (!authorizes(transition.by, ctx)) {
		return {
			ok: false,
			reason:
				`Workflow "${def.name}": "${transition.action}" (${transition.from} → ${transition.to}) is by: ${transition.by} ` +
				`(resolved in department "${ctx.owningDepartmentId}"). Your standing there: ${standing(ctx)}.`,
		};
	}
	return { ok: true, transition };
}

/** Does any `from` → `to` transition require a human approver? */
export function requiredApprover(def: WorkflowDef, from: string, to: string): boolean {
	return def.transitions.some((t) => t.from === from && t.to === to && t.human === true);
}

// ---------------------------------------------------------------------------
// Structural intent selectors — map a command's INTENT to a target state
// without hardcoding office-editable action or state names. The Board's slash
// verbs (/review, /done, /take, /assign) are sugar over these; ambiguity is
// reported to the caller (undefined) so the command can teach "use /move".
// ---------------------------------------------------------------------------

/** Distinct `to` states reachable from `state` (any authority). */
function targetsFrom(def: WorkflowDef, state: string): string[] {
	return [...new Set(def.transitions.filter((t) => t.from === state).map((t) => t.to))];
}

/** The review state reachable from `state` (a transition whose target is in `review_states`), or undefined. */
export function reviewTargetFrom(def: WorkflowDef, state: string): string | undefined {
	const reviewStates = new Set(def.review_states ?? []);
	return targetsFrom(def, state).find((to) => reviewStates.has(to));
}

/** The terminal state reachable from `state` (a transition into a state with no outgoing moves), or undefined. */
export function terminalTargetFrom(def: WorkflowDef, state: string): string | undefined {
	return targetsFrom(def, state).find((to) => isTerminal(def, to));
}

/** The single next state from `state` (for assign/take); undefined when zero or ambiguous. */
export function assignTargetFrom(def: WorkflowDef, state: string): string | undefined {
	const targets = targetsFrom(def, state);
	return targets.length === 1 ? targets[0] : undefined;
}

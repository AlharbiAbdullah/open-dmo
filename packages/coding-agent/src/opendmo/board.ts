/**
 * The Board — the product surface over tasks/. This module answers WHO SEES
 * WHAT from the department graph (decisions.md): own = my tasks; downstream
 * = tasks of departments I hold lead+ in and of departments transitively
 * escalating into them; upstream = headline counts of the departments mine
 * escalate to; approvals = `human: true` moves I qualify for. Overlays are
 * DERIVED, never stored (task schema v2 is locked): `overdue` from `due`,
 * `needs-approval` from the workflow's human gates, every other word in the
 * statuses vocabulary by state-name match. Broken tasks (unknown workflow,
 * unresolvable ownership) are a classification, never an exception — the
 * Board renders them, doctor (P6) lists them, no board path throws on one.
 *
 * Everything below the two loaders is PURE compute over BoardDeps, so tests
 * hand-build task literals; extension.ts and cli.ts stay one-liners that
 * render the returned string.
 */

import { type Admin, type BoardView, loadAdmin } from "./admin.ts";
import { type AgentRow, loadOffice, type Office } from "./office.ts";
import { DEFAULT_TASK_WORKFLOW, listTasks, resolveOwnership, type Task } from "./tasks.ts";
import { canTransitionVia, isTerminal, loadWorkflows, type WorkflowDef } from "./workflows.ts";

// ---------------------------------------------------------------------------
// Deps + kernel defaults
// ---------------------------------------------------------------------------

export interface BoardDeps {
	office: Office;
	workflows: Map<string, WorkflowDef>;
	admin: Admin;
	tasks: Task[];
	/** Render date (YYYY-MM-DD) the `overdue` overlay compares `due` against. */
	today: string;
}

/** Compose a live BoardDeps from a layer dir (fresh tasks every render). */
export function loadBoardDeps(layerDir: string): BoardDeps {
	// LOCAL date, not toISOString's UTC one — around midnight the UTC day is
	// the wrong day for "overdue" (the rule is due before the render date).
	const now = new Date();
	const today = [
		now.getFullYear(),
		String(now.getMonth() + 1).padStart(2, "0"),
		String(now.getDate()).padStart(2, "0"),
	].join("-");
	return {
		office: loadOffice(layerDir),
		workflows: loadWorkflows(layerDir),
		admin: loadAdmin(layerDir),
		tasks: listTasks(layerDir),
		today,
	};
}

/** Fallbacks when admin/ files are missing — exact copies of the packs/base defaults. */
export const KERNEL_DEFAULT_VIEWS: Record<string, BoardView> = {
	manager_default: {
		show: ["own", "backlog", "upstream", "downstream", "approvals", "blocked"],
		colors: { upstream: "teal", downstream: "blue", own: "neutral", blocked: "red", overdue: "amber" },
	},
	employee_default: {
		show: ["own", "assigned_to_me", "handoffs_to_me", "backlog", "upstream", "blocked"],
		colors: { own: "neutral", upstream: "teal", blocked: "red", overdue: "amber" },
	},
};

export const KERNEL_DEFAULT_OVERLAYS = ["blocked", "needs-approval", "overdue", "escalated", "waiting-for-input"];

// ---------------------------------------------------------------------------
// Annotation — the ONE pass that resolves what every bucket reads
// ---------------------------------------------------------------------------

export interface AnnotatedTask {
	task: Task;
	/** The task's workflow definition, when the hub has it. */
	def?: WorkflowDef;
	/** Owning department (the task's department_id, validated). */
	owningDepartmentId?: string;
	ownerAgent?: AgentRow;
	/** Derived overlay words (Design ruling 1: never stored on the task). */
	overlays: string[];
	/** Set when the task cannot participate in board flow (the reason, teachably). */
	broken?: string;
}

/** The `overdue` and `needs-approval` words are computed, never state-matched. */
const COMPUTED_OVERLAYS = new Set(["overdue", "needs-approval"]);

export function annotate(deps: BoardDeps): AnnotatedTask[] {
	const vocabulary = deps.admin.statuses?.task_overlays ?? KERNEL_DEFAULT_OVERLAYS;
	return deps.tasks.map((task) => {
		const def = deps.workflows.get(task.workflow);
		const annotated: AnnotatedTask = { task, def, overlays: [] };
		// Ownership resolves independently of the workflow lookup: an
		// unknown-workflow task still carries its owning department, so broken
		// visibility can follow the graph.
		const ownership = resolveOwnership(task, deps.office);
		if ("error" in ownership) {
			annotated.broken = ownership.error;
		} else {
			annotated.owningDepartmentId = ownership.departmentId;
			annotated.ownerAgent = ownership.ownerAgent;
		}
		if (!def) {
			annotated.broken = `Task ${task.id}: unknown workflow "${task.workflow}" (nothing in workflows/).`;
		}
		for (const word of vocabulary) {
			if (!COMPUTED_OVERLAYS.has(word) && task.state === word) {
				annotated.overlays.push(word);
			}
		}
		if (def && task.due !== undefined && task.due < deps.today && !isTerminal(def, task.state)) {
			annotated.overlays.push("overdue");
		}
		if (def?.transitions.some((t) => t.from === task.state && t.human === true)) {
			annotated.overlays.push("needs-approval");
		}
		return annotated;
	});
}

// ---------------------------------------------------------------------------
// Visibility
// ---------------------------------------------------------------------------

export interface UpstreamHeadline {
	departmentId: string;
	/** Task count per workflow state — HEADLINE only, never cards. */
	counts: Record<string, number>;
}

export interface Visibility {
	/** Tasks I own (broken ones excluded — they sit in `broken`). */
	own: AnnotatedTask[];
	/** Own tasks where the ball is in my court (an outgoing `by: assignee` move). */
	assignedToMe: AnnotatedTask[];
	/** Own tasks handed to me, still at their workflow's initial state. */
	handoffsToMe: AnnotatedTask[];
	/** Ownerless tickets on a backlog I can claim from (agent row or home department). */
	backlog: AnnotatedTask[];
	/** Tasks of departments I hold lead+ in, plus their descendants (minus my own). */
	downstream: AnnotatedTask[];
	upstream: UpstreamHeadline[];
	/** Tasks with a `human: true` move from their current state that I qualify for. */
	approvals: AnnotatedTask[];
	/** Own + downstream tasks carrying the `blocked` overlay. */
	blocked: AnnotatedTask[];
	/** Broken tasks in my scope: mine, or lead+ in the task's department. */
	broken: AnnotatedTask[];
}

/** Departments the employee holds lead-or-above in, plus everything escalating into them. */
function downstreamScope(office: Office, employeeId: string): Set<string> {
	const scope = new Set<string>();
	for (const departmentId of office.departments.keys()) {
		if (office.holdsAtLeast(employeeId, departmentId, "lead")) {
			scope.add(departmentId);
			for (const descendant of office.descendants(departmentId)) {
				scope.add(descendant);
			}
		}
	}
	return scope;
}

export function visibilityFor(deps: BoardDeps, employeeId: string): Visibility {
	const office = deps.office;
	const annotated = annotate(deps);
	const scope = downstreamScope(office, employeeId);

	const healthy = annotated.filter((a) => a.broken === undefined);
	const own = healthy.filter((a) => a.task.owner_employee_id === employeeId);
	const assignedToMe = own.filter(
		(a) =>
			a.def !== undefined &&
			!isTerminal(a.def, a.task.state) &&
			a.def.transitions.some((t) => t.from === a.task.state && t.by === "assignee"),
	);
	const handoffsToMe = own.filter(
		(a) =>
			a.def !== undefined &&
			a.task.state === a.def.initial &&
			(a.task.refs ?? []).some((ref) => ref.startsWith("handoff-from:")),
	);
	const downstream = healthy.filter(
		(a) =>
			a.owningDepartmentId !== undefined &&
			scope.has(a.owningDepartmentId) &&
			a.task.owner_employee_id !== employeeId,
	);

	// Claimable backlog: same membership rule as boardCards/boardSummary — an
	// ownerless ticket in a department I hold an agent row in (or my home).
	const myDepartments = new Set(office.agentsByEmployee(employeeId).map((r) => r.department_id));
	const home = office.homeDepartment(employeeId);
	if (home !== undefined) myDepartments.add(home);
	const backlog = healthy.filter(
		(a) =>
			a.task.owner_employee_id === undefined &&
			a.owningDepartmentId !== undefined &&
			myDepartments.has(a.owningDepartmentId),
	);

	// Upstream: the DIRECT escalation targets of each department I have an
	// agent in — skipped when already fully visible downstream.
	const upstream: UpstreamHeadline[] = [];
	const parents = new Set<string>();
	for (const row of office.agentsByEmployee(employeeId)) {
		for (const parent of office.parentsOf(row.department_id)) {
			if (!scope.has(parent)) parents.add(parent);
		}
	}
	for (const departmentId of [...parents].sort()) {
		const counts: Record<string, number> = {};
		for (const a of healthy) {
			if (a.owningDepartmentId !== departmentId) continue;
			counts[a.task.state] = (counts[a.task.state] ?? 0) + 1;
		}
		upstream.push({ departmentId, counts });
	}

	const approvals = healthy.filter((a) => {
		if (a.def === undefined || a.owningDepartmentId === undefined) return false;
		const def = a.def;
		const owningDepartmentId = a.owningDepartmentId;
		// The SPECIFIC human-gated edge must authorize me — a same-edge
		// non-human transition (canTransition's "any edge" answer) is the
		// actor's own move, not an approval waiting on them.
		return def.transitions
			.filter((t) => t.from === a.task.state && t.human === true)
			.some(
				(t) =>
					canTransitionVia(def, t, {
						actorEmployeeId: employeeId,
						office,
						owningDepartmentId,
						ownerEmployeeId: a.task.owner_employee_id,
					}).ok,
			);
	});

	const blocked = [...own, ...downstream].filter((a) => a.overlays.includes("blocked"));

	// Broken visibility follows the same own ∪ downstream shape when the
	// owning department still resolves (e.g. unknown workflow); only a task
	// whose OWNERSHIP is unresolvable falls back to lead+ in the task's
	// department — the people P3 authorizes to re-own it.
	const broken = annotated.filter((a) => {
		if (a.broken === undefined) return false;
		if (a.task.owner_employee_id === employeeId) return true;
		if (a.owningDepartmentId !== undefined) return scope.has(a.owningDepartmentId);
		return (
			office.departments.has(a.task.department_id) && office.holdsAtLeast(employeeId, a.task.department_id, "lead")
		);
	});

	return { own, assignedToMe, handoffsToMe, backlog, downstream, upstream, approvals, blocked, broken };
}

/** /pending: everything needing MY action, deduped across its three sources. */
export function pendingFor(deps: BoardDeps, employeeId: string): AnnotatedTask[] {
	const visibility = visibilityFor(deps, employeeId);
	const pending = new Map<string, AnnotatedTask>();
	for (const a of [...visibility.assignedToMe, ...visibility.approvals, ...visibility.handoffsToMe]) {
		pending.set(a.task.id, a);
	}
	return [...pending.values()].sort((a, b) => a.task.id.localeCompare(b.task.id));
}

// ---------------------------------------------------------------------------
// Kanban cards — everything the employee may act on or watch, one flat list
// ---------------------------------------------------------------------------

export interface BoardCards {
	/** Healthy tasks in my orbit: own ∪ downstream ∪ claimable backlog, deduped. */
	cards: AnnotatedTask[];
	/** Broken tasks in my scope (rendered as a count; the text board lists them). */
	brokenCount: number;
}

/** The kanban surface's card set (P4 visibility rules, one flat list). */
export function boardCards(deps: BoardDeps, employeeId: string): BoardCards {
	const office = deps.office;
	const annotated = annotate(deps);
	const scope = downstreamScope(office, employeeId);
	const myDepartments = new Set(office.agentsByEmployee(employeeId).map((r) => r.department_id));
	const home = office.homeDepartment(employeeId);
	if (home !== undefined) myDepartments.add(home);
	const visible = new Map<string, AnnotatedTask>();
	for (const a of annotated) {
		if (a.broken !== undefined) continue;
		const own = a.task.owner_employee_id === employeeId;
		const downstream = a.owningDepartmentId !== undefined && scope.has(a.owningDepartmentId);
		const claimable =
			a.task.owner_employee_id === undefined &&
			a.owningDepartmentId !== undefined &&
			myDepartments.has(a.owningDepartmentId);
		if (own || downstream || claimable) visible.set(a.task.id, a);
	}
	const v = visibilityFor(deps, employeeId);
	return { cards: [...visible.values()], brokenCount: v.broken.length };
}

// ---------------------------------------------------------------------------
// Welcome summary — the startup banner's board digest (counts, never cards)
// ---------------------------------------------------------------------------

export interface BoardSummary {
	/** Moves waiting on ME (pendingFor's deduped count). */
	pending: number;
	/** My own tasks not yet at a terminal state. */
	activeOwn: number;
	/** Total capacity across my agent rows — the denominator for `activeOwn`. */
	capacity: number;
	/** My own tasks carrying the overdue / blocked overlay. */
	overdue: number;
	blocked: number;
	/** Unpicked tickets (no owner) on a department backlog I can claim from. */
	backlog: number;
	backlogUrgent: number;
}

/**
 * The counts the welcome banner shows. Backlog scope is membership-or-lead: a
 * ticket I could actually pick up (a department I hold an agent row in, or one
 * downstream of a department I lead). Everything else is my own plate.
 */
export function boardSummary(deps: BoardDeps, employeeId: string): BoardSummary {
	const office = deps.office;
	const annotated = annotate(deps);
	const scope = downstreamScope(office, employeeId);
	const myDepartments = new Set(office.agentsByEmployee(employeeId).map((r) => r.department_id));
	const healthy = annotated.filter((a) => a.broken === undefined);
	const own = healthy.filter((a) => a.task.owner_employee_id === employeeId);
	const activeOwn = own.filter((a) => a.def !== undefined && !isTerminal(a.def, a.task.state)).length;
	const capacity = office.agentsByEmployee(employeeId).reduce((total, r) => total + r.capacity, 0);
	const backlog = healthy.filter(
		(a) =>
			a.task.owner_employee_id === undefined &&
			a.owningDepartmentId !== undefined &&
			(myDepartments.has(a.owningDepartmentId) || scope.has(a.owningDepartmentId)),
	);
	return {
		pending: pendingFor(deps, employeeId).length,
		activeOwn,
		capacity,
		overdue: own.filter((a) => a.overlays.includes("overdue")).length,
		blocked: own.filter((a) => a.overlays.includes("blocked")).length,
		backlog: backlog.length,
		backlogUrgent: backlog.filter((a) => a.task.priority === "urgent").length,
	};
}

// ---------------------------------------------------------------------------
// View selection
// ---------------------------------------------------------------------------

/** manager_default when the employee holds lead+ ANYWHERE, else employee_default. */
export function selectView(deps: BoardDeps, employeeId: string): { name: string; view: BoardView } {
	const anyLead = [...deps.office.departments.keys()].some((id) => deps.office.holdsAtLeast(employeeId, id, "lead"));
	const name = anyLead ? "manager_default" : "employee_default";
	return { name, view: deps.admin.views?.[name] ?? KERNEL_DEFAULT_VIEWS[name] };
}

// ---------------------------------------------------------------------------
// Rendering — the ONLY place task lines and colors are formatted
// ---------------------------------------------------------------------------

/**
 * View color names → ANSI codes. The interactive theme module is TUI-only
 * and the kernel takes no new dependency, so this map IS the palette; an
 * unknown color name renders uncolored (an office typo must not crash the
 * board), and `neutral` is deliberately absent (uncolored).
 */
const ANSI_COLORS: Record<string, string> = { teal: "36", blue: "34", red: "31", amber: "33" };

function colorize(text: string, colorName: string | undefined, on: boolean): string {
	const code = colorName !== undefined ? ANSI_COLORS[colorName] : undefined;
	return on && code !== undefined ? `\x1b[${code}m${text}\x1b[0m` : text;
}

/**
 * `[owner] title (id, capability) · overlay,overlay` — every surface renders
 * cards through here. Overlays are derived opinions (never stored on the
 * task); naming them in text keeps them visible without color (pipes, logs).
 */
function taskLine(a: AnnotatedTask): string {
	const owner = a.task.owner_employee_id ?? `backlog:${a.task.department_id}`;
	const overlays = a.overlays.length > 0 ? ` · ${a.overlays.join(",")}` : "";
	const urgent = a.task.priority === "urgent" ? " · urgent" : "";
	return `[${owner}] ${a.task.title} (${a.task.id}, ${a.task.capability_id})${urgent}${overlays}`;
}

/** Overlay colors trump the bucket color: blocked red beats overdue amber beats the bucket. */
function cardColor(
	a: AnnotatedTask,
	bucketColor: string | undefined,
	colors: Record<string, string>,
): string | undefined {
	if (a.overlays.includes("blocked")) return colors.blocked ?? bucketColor;
	if (a.overlays.includes("overdue")) return colors.overdue ?? bucketColor;
	return bucketColor;
}

/** The five /board filters → the visibility bucket each renders. */
export const BOARD_FILTERS = ["mine", "upstream", "downstream", "blocked", "approvals"] as const;
export type BoardFilter = (typeof BOARD_FILTERS)[number];

const FILTER_BUCKET: Record<BoardFilter, string> = {
	mine: "own",
	upstream: "upstream",
	downstream: "downstream",
	blocked: "blocked",
	approvals: "approvals",
};

function cardBuckets(v: Visibility): Record<string, AnnotatedTask[]> {
	return {
		own: v.own,
		assigned_to_me: v.assignedToMe,
		handoffs_to_me: v.handoffsToMe,
		backlog: v.backlog,
		downstream: v.downstream,
		approvals: v.approvals,
		blocked: v.blocked,
	};
}

/** One bucket section: workflow-grouped kanban columns, cards through taskLine. */
function renderCardSection(
	name: string,
	annotated: AnnotatedTask[],
	colors: Record<string, string>,
	color: boolean,
): string[] {
	const lines = [colorize(`── ${name} (${annotated.length}) ──`, colors[name], color)];
	const byWorkflow = new Map<string, AnnotatedTask[]>();
	for (const a of annotated) {
		byWorkflow.set(a.task.workflow, [...(byWorkflow.get(a.task.workflow) ?? []), a]);
	}
	for (const [workflowName, group] of [...byWorkflow.entries()].sort(([x], [y]) => x.localeCompare(y))) {
		// Card buckets hold healthy tasks only, so the def always exists.
		const states = group[0].def?.states ?? [...new Set(group.map((a) => a.task.state))];
		if (byWorkflow.size > 1 || workflowName !== DEFAULT_TASK_WORKFLOW) {
			lines.push(`· ${workflowName}`);
		}
		for (const state of states) {
			const inState = group.filter((a) => a.task.state === state);
			lines.push(`${state} (${inState.length})`);
			for (const a of inState) {
				lines.push(`  ${colorize(taskLine(a), cardColor(a, colors[name], colors), color)}`);
			}
		}
	}
	return lines;
}

function renderUpstreamSection(upstream: UpstreamHeadline[], colors: Record<string, string>, color: boolean): string[] {
	const lines = [colorize(`── upstream (headline) ──`, colors.upstream, color)];
	for (const headline of upstream) {
		const counts = Object.entries(headline.counts)
			.sort(([x], [y]) => x.localeCompare(y))
			.map(([state, count]) => `${state} ${count}`)
			.join(", ");
		lines.push(colorize(`${headline.departmentId}: ${counts || "no open tasks"}`, colors.upstream, color));
	}
	return lines;
}

/** Live workload per agent of the departments contributing cards: active/capacity. */
function renderWorkloadFooter(deps: BoardDeps, v: Visibility): string[] {
	const departmentIds = new Set<string>();
	for (const a of [...v.own, ...v.downstream]) {
		if (a.owningDepartmentId !== undefined) departmentIds.add(a.owningDepartmentId);
	}
	if (departmentIds.size === 0) return [];
	const active = new Map<string, number>();
	const healthy = [...new Map([...v.own, ...v.downstream].map((a) => [a.task.id, a])).values()];
	for (const a of healthy) {
		if (a.ownerAgent === undefined || a.def === undefined || isTerminal(a.def, a.task.state)) continue;
		active.set(a.ownerAgent.id, (active.get(a.ownerAgent.id) ?? 0) + 1);
	}
	const lines = ["── workload ──"];
	for (const departmentId of [...departmentIds].sort()) {
		for (const row of deps.office.membersOf(departmentId)) {
			lines.push(`  ${row.id} ${active.get(row.id) ?? 0}/${row.capacity}`);
		}
	}
	return lines;
}

export interface RenderBoardOptions {
	filter?: BoardFilter;
	color: boolean;
}

/**
 * The /board and `opendmo board show` surface. No filter → the employee's
 * selected view (`show[]` order); a filter → that single bucket, view colors
 * still applied. Broken tasks and the workload footer ride the unfiltered
 * board only.
 */
export function renderBoardView(deps: BoardDeps, employeeId: string, options: RenderBoardOptions): string {
	if (options.filter !== undefined && !BOARD_FILTERS.includes(options.filter)) {
		throw new Error(`Unknown board filter "${options.filter}" — filters: ${BOARD_FILTERS.join(", ")}.`);
	}
	if (deps.tasks.length === 0) {
		return "No tasks. Create one with tasks.create (agents) or `opendmo task add`.";
	}
	const v = visibilityFor(deps, employeeId);
	const { view } = selectView(deps, employeeId);
	const buckets = cardBuckets(v);
	const keys = options.filter !== undefined ? [FILTER_BUCKET[options.filter]] : view.show;
	const filtered = options.filter !== undefined;

	const sections: string[][] = [];
	for (const key of keys) {
		if (key === "upstream") {
			if (v.upstream.length > 0) sections.push(renderUpstreamSection(v.upstream, view.colors, options.color));
			continue;
		}
		const bucket = buckets[key];
		if (bucket === undefined) continue; // a view naming an unknown bucket shows the rest
		if (bucket.length === 0 && !filtered) continue;
		sections.push(renderCardSection(key, bucket, view.colors, options.color));
	}
	if (!filtered && v.broken.length > 0) {
		sections.push([
			colorize(`── needs re-own (${v.broken.length}) ──`, view.colors.blocked, options.color),
			...v.broken.map((a) => `  ${a.broken}`),
		]);
	}
	if (!filtered) {
		const workload = renderWorkloadFooter(deps, v);
		if (workload.length > 0) sections.push(workload);
	}
	if (sections.length === 0) {
		return options.filter !== undefined
			? `Nothing in "${options.filter}" for ${employeeId}.`
			: `Board is clear for ${employeeId} — nothing visible right now.`;
	}
	return sections.map((lines) => lines.join("\n")).join("\n\n");
}

/** The /pending surface: everything needing MY action, one card line each. */
export function renderPending(deps: BoardDeps, employeeId: string, options: { color: boolean }): string {
	const pending = pendingFor(deps, employeeId);
	if (pending.length === 0) {
		return `Nothing pending for ${employeeId} — your queue is clear.`;
	}
	const { view } = selectView(deps, employeeId);
	const lines = [`── pending (${pending.length}) ──`];
	for (const a of pending) {
		lines.push(`  ${a.task.state}: ${colorize(taskLine(a), cardColor(a, undefined, view.colors), options.color)}`);
	}
	return lines.join("\n");
}

/** `opendmo task list`: one flat line per task (id, state, owner, title, due). */
export function renderTaskList(deps: BoardDeps): string {
	if (deps.tasks.length === 0) {
		return "No tasks. Create one with tasks.create (agents) or `opendmo task add`.";
	}
	const annotated = annotate(deps);
	return annotated
		.map((a) => {
			const due = a.task.due !== undefined ? ` due ${a.task.due}` : "";
			return `${a.task.id}  ${a.task.state}${due}  ${taskLine(a)}`;
		})
		.join("\n");
}

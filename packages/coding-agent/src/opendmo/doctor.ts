/**
 * Office-content checks — the office-graph half of `opendmo employee doctor` / `hub doctor`. The CLI
 * (cli.ts runDoctor) owns the MACHINE checks (git, join, hub, llm, skeletons,
 * version skew); this module owns the CONTENT checks over the loaded office:
 * referential integrity, task/owner/workflow validity, wip pressure, and
 * dangling task refs. It never throws — a broken office is
 * the thing being diagnosed — and it adds NOTHING on an unprovisioned
 * (skeleton) office, so a fresh join stays green (the skeletons check owns
 * "not filled in yet").
 *
 * Office-blind: it reports only ids present in the loaded data.
 */

import { loadCapabilities } from "./capabilities.ts";
import { loadExpertise } from "./expertise.ts";
import { checkOfficeIntegrity, loadOffice, type Office } from "./office.ts";
import { listTasks, resolveOwnership, type Task } from "./tasks.ts";
import { isTerminal, loadWorkflows, type WorkflowDef } from "./workflows.ts";

/** One doctor row. `warn` marks an advisory (never fails the exit code). */
export interface DoctorCheck {
	name: string;
	ok: boolean;
	detail: string;
	warn?: boolean;
}

/**
 * Content checks over the office graph. Returns [] on a skeleton office (the
 * skeletons machine check owns that); one failing "office-graph" row when the
 * office is present but unloadable for a non-skeleton reason; otherwise the
 * per-topic rows (all ok on a clean office).
 */
export function officeContentChecks(dir: string): DoctorCheck[] {
	let office: Office;
	try {
		office = loadOffice(dir);
	} catch (error) {
		const detail = message(error);
		// A skeleton (all-comments) office is not a fault here — a fresh join is
		// legitimately unprovisioned, and the skeletons check already says so.
		if (detail.includes("unfilled skeleton")) return [];
		return [{ name: "office-graph", ok: false, detail }];
	}

	const checks: DoctorCheck[] = [];
	// Each loader is guarded: a malformed capability/skill/workflow/task file is
	// a CONTENT fault the doctor must REPORT, not a crash.
	checks.push(guard("referential", () => referentialCheck(dir, office)));

	const workflows = tryLoad(() => loadWorkflows(dir));
	const tasks = tryLoad(() => listTasks(dir));
	if ("error" in workflows) {
		checks.push({ name: "task-workflows", ok: false, detail: `workflows/ unreadable: ${workflows.error}` });
	}
	if ("error" in tasks) {
		checks.push({ name: "task-owners", ok: false, detail: `tasks/ unreadable: ${tasks.error}` });
	}
	if ("value" in tasks) {
		const list = tasks.value;
		checks.push(taskOwnerCheck(office, list, "value" in workflows ? workflows.value : undefined));
		checks.push(danglingRefCheck(list, new Set(list.map((t) => t.id))));
		if ("value" in workflows) {
			checks.push(taskWorkflowCheck(workflows.value, list));
			checks.push(wipCheck(office, workflows.value, list));
		}
	}
	return checks;
}

function message(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** Run a check that may throw from a loader; a throw becomes a failing row. */
function guard(name: string, run: () => DoctorCheck): DoctorCheck {
	try {
		return run();
	} catch (error) {
		return { name, ok: false, detail: message(error) };
	}
}

/** Load something that may throw; wraps success/failure so callers stay throw-free. */
function tryLoad<T>(load: () => T): { value: T } | { error: string } {
	try {
		return { value: load() };
	} catch (error) {
		return { error: message(error) };
	}
}

/** Cross-module referential integrity (delegates to the P1 module). */
function referentialCheck(dir: string, office: Office): DoctorCheck {
	const errors = checkOfficeIntegrity(office, loadCapabilities(dir), loadExpertise(dir));
	if (errors.length === 0) {
		return { name: "referential", ok: true, detail: "office references resolve" };
	}
	const shown = errors.slice(0, 4).map((error) => `${error.file}: ${error.message}`);
	return {
		name: "referential",
		ok: false,
		detail: `${errors.length} broken reference${errors.length === 1 ? "" : "s"} — ${shown.join(" | ")}${errors.length > 4 ? ` (+${errors.length - 4} more)` : ""}`,
	};
}

/**
 * Every LIVE task's owner must resolve in its owning department. Terminal
 * tasks are history: a departed employee's closed cards keep her id forever
 * (S90 — leave well, remove the agent row) and must not read as breakage.
 */
function taskOwnerCheck(office: Office, tasks: Task[], workflows?: Map<string, WorkflowDef>): DoctorCheck {
	const broken = tasks
		.filter((task) => {
			const def = workflows?.get(task.workflow);
			return !(def && isTerminal(def, task.state));
		})
		.map((task) => resolveOwnership(task, office))
		.filter((ownership): ownership is { error: string } => "error" in ownership)
		.map((ownership) => ownership.error);
	if (broken.length === 0) {
		return { name: "task-owners", ok: true, detail: "every task resolves in its owning department" };
	}
	return { name: "task-owners", ok: false, detail: broken.join(" | ") };
}

/** Every task must name a known workflow and sit in one of its states. */
function taskWorkflowCheck(workflows: Map<string, WorkflowDef>, tasks: Task[]): DoctorCheck {
	const problems: string[] = [];
	for (const task of tasks) {
		const def = workflows.get(task.workflow);
		if (!def) {
			problems.push(`${task.id}: unknown workflow "${task.workflow}"`);
		} else if (!def.states.includes(task.state)) {
			problems.push(`${task.id}: state "${task.state}" is not in workflow "${def.name}"`);
		}
	}
	if (problems.length === 0) {
		return { name: "task-workflows", ok: true, detail: "every task is on a known workflow and state" };
	}
	return { name: "task-workflows", ok: false, detail: problems.join(" | ") };
}

/** Handoff refs must point at existing tasks. */
function danglingRefCheck(tasks: Task[], taskIds: Set<string>): DoctorCheck {
	const dangling: string[] = [];
	for (const task of tasks) {
		for (const ref of task.refs ?? []) {
			const match = /^handoff-(?:from|to):(.+)$/.exec(ref);
			if (match && !taskIds.has(match[1])) {
				dangling.push(`${task.id} → missing "${match[1]}"`);
			}
		}
	}
	if (dangling.length === 0) {
		return { name: "task-refs", ok: true, detail: "handoff refs resolve" };
	}
	return { name: "task-refs", ok: false, detail: `dangling handoff refs: ${dangling.join(", ")}` };
}

/** wip_limit pressure per department — displayed, never enforced (WARN). */
function wipCheck(office: Office, workflows: Map<string, WorkflowDef>, tasks: Task[]): DoctorCheck {
	const activeByDepartment = new Map<string, number>();
	for (const task of tasks) {
		const def = workflows.get(task.workflow);
		if (def && isTerminal(def, task.state)) continue;
		const ownership = resolveOwnership(task, office);
		if ("error" in ownership) continue;
		activeByDepartment.set(ownership.departmentId, (activeByDepartment.get(ownership.departmentId) ?? 0) + 1);
	}
	const over: string[] = [];
	for (const department of office.departments.values()) {
		const active = activeByDepartment.get(department.id) ?? 0;
		if (active > department.wip_limit) {
			over.push(`${department.id} ${active}/${department.wip_limit}`);
		}
	}
	if (over.length === 0) {
		return { name: "wip", ok: true, detail: "no department is over its wip_limit" };
	}
	return { name: "wip", ok: false, warn: true, detail: `over wip_limit (advisory): ${over.join(", ")}` };
}

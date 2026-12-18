/**
 * The read model over the employee's own synced layer (~/.open-dmo) — pure
 * functions from (layer dir, employee id) to the wire DTOs. Ported nearly
 * verbatim from the hub web tier's office-read.ts (webui-v2-archive): only
 * the tree changed (the local layer mirrors the hub root: departments/,
 * knowledge-base/, system/), so every loader reads unchanged.
 *
 * Authority is never re-implemented here: allowedTransitions is computed
 * with canTransitionVia — the same predicate transitionTask enforces — so
 * the GUI can never offer a move the engine would refuse.
 */

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { type ActivityFilter, entriesWithRefs } from "../../../coding-agent/src/opendmo/activity.ts";
import {
	type AnnotatedTask,
	type BoardDeps,
	boardSummary,
	pendingFor,
	selectView,
	visibilityFor,
} from "../../../coding-agent/src/opendmo/board.ts";
import { loadCapabilities } from "../../../coding-agent/src/opendmo/capabilities.ts";
import {
	currentVersion,
	loadDeliverable,
	loadTemplates,
	reviewFilesFor,
	templateOwner,
} from "../../../coding-agent/src/opendmo/deliverables.ts";
import type { Office } from "../../../coding-agent/src/opendmo/office.ts";
import { canTransitionVia } from "../../../coding-agent/src/opendmo/workflows.ts";
import type {
	ActivityEntryDto,
	AgentRowDto,
	BoardDto,
	DeliverableDetailDto,
	DeliverableSummaryDto,
	DeliverableVersionDto,
	MeDto,
	OfficeDto,
	TaskDto,
	UpstreamHeadlineDto,
} from "../shared/protocol.ts";

function agentRows(office: Office, employeeId: string, capabilityNames?: Map<string, string>): AgentRowDto[] {
	return office.agentsByEmployee(employeeId).map((row) => ({
		id: row.id,
		employeeId: row.employee_id,
		departmentId: row.department_id,
		departmentName: office.departments.get(row.department_id)?.name ?? row.department_id,
		capabilityId: row.capability_id,
		capabilityName: capabilityNames?.get(row.capability_id),
		status: row.status,
	}));
}

/** capability id -> display name, or empty when the layer has no capabilities dir. */
export function capabilityNamesFor(layerDir: string): Map<string, string> {
	try {
		return new Map([...loadCapabilities(layerDir)].map(([id, capability]) => [id, capability.name]));
	} catch {
		return new Map();
	}
}

export function buildMe(office: Office, employeeId: string, capabilityNames?: Map<string, string>): MeDto {
	const employee = office.employees.get(employeeId);
	if (!employee) {
		throw new Error(`employee "${employeeId}" is not in this office's roster.`);
	}
	const home = office.homeDepartment(employeeId);
	const isLeadAnywhere = [...office.departments.keys()].some((id) => office.holdsAtLeast(employeeId, id, "lead"));
	return {
		employeeId,
		name: employee.name,
		title: employee.title,
		email: employee.email,
		homeDepartmentId: home,
		homeDepartmentName: home !== undefined ? office.departments.get(home)?.name : undefined,
		authority: employee.authority,
		isLeadAnywhere,
		agents: agentRows(office, employeeId, capabilityNames),
	};
}

export function buildOffice(office: Office): OfficeDto {
	return {
		departments: [...office.departments.values()]
			.sort((a, b) => a.id.localeCompare(b.id))
			.map((department) => {
				const manager = office.managerOf(department.id);
				return {
					id: department.id,
					name: department.name,
					purpose: department.purpose,
					wipLimit: department.wip_limit,
					managerId: manager?.id,
					managerName: manager?.name,
					memberCount: office.membersOf(department.id).length,
					assetCount: [...office.assets.values()].filter((a) => a.department_id === department.id).length,
				};
			}),
		people: [...office.employees.values()]
			.sort((a, b) => a.id.localeCompare(b.id))
			.map((employee) => ({
				id: employee.id,
				name: employee.name,
				title: employee.title,
				email: employee.email,
				authority: employee.authority,
				homeDepartmentId: office.homeDepartment(employee.id),
				status: employee.status,
			})),
		agents: [...office.agents.values()]
			.sort((a, b) => a.id.localeCompare(b.id))
			.map((row) => ({
				id: row.id,
				employeeId: row.employee_id,
				departmentId: row.department_id,
				departmentName: office.departments.get(row.department_id)?.name ?? row.department_id,
				capabilityId: row.capability_id,
				status: row.status,
			})),
		assets: [...office.assets.values()]
			.sort((a, b) => a.id.localeCompare(b.id))
			.map((asset) => ({
				id: asset.id,
				name: asset.name,
				type: asset.type,
				ownerEmployeeId: asset.owner,
				departmentId: asset.department_id,
			})),
	};
}

/**
 * DTO-ify one annotated task FOR one employee: the moves offered are exactly
 * the specific transitions canTransitionVia authorizes for them from the
 * task's current state.
 */
export function toTaskDto(a: AnnotatedTask, deps: BoardDeps, employeeId: string): TaskDto {
	const allowed: TaskDto["allowedTransitions"] = [];
	if (a.def !== undefined && a.owningDepartmentId !== undefined && a.broken === undefined) {
		const def = a.def;
		for (const transition of def.transitions.filter((t) => t.from === a.task.state)) {
			const check = canTransitionVia(def, transition, {
				actorEmployeeId: employeeId,
				office: deps.office,
				owningDepartmentId: a.owningDepartmentId,
				ownerEmployeeId: a.task.owner_employee_id,
			});
			if (check.ok) {
				allowed.push({ action: transition.action, to: transition.to, human: transition.human === true });
			}
		}
	}
	return {
		id: a.task.id,
		title: a.task.title,
		workflow: a.task.workflow,
		state: a.task.state,
		ownerEmployeeId: a.task.owner_employee_id,
		departmentId: a.task.department_id,
		capabilityId: a.task.capability_id,
		priority: a.task.priority,
		due: a.task.due,
		refs: a.task.refs,
		createdTs: a.task.created_ts,
		createdByEmployeeId: a.task.created_by_employee_id,
		overlays: a.overlays,
		broken: a.broken,
		allowedTransitions: allowed,
	};
}

export function buildBoard(deps: BoardDeps, employeeId: string): BoardDto {
	const v = visibilityFor(deps, employeeId);
	const { name, view } = selectView(deps, employeeId);
	const dto = (a: AnnotatedTask) => toTaskDto(a, deps, employeeId);
	const upstream: UpstreamHeadlineDto[] = v.upstream.map((headline) => ({
		departmentId: headline.departmentId,
		counts: headline.counts,
	}));
	return {
		view: { name, show: view.show, colors: view.colors },
		buckets: {
			own: v.own.map(dto),
			assigned_to_me: v.assignedToMe.map(dto),
			handoffs_to_me: v.handoffsToMe.map(dto),
			backlog: v.backlog.map(dto),
			downstream: v.downstream.map(dto),
			approvals: v.approvals.map(dto),
			blocked: v.blocked.map(dto),
		},
		upstream,
		broken: v.broken.map(dto),
		summary: boardSummary(deps, employeeId),
	};
}

export function buildPending(deps: BoardDeps, employeeId: string): TaskDto[] {
	return pendingFor(deps, employeeId).map((a) => toTaskDto(a, deps, employeeId));
}

/** The caller's signing roles — the same capability ids the TUI /sign uses. */
function signerRoles(office: Office, employeeId: string): string[] {
	return office.agentsByEmployee(employeeId).map((row) => row.capability_id);
}

/** All deliverable ids: declared templates ∪ whatever exists under output/. */
function deliverableIds(layerDir: string): { ids: string[]; templates: ReturnType<typeof loadTemplates> } {
	const templates = loadTemplates(layerDir);
	const ids = new Set(templates.keys());
	const outputDir = join(layerDir, "system", "output");
	if (existsSync(outputDir)) {
		for (const entry of readdirSync(outputDir, { withFileTypes: true })) {
			if (entry.isDirectory()) ids.add(entry.name);
		}
	}
	return { ids: [...ids].sort(), templates };
}

function summarize(
	layerDir: string,
	office: Office,
	employeeId: string,
	id: string,
	templates: ReturnType<typeof loadTemplates>,
): DeliverableSummaryDto {
	const template = templates.get(id);
	const approvers = template?.approvers ?? [];
	const roles = signerRoles(office, employeeId);
	const current = loadDeliverable(layerDir, id);
	return {
		id,
		ownerCapabilityId: template ? templateOwner(template) : undefined,
		approvers,
		currentVersion: current?.meta.version,
		status: current?.meta.status,
		signedBy: current?.meta.signed_by ?? undefined,
		signedAt: current?.meta.signed_at ?? undefined,
		canSign: approvers.length === 0 || approvers.some((approver) => roles.includes(approver)),
		openReviewFiles: reviewFilesFor(layerDir, id).length,
	};
}

export function buildDeliverables(layerDir: string, office: Office, employeeId: string): DeliverableSummaryDto[] {
	const { ids, templates } = deliverableIds(layerDir);
	return ids.map((id) => summarize(layerDir, office, employeeId, id, templates));
}

export function buildDeliverable(
	layerDir: string,
	office: Office,
	employeeId: string,
	id: string,
	version?: number,
): DeliverableDetailDto | undefined {
	const { templates } = deliverableIds(layerDir);
	const latest = currentVersion(layerDir, id);
	const requested = loadDeliverable(layerDir, id, version);
	if (!requested && latest === undefined && !templates.has(id)) return undefined;
	const versions: DeliverableVersionDto[] = [];
	for (let v = 1; v <= (latest ?? 0); v++) {
		const loaded = loadDeliverable(layerDir, id, v);
		if (loaded) {
			versions.push({
				version: v,
				status: loaded.meta.status,
				authoredBy: loaded.meta.authored_by,
				signedBy: loaded.meta.signed_by ?? undefined,
				signedAt: loaded.meta.signed_at ?? undefined,
			});
		}
	}
	return {
		summary: summarize(layerDir, office, employeeId, id, templates),
		versions,
		version: requested?.meta.version ?? 0,
		body: requested?.body ?? "",
		citations: requested?.meta.framework_citations,
	};
}

export function buildActivity(layerDir: string, filter?: ActivityFilter): ActivityEntryDto[] {
	let items = entriesWithRefs(layerDir).map(({ entry, ref }) => ({ entry, ref }));
	if (filter?.actor) items = items.filter(({ entry }) => entry.actor === filter.actor);
	if (filter?.action) items = items.filter(({ entry }) => entry.action === filter.action);
	if (filter?.tag) items = items.filter(({ entry }) => entry.tags?.includes(filter.tag as string));
	if (filter?.task) items = items.filter(({ entry }) => entry.task === filter.task);
	if (filter?.since) items = items.filter(({ entry }) => entry.ts >= (filter.since as string));
	items.sort((a, b) => (a.entry.ts < b.entry.ts ? -1 : a.entry.ts > b.entry.ts ? 1 : 0));
	if (filter?.limit && items.length > filter.limit) {
		items = items.slice(items.length - filter.limit);
	}
	return items;
}

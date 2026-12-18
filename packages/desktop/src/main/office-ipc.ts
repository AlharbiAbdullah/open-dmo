/**
 * The invoke-verb table over the local office: thin registration only — each
 * verb maps 1:1 onto office-read builders or the engine's own command
 * functions against the employee's layer (`~/.open-dmo`). No write queue and
 * no auth: this IS the employee's machine, exactly like the TUI. After every
 * write the shell pushes `office_changed` so open screens refresh.
 *
 * Electron-free on purpose (module boundary rule): main.ts hands the verb
 * table to ipc.ts; tests call the verbs directly against a fixture layer.
 */

import { annotate, loadBoardDeps } from "../../../coding-agent/src/opendmo/board.ts";
import { syncRepo } from "../../../coding-agent/src/opendmo/cli.ts";
import {
	type ActorContext,
	handoffTask,
	markDone,
	moveTask,
	reviewTask,
	takeTask,
} from "../../../coding-agent/src/opendmo/commands.ts";
import { getOpendmoDir, loadMe, officeJoined } from "../../../coding-agent/src/opendmo/config.ts";
import { signDeliverable } from "../../../coding-agent/src/opendmo/deliverables.ts";
import { loadOffice } from "../../../coding-agent/src/opendmo/office.ts";
import type { ServerFrame } from "../shared/protocol.ts";
import {
	buildActivity,
	buildBoard,
	buildDeliverable,
	buildDeliverables,
	buildMe,
	buildOffice,
	buildPending,
	capabilityNamesFor,
	toTaskDto,
} from "./office-read.ts";

export type InvokeHandler = (args?: Record<string, unknown>) => unknown;

export interface OfficeVerbOptions {
	/** Test override; production uses the engine default (~/.open-dmo). */
	layerDir?: string;
	/** Change push — main sends office_changed to the window. */
	emit: (frame: ServerFrame) => void;
}

function str(args: Record<string, unknown> | undefined, key: string): string | undefined {
	const value = args?.[key];
	return typeof value === "string" && value.length > 0 ? value : undefined;
}

function requireStr(args: Record<string, unknown> | undefined, key: string): string {
	const value = str(args, key);
	if (value === undefined) throw new Error(`missing "${key}"`);
	return value;
}

export function officeVerbs(options: OfficeVerbOptions): Record<string, InvokeHandler> {
	const dir = () => options.layerDir ?? getOpendmoDir();

	/** The local employee, from me.md + the roster (the identity authority). */
	const identity = (): { employeeId: string; humanName: string } => {
		const layerDir = dir();
		if (!officeJoined(layerDir)) {
			throw new Error("unjoined: this machine has not joined an office yet (opendmo employee create).");
		}
		const employeeId = loadMe(layerDir).me.employee_id;
		const employee = loadOffice(layerDir).employees.get(employeeId);
		if (!employee) {
			throw new Error(`me.md names employee "${employeeId}" but the roster does not know them.`);
		}
		return { employeeId, humanName: employee.name };
	};

	const changed = () => options.emit({ type: "office_changed" });

	return {
		me: () => {
			const { employeeId } = identity();
			return buildMe(loadOffice(dir()), employeeId, capabilityNamesFor(dir()));
		},

		office: () => {
			identity();
			return buildOffice(loadOffice(dir()));
		},

		board: () => {
			const { employeeId } = identity();
			return buildBoard(loadBoardDeps(dir()), employeeId);
		},

		pending: () => {
			const { employeeId } = identity();
			return { items: buildPending(loadBoardDeps(dir()), employeeId) };
		},

		task: (args) => {
			const { employeeId } = identity();
			const id = requireStr(args, "id");
			const deps = loadBoardDeps(dir());
			// The SAME annotation pass the Board uses — one derivation of
			// overlays, ownership, and brokenness everywhere.
			const a = annotate(deps).find((candidate) => candidate.task.id === id);
			if (!a) throw new Error(`task "${id}" not found`);
			return toTaskDto(a, deps, employeeId);
		},

		activity: (args) => {
			identity();
			const limit = typeof args?.limit === "number" ? args.limit : 200;
			return {
				items: buildActivity(dir(), {
					task: str(args, "task"),
					limit,
				}),
			};
		},

		"task.act": (args) => {
			const { employeeId, humanName } = identity();
			const id = requireStr(args, "id");
			const verb = requireStr(args, "verb");
			const actor: ActorContext = { layerDir: dir(), employeeId, humanName };
			let result: string;
			switch (verb) {
				case "move":
					result = moveTask(actor, id, requireStr(args, "to"), {
						newOwnerEmployeeId: str(args, "newOwnerEmployeeId"),
						newDepartmentId: str(args, "newDepartmentId"),
						newCapabilityId: str(args, "newCapabilityId"),
					});
					break;
				case "take":
					result = takeTask(actor, id);
					break;
				case "handoff":
					result = handoffTask(
						actor,
						id,
						requireStr(args, "employeeId"),
						requireStr(args, "departmentId"),
						requireStr(args, "capabilityId"),
					);
					break;
				case "review":
					result = reviewTask(actor, id);
					break;
				case "done":
					result = markDone(actor, id);
					break;
				default:
					throw new Error(`unknown task verb "${verb}"`);
			}
			changed();
			return { result };
		},

		deliverables: () => {
			const { employeeId } = identity();
			return { items: buildDeliverables(dir(), loadOffice(dir()), employeeId) };
		},

		deliverable: (args) => {
			const { employeeId } = identity();
			const id = requireStr(args, "id");
			const version = typeof args?.version === "number" ? args.version : undefined;
			if (version !== undefined && (!Number.isInteger(version) || version < 1)) {
				throw new Error(`invalid version "${version}"`);
			}
			const detail = buildDeliverable(dir(), loadOffice(dir()), employeeId, id, version);
			if (!detail) throw new Error(`no deliverable "${id}"`);
			return detail;
		},

		"deliverable.sign": (args) => {
			const { employeeId, humanName } = identity();
			const id = requireStr(args, "id");
			// You sign what you READ: the renderer states which version was on
			// screen and the layer must still agree (TOCTOU guard — the agent
			// may have published a newer draft since the page loaded).
			const reviewed = args?.version;
			if (typeof reviewed !== "number" || !Number.isInteger(reviewed) || reviewed < 1) {
				throw new Error('missing "version" — the version shown on screen must accompany a sign request');
			}
			const layerDir = dir();
			// The roles gate AND the reviewed-version pin live in signDeliverable
			// itself (same seam the TUI /sign uses) — no check-then-sign gap here.
			const office = loadOffice(layerDir);
			const result = signDeliverable(layerDir, {
				deliverable: id,
				signedBy: humanName,
				signerRoles: office.agentsByEmployee(employeeId).map((row) => row.capability_id),
				expectedVersion: reviewed,
			});
			changed();
			return { version: result.version, preservedEdit: result.preservedEdit };
		},

		sync: () => {
			identity();
			const result = syncRepo(dir());
			changed();
			return result;
		},
	};
}

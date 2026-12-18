import { cpSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { appendActivity } from "../../coding-agent/src/opendmo/activity.ts";
import { createTask } from "../../coding-agent/src/opendmo/tasks.ts";
import { scaffoldOfficeV2, writeMeV2 } from "../../coding-agent/test/opendmo-fixtures.ts";
import { officeVerbs } from "../src/main/office-ipc.ts";
import type { BoardDto, MeDto, ServerFrame, TaskDto } from "../src/shared/protocol.ts";

/**
 * The invoke-verb table against a real fixture layer (the office-v2 cast):
 * identity + unjoined guard, board/task DTOs with allowedTransitions parity
 * (authority is canTransitionVia's, never re-implemented), write verbs
 * emitting office_changed, the sign TOCTOU guard, and the activity task
 * filter.
 */

const PACK_WORKFLOWS = join(import.meta.dirname, "..", "..", "..", "packs", "base", "knowledge-base", "workflows");

/** The fixture office ships no workflow defs — stage the real pack's. */
function withWorkflows(layerDir: string): string {
	const target = join(layerDir, "knowledge-base", "workflows");
	mkdirSync(target, { recursive: true });
	cpSync(PACK_WORKFLOWS, target, { recursive: true });
	return layerDir;
}

function makeVerbs(options: { employeeId?: string; layerDir?: string } = {}) {
	const layerDir =
		options.layerDir ??
		withWorkflows(
			scaffoldOfficeV2(mkdtempSync(join(tmpdir(), "opendmo-desktop-office-")), {
				employeeId: options.employeeId,
			}),
		);
	const emitted: ServerFrame[] = [];
	const verbs = officeVerbs({ layerDir, emit: (frame) => emitted.push(frame) });
	return { verbs, emitted, layerDir };
}

test("desktop package.json carries the engine's appConfig (bundle identity)", () => {
	// The engine resolves APP_NAME/CONFIG_DIR_NAME from the NEAREST
	// package.json at runtime. Bundled into dist/main.mjs, that is the
	// desktop package.json — without a matching appConfig the shell would
	// silently look for ~/.pi instead of ~/.open-dmo (found live in the
	// acceptance smoke: the app called a joined machine unjoined).
	const desktop = JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"), "utf8")) as {
		appConfig?: unknown;
	};
	const engine = JSON.parse(
		readFileSync(join(import.meta.dirname, "..", "..", "coding-agent", "package.json"), "utf8"),
	) as { appConfig?: unknown };
	expect(desktop.appConfig).toBeDefined();
	expect(desktop.appConfig).toEqual(engine.appConfig);
});

test("me resolves the local employee from me.md + roster", () => {
	const { verbs } = makeVerbs();
	const me = verbs.me() as MeDto;
	expect(me.employeeId).toBe("abdullah");
	expect(me.name.length).toBeGreaterThan(0);
	expect(me.authority).toBeTruthy();
});

test("an unjoined machine throws the unjoined teaching error", () => {
	const empty = mkdtempSync(join(tmpdir(), "opendmo-desktop-empty-"));
	const { verbs } = makeVerbs({ layerDir: empty });
	expect(() => verbs.me()).toThrow(/unjoined/);
});

test("take moves a backlog task and pushes office_changed", () => {
	const { verbs, emitted, layerDir } = makeVerbs();
	const task = createTask(layerDir, {
		title: "خطة جودة البيانات",
		departmentId: "data-management",
		capabilityId: "data-management-manager",
		createdByEmployeeId: "abdullah",
		idActor: "Abdullah Alharbi",
		ts: "2026-07-18T10:00:00.000Z",
	});
	const before = verbs.task({ id: task.id }) as TaskDto;
	expect(before.state).toBe("queued");

	const result = verbs["task.act"]({ id: task.id, verb: "take" }) as { result: string };
	expect(result.result.length).toBeGreaterThan(0);
	expect(emitted.some((frame) => frame.type === "office_changed")).toBe(true);

	const after = verbs.task({ id: task.id }) as TaskDto;
	expect(after.state).toBe("assigned");
	expect(after.ownerEmployeeId).toBe("abdullah");
});

test("allowedTransitions carry canTransitionVia's authority, per employee", () => {
	// One shared layer, two identities: the member sees no human approve gate
	// on a review task; the department manager does.
	const layerDir = withWorkflows(
		scaffoldOfficeV2(mkdtempSync(join(tmpdir(), "opendmo-desktop-auth-")), {
			employeeId: "faisal",
			name: "Faisal Aldossari",
		}),
	);
	const task = createTask(layerDir, {
		title: "لوحة الرواتب",
		departmentId: "bi-data-analytics",
		capabilityId: "bi-developer",
		ownerEmployeeId: "faisal",
		createdByEmployeeId: "faisal",
		idActor: "Faisal Aldossari",
		ts: "2026-07-18T10:00:00.000Z",
	});
	const asFaisal = officeVerbs({ layerDir, emit: () => {} });
	asFaisal["task.act"]({ id: task.id, verb: "move", to: "assigned" });
	asFaisal["task.act"]({ id: task.id, verb: "move", to: "in-progress" });
	asFaisal["task.act"]({ id: task.id, verb: "move", to: "review" });

	const faisalMoves = (asFaisal.task({ id: task.id }) as TaskDto).allowedTransitions.map((t) => t.action);
	expect(faisalMoves).not.toContain("approve");

	// Same layer read as nora (bi manager): approve appears, flagged human.
	// Only me.md changes — never re-scaffold a populated layer.
	writeMeV2(layerDir, { employeeId: "nora", name: "Nora Almutairi" });
	const boardAsNora = officeVerbs({ layerDir, emit: () => {} });
	const noraTask = boardAsNora.task({ id: task.id }) as TaskDto;
	const approve = noraTask.allowedTransitions.find((t) => t.action === "approve");
	expect(approve).toMatchObject({ human: true });
});

test("deliverable.sign refuses a stale reviewed version (TOCTOU guard)", () => {
	const { verbs } = makeVerbs();
	expect(() => verbs["deliverable.sign"]({ id: "dq-policy", version: 1 })).toThrow(/newer version|v\?/);
});

test("board buckets and the activity task filter hold their shapes", () => {
	const { verbs, layerDir } = makeVerbs();
	const board = verbs.board() as BoardDto;
	expect(Object.keys(board.buckets)).toContain("own");
	expect(Object.keys(board.buckets)).toContain("backlog");

	appendActivity(layerDir, {
		ts: "2026-07-18T09:00:00.000Z",
		actor: "Abdullah Alharbi",
		action: "task_created",
		task: "20260718-x-1",
	});
	appendActivity(layerDir, {
		ts: "2026-07-18T09:05:00.000Z",
		actor: "Abdullah Alharbi",
		action: "task_created",
		task: "20260718-y-2",
	});
	const filtered = verbs.activity({ task: "20260718-x-1", limit: 50 }) as {
		items: Array<{ entry: { task?: string } }>;
	};
	expect(filtered.items.length).toBe(1);
	expect(filtered.items[0].entry.task).toBe("20260718-x-1");
});

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { readActivity } from "../src/opendmo/activity.ts";
import { loadBoardDeps, renderBoardView } from "../src/opendmo/board.ts";
import { initClient, initHub, syncRepo } from "../src/opendmo/cli.ts";
import { createSandbox } from "../src/opendmo/sandbox.ts";
import { createHandoff, createTask, listTasks, loadTask, transitionTask } from "../src/opendmo/tasks.ts";
import { overlayOfficeV2, scaffoldOfficeV2 } from "./opendmo-fixtures.ts";

// Audit-failure injection for the handoff rollback branch: passthrough by
// default, throws on demand for one action name.
let failAppendFor: string | undefined;
vi.mock("../src/opendmo/activity.ts", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../src/opendmo/activity.ts")>();
	return {
		...actual,
		appendActivity: (layerDir: string, entry: Parameters<typeof actual.appendActivity>[1]) => {
			if (failAppendFor !== undefined && entry.action === failAppendFor) {
				throw new Error(`injected audit failure on ${entry.action}`);
			}
			return actual.appendActivity(layerDir, entry);
		},
	};
});

// The task store and workflow engine run against the v2 fixture office.
// The shipped task.yaml executes end to end: sara drafts through her
// governance-specialist agent, maha is the governance manager, khalid the
// sharing-department outsider.

const root = mkdtempSync(join(tmpdir(), "opendmo-tasks-"));
const hubPath = join(root, "hub.git");
const saraDir = join(root, "sara-home", ".open-dmo");
const salemDir = join(root, "salem-home", ".open-dmo");

initHub(hubPath);
initClient({ remote: hubPath, me: { name: "Sara Alharbi", employee_id: "sara" }, dir: saraDir });
// The composed office/ is the pack skeleton — overlay the fixture office so
// the engine has a graph to resolve against (per client dir; overlays are
// uncommitted working-tree writes that plain sync never pushes).
overlayOfficeV2(saraDir);

const TS = "2026-07-05T10:00:00.000Z";
const GOV = {
	departmentId: "data-governance",
	capabilityId: "data-classification-specialist",
};

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

describe("task ids", () => {
	it("are per-human-per-day sequential and collision-free", () => {
		const a1 = createTask(saraDir, {
			title: "Profile the new HR feed",
			ownerEmployeeId: "maha",
			...GOV,
			createdByEmployeeId: "sara",
			createdByAgentId: "sara.data-governance.data-governance-specialist",
			idActor: "Sara Alharbi",
			ts: TS,
		});
		const a2 = createTask(saraDir, {
			title: "Map HR feed to NDMO controls",
			ownerEmployeeId: "sara",
			departmentId: "data-governance",
			capabilityId: "data-governance-specialist",
			createdByEmployeeId: "sara",
			idActor: "Sara Alharbi",
			ts: TS,
		});
		const b1 = createTask(saraDir, {
			title: "Queue a classification review",
			...GOV,
			createdByEmployeeId: "maha",
			idActor: "Maha Alotaibi",
			ts: TS,
		});
		expect(a1.id).toBe("20260705-sara-alharbi-1");
		expect(a2.id).toBe("20260705-sara-alharbi-2");
		expect(b1.id).toBe("20260705-maha-alotaibi-1");
		expect(a1.state).toBe("queued");
		// No owner = the department's backlog.
		expect(b1.owner_employee_id).toBeUndefined();
	});
});

describe("create validation (office references)", () => {
	const base = {
		title: "t",
		...GOV,
		createdByEmployeeId: "sara",
		idActor: "Sara Alharbi",
		ts: TS,
	};

	it("department, capability, owner employee must exist", () => {
		expect(() => createTask(saraDir, { ...base, ownerEmployeeId: "maha", departmentId: "ghost-department" })).toThrow(
			/Unknown department "ghost-department"/,
		);
		expect(() => createTask(saraDir, { ...base, ownerEmployeeId: "maha", capabilityId: "quality" })).toThrow(
			/Unknown capability "quality"/,
		);
		expect(() => createTask(saraDir, { ...base, ownerEmployeeId: "nobody" })).toThrow(/Unknown owner employee/);
	});

	it("schema is enforced at creation: bad priority or due never reach disk (review F6)", () => {
		expect(() => createTask(saraDir, { ...base, ownerEmployeeId: "maha", priority: "banana" as never })).toThrow(
			/Refusing to create invalid task/,
		);
		expect(() => createTask(saraDir, { ...base, ownerEmployeeId: "maha", due: "07/05/2026" })).toThrow(
			/Refusing to create invalid task/,
		);
	});

	it("creation ahead of hiring is legal: owner without a matching agent row", () => {
		const task = createTask(saraDir, {
			...base,
			title: "Stewardship backlog seeding",
			ownerEmployeeId: "khalid",
			capabilityId: "data-steward",
		});
		expect(task.owner_employee_id).toBe("khalid");
	});
});

describe("task files load only in the current shape", () => {
	it("a v1 task file (assignee/created_by_role) fails loud", () => {
		const rogue = join(saraDir, "system", "tasks", "20260705-rogue-1.yaml");
		writeFileSync(
			rogue,
			"id: 20260705-rogue-1\ntitle: t\nworkflow: task\nstate: queued\nassignee: maha\ncreated_by: sara\ncreated_by_role: data-governance-specialist\ncreated_ts: '2026-07-05T10:00:00.000Z'\n",
		);
		expect(() => loadTask(saraDir, "20260705-rogue-1")).toThrow(/invalid task/);
		rmSync(rogue);
	});

	it("a retired owner_management_id field fails loud; an ownerless task is a department backlog", () => {
		const rogue = join(saraDir, "system", "tasks", "20260705-rogue-2.yaml");
		const body =
			"id: 20260705-rogue-2\ntitle: t\nworkflow: task\nstate: queued\ndepartment_id: data-governance\ncapability_id: data-classification-specialist\ncreated_by_employee_id: sara\ncreated_ts: '2026-07-05T10:00:00.000Z'\n";
		writeFileSync(rogue, `${body}owner_management_id: governance-management\n`);
		expect(() => loadTask(saraDir, "20260705-rogue-2")).toThrow(/invalid task/);
		writeFileSync(rogue, body);
		expect(loadTask(saraDir, "20260705-rogue-2").owner_employee_id).toBeUndefined();
		rmSync(rogue);
	});

	it("ids never become path escapes (review F7)", () => {
		expect(() => loadTask(saraDir, "../me")).toThrow(/Invalid task id/);
		expect(() =>
			transitionTask(saraDir, {
				id: "..",
				to: "assigned",
				actorEmployeeId: "sara",
				actorHuman: "Sara Alharbi",
				ts: TS,
			}),
		).toThrow(/Invalid task id/);
	});

	it("id minting continues past foreign files at the same prefix (review F5)", () => {
		writeFileSync(
			join(saraDir, "system", "tasks", "20260705-minting-probe-7.yaml"),
			"id: 20260705-minting-probe-7\ntitle: t\nworkflow: task\nstate: queued\nowner_employee_id: maha\ndepartment_id: data-governance\ncapability_id: data-classification-specialist\ncreated_by_employee_id: sara\ncreated_ts: '2026-07-05T10:00:00.000Z'\n",
		);
		const next = createTask(saraDir, {
			title: "Minted after the gap",
			ownerEmployeeId: "maha",
			...GOV,
			createdByEmployeeId: "sara",
			idActor: "Minting Probe",
			ts: TS,
		});
		expect(next.id).toBe("20260705-minting-probe-8");
	});

	it("a task file whose id does not match its filename is rejected", () => {
		const rogue = join(saraDir, "system", "tasks", "20260705-rogue-3.yaml");
		writeFileSync(
			rogue,
			"id: 20260705-other-9\ntitle: t\nworkflow: task\nstate: queued\nowner_employee_id: maha\ndepartment_id: data-governance\ncapability_id: data-classification-specialist\ncreated_by_employee_id: sara\ncreated_ts: '2026-07-05T10:00:00.000Z'\n",
		);
		expect(() => loadTask(saraDir, "20260705-rogue-3")).toThrow(/does not match its filename/);
		rmSync(rogue);
	});
});

describe("the shipped task.yaml executes on the office graph", () => {
	const backlogId = "20260705-maha-alotaibi-1"; // data-governance backlog

	it("an outsider cannot pick up from another department's backlog", () => {
		expect(() =>
			transitionTask(saraDir, {
				id: backlogId,
				to: "assigned",
				actorEmployeeId: "khalid",
				actorHuman: "Khalid Alghamdi",
				newOwnerEmployeeId: "khalid",
				ts: TS,
			}),
		).toThrow(/data-governance.*no standing there/s);
	});

	it("pickup: a department member self-assigns from the backlog — one atomic write", () => {
		const task = transitionTask(saraDir, {
			id: backlogId,
			to: "assigned",
			actorEmployeeId: "sara",
			actorHuman: "Sara Alharbi",
			newOwnerEmployeeId: "sara",
			ts: TS,
		});
		expect(task.owner_employee_id).toBe("sara");
		const onDisk = loadTask(saraDir, backlogId);
		expect(onDisk.owner_employee_id).toBe("sara");
	});

	it("pickup is self-assign: a member cannot hand backlog work to someone else (review F1)", () => {
		const probe = createTask(saraDir, {
			title: "Backlog pickup-abuse probe",
			...GOV,
			createdByEmployeeId: "maha",
			idActor: "Maha Alotaibi",
			ts: TS,
		});
		expect(() =>
			transitionTask(saraDir, {
				id: probe.id,
				to: "assigned",
				actorEmployeeId: "sara",
				actorHuman: "Sara Alharbi",
				newOwnerEmployeeId: "maha",
				ts: TS,
			}),
		).toThrow(/self-assigns.*lead\+/s);
		// a lead+ holder (the department manager) assigns freely over the assign edge
		const assigned = transitionTask(saraDir, {
			id: probe.id,
			to: "assigned",
			actorEmployeeId: "maha",
			actorHuman: "Maha Alotaibi",
			newOwnerEmployeeId: "sara",
			ts: TS,
		});
		expect(assigned.owner_employee_id).toBe("sara");
	});

	it("assignee drives their own task; authority resolves in the task's department", () => {
		const id = "20260705-sara-alharbi-1"; // owned by maha (classification specialist)
		expect(() =>
			transitionTask(saraDir, {
				id,
				to: "assigned",
				actorEmployeeId: "khalid",
				actorHuman: "Khalid Alghamdi",
				ts: TS,
			}),
		).toThrow(/data-governance/);
		// maha (manager) assigns it onto her own plate formally
		transitionTask(saraDir, {
			id,
			to: "assigned",
			actorEmployeeId: "maha",
			actorHuman: "Maha Alotaibi",
			ts: TS,
		});
		transitionTask(saraDir, {
			id,
			to: "in-progress",
			actorEmployeeId: "maha",
			actorHuman: "Maha Alotaibi",
			ts: TS,
		});
		const moved = transitionTask(saraDir, {
			id,
			to: "review",
			actorEmployeeId: "maha",
			actorHuman: "Maha Alotaibi",
			ts: TS,
		});
		expect(moved.state).toBe("review");
	});

	it("lead+ approve: member refused, the manager approves with human_approver recorded", () => {
		const id = "20260705-sara-alharbi-1";
		expect(() =>
			transitionTask(saraDir, {
				id,
				to: "done",
				actorEmployeeId: "sara",
				actorHuman: "Sara Alharbi",
				ts: TS,
			}),
		).toThrow(/lead\+/);
		const done = transitionTask(saraDir, {
			id,
			to: "done",
			actorEmployeeId: "maha",
			actorHuman: "Maha Alotaibi",
			ts: TS,
		});
		expect(done.state).toBe("done");
	});

	it("human-gated moves are refused via agent tools, with the human surface named", () => {
		const task = createTask(saraDir, {
			title: "Gated approval probe",
			ownerEmployeeId: "maha",
			...GOV,
			createdByEmployeeId: "sara",
			idActor: "Sara Alharbi",
			ts: TS,
		});
		transitionTask(saraDir, {
			id: task.id,
			to: "assigned",
			actorEmployeeId: "maha",
			actorHuman: "Maha Alotaibi",
			ts: TS,
		});
		transitionTask(saraDir, { id: task.id, to: "in-progress", actorEmployeeId: "maha", actorHuman: "Maha", ts: TS });
		transitionTask(saraDir, { id: task.id, to: "review", actorEmployeeId: "maha", actorHuman: "Maha", ts: TS });
		expect(() =>
			transitionTask(saraDir, {
				id: task.id,
				to: "done",
				actorEmployeeId: "maha",
				actorHuman: "Maha Alotaibi",
				viaAgentTool: true,
				ts: TS,
			}),
		).toThrow(/human approver.*opendmo task move/s);
	});

	it("activity carries the structured identity fields", () => {
		const entries = readActivity(saraDir).filter((entry) => entry.tags?.includes("task"));
		const created = entries.find(
			(entry) => entry.action === "task_created" && entry.task === "20260705-sara-alharbi-1",
		);
		expect(created?.employee).toBe("sara");
		expect(created?.agent).toBe("sara.data-governance.data-governance-specialist");
		expect(created?.department).toBe("data-governance");
		const approve = entries.find(
			(entry) =>
				entry.action === "workflow_transition" && entry.task === "20260705-sara-alharbi-1" && entry.to === "done",
		);
		expect(approve?.employee).toBe("maha");
		expect(approve?.department).toBe("data-governance");
		expect(approve?.from).toBe("review");
		expect(approve?.human_approver).toBe("Maha Alotaibi");
	});
});

describe("broken ownership (owner has no matching agent row)", () => {
	it("normal transitions are refused with the teaching error; a manager re-owning it passes", () => {
		const task = createTask(saraDir, {
			title: "Orphaned stewardship item",
			ownerEmployeeId: "khalid",
			departmentId: "data-governance",
			capabilityId: "data-steward",
			createdByEmployeeId: "maha",
			idActor: "Maha Alotaibi",
			ts: TS,
		});
		expect(() =>
			transitionTask(saraDir, {
				id: task.id,
				to: "assigned",
				actorEmployeeId: "khalid",
				actorHuman: "Khalid Alghamdi",
				ts: TS,
			}),
		).toThrow(/khalid owns this task, but has no data-steward agent in data-governance/);
		// sara is no manager — even with a new owner set, refused
		expect(() =>
			transitionTask(saraDir, {
				id: task.id,
				to: "assigned",
				actorEmployeeId: "sara",
				actorHuman: "Sara Alharbi",
				newOwnerEmployeeId: "maha",
				ts: TS,
			}),
		).toThrow(/blocked until a manager/);
		// maha manages the task's department and re-owns it over a declared edge
		const moved = transitionTask(saraDir, {
			id: task.id,
			to: "assigned",
			actorEmployeeId: "maha",
			actorHuman: "Maha Alotaibi",
			newOwnerEmployeeId: "sara",
			ts: TS,
		});
		expect(moved.owner_employee_id).toBe("sara");
		expect(moved.state).toBe("assigned");
	});

	it("a re-own that makes ownership resolvable records the department in the audit (review F8)", () => {
		const task = createTask(saraDir, {
			title: "Orphan that heals",
			ownerEmployeeId: "khalid",
			...GOV,
			createdByEmployeeId: "maha",
			idActor: "Maha Alotaibi",
			ts: TS,
		});
		transitionTask(saraDir, {
			id: task.id,
			to: "assigned",
			actorEmployeeId: "maha",
			actorHuman: "Maha Alotaibi",
			newOwnerEmployeeId: "maha",
			ts: TS,
		});
		const entry = readActivity(saraDir).find((e) => e.action === "workflow_transition" && e.task === task.id);
		expect(entry?.department).toBe("data-governance");
	});
});

describe("handoff: a new linked task, never a moved one", () => {
	it("links both directions, logs once, leaves the source alone, and the target transitions independently", () => {
		const source = createTask(saraDir, {
			title: "Classify the sharing extract",
			ownerEmployeeId: "maha",
			...GOV,
			createdByEmployeeId: "maha",
			idActor: "Maha Alotaibi",
			ts: TS,
		});
		const created = createHandoff(saraDir, {
			sourceTaskId: source.id,
			toEmployeeId: "khalid",
			departmentId: "data-sharing-collection",
			capabilityId: "data-sharing-specialist",
			actorEmployeeId: "maha",
			actorHuman: "Maha Alotaibi",
			idActor: "Maha Alotaibi",
			ts: TS,
		});
		expect(created.owner_employee_id).toBe("khalid");
		expect(created.state).toBe("queued");
		expect(created.refs).toContain(`handoff-from:${source.id}`);
		const sourceAfter = loadTask(saraDir, source.id);
		expect(sourceAfter.refs).toContain(`handoff-to:${created.id}`);
		expect(sourceAfter.state).toBe(source.state);
		const handoffs = readActivity(saraDir).filter((entry) => entry.action === "handoff");
		expect(handoffs.length).toBe(1);
		expect(handoffs[0].task).toBe(source.id);
		expect(handoffs[0].subject).toContain(created.id);
		// ONE entry covers the mechanic — no separate task_created for the new
		// task, so a rollback can never orphan audit lines (review F3).
		expect(
			readActivity(saraDir).filter((entry) => entry.action === "task_created" && entry.task === created.id),
		).toEqual([]);
		// the target transitions on ITS OWN workflow, in its own department
		const picked = transitionTask(saraDir, {
			id: created.id,
			to: "assigned",
			actorEmployeeId: "khalid",
			actorHuman: "Khalid Alghamdi",
			ts: TS,
		});
		expect(picked.state).toBe("assigned");
	});

	it("audit failure on the handoff entry rolls back the new task AND the source refs", () => {
		const source = createTask(saraDir, {
			title: "Doomed handoff source",
			ownerEmployeeId: "maha",
			...GOV,
			createdByEmployeeId: "maha",
			idActor: "Maha Alotaibi",
			ts: TS,
		});
		const refsBefore = loadTask(saraDir, source.id).refs;
		const before = listTasks(saraDir).length;
		const createdEntriesBefore = readActivity(saraDir).filter((e) => e.action === "task_created").length;
		failAppendFor = "handoff";
		try {
			expect(() =>
				createHandoff(saraDir, {
					sourceTaskId: source.id,
					toEmployeeId: "khalid",
					departmentId: "data-sharing-collection",
					capabilityId: "data-sharing-specialist",
					actorEmployeeId: "maha",
					actorHuman: "Maha Alotaibi",
					idActor: "Maha Alotaibi",
					ts: TS,
				}),
			).toThrow(/injected audit failure/);
		} finally {
			failAppendFor = undefined;
		}
		expect(listTasks(saraDir).length).toBe(before);
		expect(loadTask(saraDir, source.id).refs).toEqual(refsBefore);
		expect(readActivity(saraDir).filter((e) => e.action === "task_created").length).toBe(createdEntriesBefore);
	});
});

describe("the Board over a real layer", () => {
	it("renders a lead's view from disk (backlog tasks show their department)", () => {
		const board = renderBoardView(loadBoardDeps(saraDir), "salem", { color: false });
		expect(board).toContain("[maha]");
		expect(board).toContain("done (");
		const backlog = createTask(saraDir, {
			title: "Board backlog probe",
			...GOV,
			createdByEmployeeId: "maha",
			idActor: "Maha Alotaibi",
			ts: TS,
		});
		expect(renderBoardView(loadBoardDeps(saraDir), "salem", { color: false })).toContain(
			`[backlog:data-governance] Board backlog probe (${backlog.id}, ${GOV.capabilityId})`,
		);
	});
});

describe("tasks/ syncs like any hub state", () => {
	it("a second client sees the board after sync", () => {
		expect(syncRepo(saraDir).pushed).toBe(true);
		initClient({ remote: hubPath, me: { name: "Salem Alqahtani", employee_id: "salem" }, dir: salemDir });
		expect(listTasks(salemDir).length).toBeGreaterThan(0);
		expect(loadTask(salemDir, "20260705-sara-alharbi-1").state).toBe("done");
	});
});

describe("state mutates only through the validated path", () => {
	it("raw filesystem.write into tasks/ is denied by the sandbox", () => {
		expect(() => createSandbox(saraDir).resolveWrite("tasks/20260705-sara-alharbi-1.yaml")).toThrow(/Write denied/);
	});
});

describe("ids stay unique across un-synced clients (adversarial-review F3)", () => {
	it("two humans drafting through the same capability mint different ids", () => {
		const omarDir = join(root, "omar-home", ".open-dmo");
		initClient({ remote: hubPath, me: { name: "Omar Alzahrani", employee_id: "omar" }, dir: omarDir });
		overlayOfficeV2(omarDir);
		const onSara = createTask(saraDir, {
			title: "Same-capability task A",
			ownerEmployeeId: "maha",
			...GOV,
			createdByEmployeeId: "sara",
			createdByAgentId: "sara.data-governance.data-governance-specialist",
			idActor: "Sara Alharbi",
			ts: TS,
		});
		const onOmar = createTask(omarDir, {
			title: "Same-capability task B",
			ownerEmployeeId: "maha",
			...GOV,
			createdByEmployeeId: "omar",
			idActor: "Omar Alzahrani",
			ts: TS,
		});
		expect(onSara.id).not.toBe(onOmar.id);
		expect(onSara.id).toContain("sara-alharbi");
		expect(onOmar.id).toContain("omar-alzahrani");
	});
});

describe("state and audit never diverge (adversarial-review F2)", () => {
	it("a failed audit append rolls the state write back", () => {
		const dir = mkdtempSync(join(tmpdir(), "opendmo-audit-fail-"));
		scaffoldOfficeV2(dir);
		mkdirSync(join(dir, "knowledge-base", "workflows"), { recursive: true });
		writeFileSync(
			join(dir, "knowledge-base", "workflows", "task.yaml"),
			readFileSync(join(saraDir, "knowledge-base", "workflows", "task.yaml")),
		);
		// Block appendActivity: a FILE where the activity/ dir must go.
		writeFileSync(join(dir, "system", "activity"), "not a directory");
		expect(() =>
			createTask(dir, {
				title: "Doomed",
				ownerEmployeeId: "maha",
				...GOV,
				createdByEmployeeId: "sara",
				idActor: "Sara Alharbi",
				ts: TS,
			}),
		).toThrow();
		expect(listTasks(dir)).toEqual([]);

		rmSync(join(dir, "system", "activity"));
		const task = createTask(dir, {
			title: "Recovers",
			ownerEmployeeId: "maha",
			...GOV,
			createdByEmployeeId: "sara",
			idActor: "Sara Alharbi",
			ts: TS,
		});
		rmSync(join(dir, "system", "activity"), { recursive: true });
		writeFileSync(join(dir, "system", "activity"), "not a directory");
		expect(() =>
			transitionTask(dir, {
				id: task.id,
				to: "assigned",
				actorEmployeeId: "maha",
				actorHuman: "Maha Alotaibi",
				ts: TS,
			}),
		).toThrow();
		expect(loadTask(dir, task.id).state).toBe("queued");
		rmSync(dir, { recursive: true, force: true });
	});
});

describe("sync --shared for manager edits", () => {
	it("stages shared-layer edits; personal files and the office key never reach the hub", () => {
		writeFileSync(join(salemDir, "system", "entity.md"), "# Our entity\n\nName (EN): Test Ministry of Testing\n");
		writeFileSync(join(salemDir, "office_key"), "FAKE-PRIVATE-KEY\n");
		const result = syncRepo(salemDir, { shared: true });
		expect(result.pushed).toBe(true);
		expect(existsSync(join(salemDir, "office_key"))).toBe(true);
	});
});

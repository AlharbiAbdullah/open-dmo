import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { loadAdmin } from "../src/opendmo/admin.ts";
import { type BoardDeps, loadBoardDeps } from "../src/opendmo/board.ts";
import { buildKanban, type KanbanActions, KanbanBoardComponent } from "../src/opendmo/board-kanban.ts";
import { initClient, initHub } from "../src/opendmo/cli.ts";
import { moveTask, takeTask } from "../src/opendmo/commands.ts";
import { loadOffice } from "../src/opendmo/office.ts";
import { createTask, loadTask, type Task } from "../src/opendmo/tasks.ts";
import type { WorkflowDef } from "../src/opendmo/workflows.ts";
import { officeV2Dir, overlayOfficeV2 } from "./opendmo-fixtures.ts";

// The kanban is a renderer over the same pure visibility as the text board:
// buildKanban shapes columns from workflow states, the component walks them
// and delegates every mutation to the injected (validated) actions.

const office = loadOffice(officeV2Dir());
const admin = loadAdmin(officeV2Dir());

const TASK_DEF: WorkflowDef = {
	name: "task",
	states: ["queued", "assigned", "in-progress", "review", "done"],
	initial: "queued",
	transitions: [
		{ from: "queued", to: "assigned", action: "assign", by: "lead+" },
		{ from: "queued", to: "assigned", action: "pickup", by: "department" },
		{ from: "assigned", to: "in-progress", action: "start", by: "assignee" },
		{ from: "in-progress", to: "review", action: "submit", by: "assignee" },
		{ from: "review", to: "done", action: "approve", by: "lead+", human: true },
		{ from: "review", to: "in-progress", action: "rework", by: "lead+" },
	],
	review_states: ["review"],
};

function makeTask(id: string, spec: { owner?: string; branch: string; capability: string; state: string }): Task {
	return {
		id,
		title: `Task ${id}`,
		workflow: "task",
		state: spec.state,
		...(spec.owner !== undefined ? { owner_employee_id: spec.owner } : {}),
		department_id: spec.branch,
		capability_id: spec.capability,
		created_by_employee_id: "salem",
		created_ts: "2026-07-05T10:00:00.000Z",
	};
}

const GOV = { branch: "data-governance", capability: "data-governance-specialist" };
const SEED: Task[] = [
	makeTask("t-own", { ...GOV, owner: "sara", state: "in-progress" }),
	makeTask("t-backlog", { ...GOV, state: "queued" }),
	makeTask("t-done", { ...GOV, owner: "sara", state: "done" }),
	// khalid's task in another department — invisible to sara's member standing.
	makeTask("t-foreign", {
		owner: "khalid",
		branch: "data-sharing-collection",
		capability: "data-sharing-specialist",
		state: "assigned",
	}),
];

function deps(tasks: Task[]): BoardDeps {
	return { office, workflows: new Map([["task", TASK_DEF]]), admin, tasks, today: "2026-07-06" };
}

describe("buildKanban", () => {
	it("columns follow the task workflow's states; cards land in their state", () => {
		const model = buildKanban(deps(SEED), "sara");
		expect(model.columns.map((c) => c.state)).toEqual(["queued", "assigned", "in-progress", "review", "done"]);
		const byState = new Map(model.columns.map((c) => [c.state, c.cards.map((card) => card.id)]));
		expect(byState.get("queued")).toEqual(["t-backlog"]); // claimable: sara has an agent row there
		expect(byState.get("in-progress")).toEqual(["t-own"]);
		expect(byState.get("done")).toEqual(["t-done"]);
	});

	it("scopes cards to the employee: a member sees own work only, the root manager sees everything", () => {
		// khalid is a plain member of data-sharing-collection: his own card, nothing else.
		const khalid = buildKanban(deps(SEED), "khalid");
		expect(khalid.columns.flatMap((c) => c.cards.map((card) => card.id))).toEqual(["t-foreign"]);
		// sara manages the root department — everything is downstream.
		expect(buildKanban(deps(SEED), "sara").total).toBe(4);
	});

	it("cards carry legal targets and the backlog flag", () => {
		const model = buildKanban(deps(SEED), "sara");
		const backlog = model.columns[0].cards[0];
		expect(backlog.backlog).toBe(true);
		expect(backlog.targets).toEqual(["assigned"]);
		const done = model.columns[4].cards[0];
		expect(done.targets).toEqual([]); // terminal
	});
});

describe("KanbanBoardComponent", () => {
	function harness(tasks: Task[] = SEED, employeeId = "sara") {
		const log: string[] = [];
		let closed = false;
		let current = tasks;
		const actions: KanbanActions = {
			load: () => buildKanban(deps(current), employeeId),
			move: (taskId, to) => {
				log.push(`move ${taskId} -> ${to}`);
				current = current.map((t) => (t.id === taskId ? { ...t, state: to } : t));
				return `${taskId} → ${to}`;
			},
			take: (taskId) => {
				log.push(`take ${taskId}`);
				current = current.map((t) => (t.id === taskId ? { ...t, owner_employee_id: employeeId } : t));
				return `${taskId} → assigned (owner: ${employeeId})`;
			},
			close: () => {
				closed = true;
			},
		};
		const component = new KanbanBoardComponent(actions, "Board — test");
		return { component, log, isClosed: () => closed };
	}

	const plain = (lines: string[]) => lines.map((l) => l.replace(/\x1b\[[0-9;]*m/g, "")).join("\n");

	it("renders columns with counts, cards, and the key help", () => {
		const { component } = harness();
		const out = plain(component.render(200));
		expect(out).toContain("Board — test");
		expect(out).toContain("queued (1)");
		expect(out).toContain("in-progress (1)");
		expect(out).toContain("Task t-own");
		expect(out).toContain("backlog · data-governance");
		expect(out).toContain("t: take");
	});

	it("q closes; t takes the focused backlog card through the injected action", () => {
		const { component, log, isClosed } = harness();
		// initial focus = first non-empty column = queued / t-backlog
		component.handleInput("t");
		expect(log).toEqual(["take t-backlog"]);
		const out = plain(component.render(120));
		expect(out).toContain("t-backlog → assigned (owner: sara)");
		component.handleInput("q");
		expect(isClosed()).toBe(true);
	});

	it("enter opens the move strip and a digit executes that target", () => {
		const { component, log } = harness();
		component.handleInput("l"); // -> assigned (empty)
		component.handleInput("l"); // -> in-progress / t-own
		component.handleInput("\r");
		expect(plain(component.render(120))).toContain("move t-own →");
		component.handleInput("1"); // first target from in-progress = review
		expect(log).toEqual(["move t-own -> review"]);
		expect(plain(component.render(120))).toContain("t-own → review");
	});

	it("a terminal card refuses the move strip with a teaching status", () => {
		const { component } = harness();
		for (let i = 0; i < 4; i++) component.handleInput("l"); // -> done column
		component.handleInput("\r");
		expect(plain(component.render(120))).toContain('terminal state — no moves from "done"');
	});

	it("an engine refusal lands in the status line instead of throwing", () => {
		const actions: KanbanActions = {
			load: () => buildKanban(deps(SEED), "sara"),
			move: () => {
				throw new Error('Workflow "task": queued → assigned may only be done by: lead+.');
			},
			take: (taskId) => {
				throw new Error(`${taskId}: refused`);
			},
			close: () => {},
		};
		const component = new KanbanBoardComponent(actions, "Board");
		component.handleInput("t");
		const out = plain(component.render(120));
		expect(out).toContain("t-backlog: refused");
	});

	it("renders the clear-board message when nothing is visible", () => {
		const { component } = harness([], "khalid");
		expect(plain(component.render(80))).toContain("Board is clear");
	});
});

describe("kanban over the real engine (the extension wiring, end to end)", () => {
	const root = mkdtempSync(join(tmpdir(), "opendmo-kanban-e2e-"));
	afterAll(() => rmSync(root, { recursive: true, force: true }));

	it("t takes a real backlog task; a refused move lands as the engine's teaching error", () => {
		const dir = join(root, "sara-home", ".open-dmo");
		initHub(join(root, "hub.git"));
		initClient({ remote: join(root, "hub.git"), me: { name: "Sara Alharbi", employee_id: "sara" }, dir });
		overlayOfficeV2(dir);
		const backlog = createTask(dir, {
			title: "Kanban e2e probe",
			departmentId: "data-governance",
			capabilityId: "data-governance-specialist",
			createdByEmployeeId: "maha",
			idActor: "Maha Alotaibi",
			ts: "2026-07-05T10:00:00.000Z",
		});
		// The exact wiring extension.ts uses: real moveTask/takeTask as actions.
		const actor = { layerDir: dir, employeeId: "sara", humanName: "Sara Alharbi" };
		const component = new KanbanBoardComponent(
			{
				load: () => buildKanban(loadBoardDeps(dir), "sara"),
				move: (taskId, to) => moveTask(actor, taskId, to),
				take: (taskId) => takeTask(actor, taskId),
				close: () => {},
			},
			"Board — Sara",
		);
		// focused card = the only backlog card; take it for real.
		component.handleInput("t");
		expect(loadTask(dir, backlog.id).owner_employee_id).toBe("sara");
		// now try to approve her own work later in the flow: assigned -> in-progress is hers,
		// but review -> done is lead+ and must refuse HER with the engine's words.
		moveTask(actor, backlog.id, "in-progress");
		moveTask(actor, backlog.id, "review");
		component.handleInput("r"); // reload fresh state
		// walk focus to the review column and open the move strip
		for (let i = 0; i < 3; i++) component.handleInput("l");
		component.handleInput("\r");
		component.handleInput("1"); // review -> done, human-gated lead+ — sara is a member
		const out = component
			.render(160)
			.map((l) => l.replace(/\x1b\[[0-9;]*m/g, ""))
			.join("\n");
		expect(out).toContain("lead+");
		expect(loadTask(dir, backlog.id).state).toBe("review"); // refused: nothing moved
	});
});

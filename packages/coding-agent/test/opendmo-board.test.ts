import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

// The CLI resolves its layer through getOpendmoDir() — point it at this
// test's tmp layer (empty until the CLI-surfaces suite scaffolds one).
let cliLayerDir = "";
vi.mock("../src/opendmo/config.ts", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../src/opendmo/config.ts")>();
	return { ...actual, getOpendmoDir: () => cliLayerDir || actual.getOpendmoDir() };
});

import { loadAdmin } from "../src/opendmo/admin.ts";
import {
	type BoardDeps,
	boardSummary,
	KERNEL_DEFAULT_VIEWS,
	loadBoardDeps,
	pendingFor,
	renderBoardView,
	renderPending,
	renderTaskList,
	selectView,
	visibilityFor,
} from "../src/opendmo/board.ts";
import { loadOffice } from "../src/opendmo/office.ts";
import type { Task } from "../src/opendmo/tasks.ts";
import type { WorkflowDef } from "../src/opendmo/workflows.ts";
import { officeV2Dir, overlayOfficeV2, scaffoldOfficeV2 } from "./opendmo-fixtures.ts";

// P4: the Board computes visibility from the department graph (decisions.md).
// The core is pure over BoardDeps, so this file hand-builds task literals
// against the fixture office — no layer on disk except the loadBoardDeps and
// (M3) surface tests.
//
// Fixture standings: sara manages strategy (the root), salem is a lead
// there — both scope the whole office downstream. nora manages bi, abdullah
// manages data-management, maha governance, omar sharing. faisal and khalid
// are members.

const office = loadOffice(officeV2Dir());
const admin = loadAdmin(officeV2Dir());
const TODAY = "2026-07-06";

/** Mirror of the shipped packs/base/workflows/task.yaml. */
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

/** A workflow that declares a `blocked` state (overlay by state-name match). */
const BLOCKABLE_DEF: WorkflowDef = {
	name: "blockable",
	states: ["queued", "in-progress", "blocked", "done"],
	initial: "queued",
	transitions: [
		{ from: "queued", to: "in-progress", action: "start", by: "assignee" },
		{ from: "in-progress", to: "blocked", action: "block", by: "department" },
		{ from: "blocked", to: "in-progress", action: "unblock", by: "department" },
		{ from: "in-progress", to: "done", action: "finish", by: "assignee" },
	],
};

/** Same edge twice: the owner's own non-human move NEXT TO the human gate. */
const SELF_APPROVE_DEF: WorkflowDef = {
	name: "self-approve",
	states: ["queued", "review", "done"],
	initial: "queued",
	transitions: [
		{ from: "queued", to: "review", action: "submit", by: "assignee" },
		{ from: "review", to: "done", action: "self-close", by: "assignee" },
		{ from: "review", to: "done", action: "approve", by: "lead+", human: true },
	],
	review_states: ["review"],
};

const WORKFLOWS = new Map([
	[TASK_DEF.name, TASK_DEF],
	[BLOCKABLE_DEF.name, BLOCKABLE_DEF],
	[SELF_APPROVE_DEF.name, SELF_APPROVE_DEF],
]);

interface TaskSpec {
	owner?: string;
	/** true → no owner: the task sits on its department's backlog. */
	backlog?: boolean;
	branch: string;
	capability: string;
	state: string;
	workflow?: string;
	refs?: string[];
	due?: string;
}

function makeTask(id: string, spec: TaskSpec): Task {
	return {
		id,
		title: `Task ${id}`,
		workflow: spec.workflow ?? "task",
		state: spec.state,
		...(spec.owner !== undefined ? { owner_employee_id: spec.owner } : {}),
		department_id: spec.branch,
		capability_id: spec.capability,
		created_by_employee_id: "salem",
		created_ts: "2026-07-05T10:00:00.000Z",
		...(spec.refs !== undefined ? { refs: spec.refs } : {}),
		...(spec.due !== undefined ? { due: spec.due } : {}),
	};
}

function deps(tasks: Task[], overrides: Partial<BoardDeps> = {}): BoardDeps {
	return { office, workflows: WORKFLOWS, admin, tasks, today: TODAY, ...overrides };
}

// The seeded office day the matrix below reads:
const SEED: Task[] = [
	// maha's classification work — data-governance.
	makeTask("t-gov-maha", {
		owner: "maha",
		branch: "data-governance",
		capability: "data-classification-specialist",
		state: "in-progress",
	}),
	// faisal's dashboard work — bi, awaiting his start (by: assignee).
	makeTask("t-bi-faisal", {
		owner: "faisal",
		branch: "bi-data-analytics",
		capability: "bi-developer",
		state: "assigned",
	}),
	// faisal's pipeline work — data-management.
	makeTask("t-dm-faisal", {
		owner: "faisal",
		branch: "data-management",
		capability: "data-engineer",
		state: "in-progress",
	}),
	// governance backlog (no owner).
	makeTask("t-gov-backlog", {
		backlog: true,
		branch: "data-governance",
		capability: "data-governance-specialist",
		state: "queued",
	}),
	// khalid's sharing work — data-sharing-collection.
	makeTask("t-share-khalid", {
		owner: "khalid",
		branch: "data-sharing-collection",
		capability: "data-sharing-specialist",
		state: "assigned",
	}),
	// abdullah's own BI work — cross-department member hat.
	makeTask("t-bi-abdullah", {
		owner: "abdullah",
		branch: "bi-data-analytics",
		capability: "bi-lead",
		state: "in-progress",
	}),
	// omar's strategy work — the root department (upstream headline material).
	makeTask("t-strat-omar", {
		owner: "omar",
		branch: "strategy",
		capability: "data-strategy-specialist",
		state: "in-progress",
	}),
];

const ids = (annotated: Array<{ task: Task }>) => annotated.map((a) => a.task.id).sort();

describe("boardSummary: the welcome digest", () => {
	// khalid is a lone member of data-sharing-collection, capacity 3.
	const spec = { branch: "data-sharing-collection", capability: "data-sharing-specialist" };
	it("counts my plate (active, overdue, pending) and the backlog I can claim", () => {
		const tasks: Task[] = [
			makeTask("k1", { ...spec, owner: "khalid", state: "assigned" }), // active, awaits my start
			makeTask("k2", { ...spec, owner: "khalid", state: "in-progress", due: "2020-01-01" }), // active + overdue
			makeTask("k3", { ...spec, owner: "khalid", state: "done" }), // terminal, not active
			makeTask("b1", { ...spec, backlog: true, state: "queued" }), // claimable
			{
				...makeTask("b2", { ...spec, backlog: true, state: "queued" }),
				priority: "urgent",
			},
			makeTask("b3", {
				backlog: true,
				branch: "data-governance",
				capability: "data-governance-specialist",
				state: "queued",
			}), // unpicked, but not a department khalid can claim from
		];
		const s = boardSummary(deps(tasks), "khalid");
		expect(s.activeOwn).toBe(2); // k1 + k2; k3 done excluded
		expect(s.capacity).toBe(3); // khalid's single agent row
		expect(s.overdue).toBe(1); // k2
		expect(s.blocked).toBe(0);
		expect(s.pending).toBe(2); // k1 (start) + k2 (submit) both in his court
		expect(s.backlog).toBe(2); // b1 + b2, not b3
		expect(s.backlogUrgent).toBe(1); // b2
	});

	it("is all-zero when nothing is mine and no backlog is claimable", () => {
		const s = boardSummary(
			deps([
				makeTask("b3", {
					backlog: true,
					branch: "data-governance",
					capability: "data-governance-specialist",
					state: "queued",
				}),
			]),
			"khalid",
		);
		expect(s).toMatchObject({ pending: 0, activeOwn: 0, overdue: 0, blocked: 0, backlog: 0, backlogUrgent: 0 });
	});
});

describe("visibilityFor: the fixture-office matrix", () => {
	it("salem (lead in the root department) sees every department downstream, nothing upstream", () => {
		const v = visibilityFor(deps(SEED), "salem");
		expect(ids(v.own)).toEqual([]);
		// descendants(strategy) = all four unit departments.
		expect(ids(v.downstream)).toEqual([
			"t-bi-abdullah",
			"t-bi-faisal",
			"t-dm-faisal",
			"t-gov-backlog",
			"t-gov-maha",
			"t-share-khalid",
			"t-strat-omar",
		]);
		expect(v.upstream).toEqual([]);
	});

	it("nora (bi manager) sees bi downstream and the strategy headline upstream", () => {
		const v = visibilityFor(deps(SEED), "nora");
		expect(ids(v.downstream)).toEqual(["t-bi-abdullah", "t-bi-faisal"]);
		// a member hat in data-management grants no downstream there.
		expect(ids(v.downstream)).not.toContain("t-dm-faisal");
		expect(v.upstream).toEqual([{ departmentId: "strategy", counts: { "in-progress": 1 } }]);
	});

	it("faisal (member twice) gets own only — no downstream, no approvals", () => {
		const v = visibilityFor(deps(SEED), "faisal");
		expect(ids(v.own)).toEqual(["t-bi-faisal", "t-dm-faisal"]);
		expect(v.downstream).toEqual([]);
		expect(v.approvals).toEqual([]);
		// The ball is in his court on the assigned task (by: assignee start).
		expect(ids(v.assignedToMe)).toEqual(["t-bi-faisal", "t-dm-faisal"]);
	});

	it("abdullah (multi-hat) gets his managed department downstream but never the ones he is member in", () => {
		const v = visibilityFor(deps(SEED), "abdullah");
		expect(ids(v.own)).toEqual(["t-bi-abdullah"]);
		// manager at home (data-management)…
		expect(ids(v.downstream)).toEqual(["t-dm-faisal"]);
		// …but member in bi and sharing: those tasks are invisible downstream.
		expect(ids(v.downstream)).not.toContain("t-bi-faisal");
		expect(ids(v.downstream)).not.toContain("t-share-khalid");
		expect(v.upstream).toEqual([{ departmentId: "strategy", counts: { "in-progress": 1 } }]);
	});

	it("sara (manager of the root) sees the whole office downstream", () => {
		const v = visibilityFor(deps(SEED), "sara");
		expect(ids(v.downstream)).toEqual(ids(SEED.map((task) => ({ task }))));
		expect(v.upstream).toEqual([]);
	});

	it("a department backlog task is downstream for leads, never own for members", () => {
		const salem = visibilityFor(deps(SEED), "salem");
		expect(ids(salem.downstream)).toContain("t-gov-backlog");
		const sara = visibilityFor(deps(SEED), "sara");
		expect(ids(sara.own)).not.toContain("t-gov-backlog");
	});

	it("a claimable backlog task fills the backlog bucket for owning-department members only", () => {
		const sara = visibilityFor(deps(SEED), "sara"); // governance member
		expect(ids(sara.backlog)).toContain("t-gov-backlog");
		const faisal = visibilityFor(deps(SEED), "faisal"); // bi + data-management, no governance row
		expect(ids(faisal.backlog)).not.toContain("t-gov-backlog");
		// Claimable ≠ pending: the whole department could take it, so it does
		// not appear in the personally-actionable queue.
		expect(pendingFor(deps(SEED), "sara").map((a) => a.task.id)).not.toContain("t-gov-backlog");
	});
});

describe("visibilityFor: approvals", () => {
	const review = makeTask("t-review", {
		owner: "sara",
		branch: "data-governance",
		capability: "data-governance-specialist",
		state: "review",
	});
	const queued = makeTask("t-queued", {
		owner: "sara",
		branch: "data-governance",
		capability: "data-governance-specialist",
		state: "queued",
	});

	it("a review-state task appears for lead+ holders in the owning department only", () => {
		expect(ids(visibilityFor(deps([review]), "maha").approvals)).toEqual(["t-review"]); // governance manager
		expect(visibilityFor(deps([review]), "salem").approvals).toEqual([]); // lead at home strategy, no standing here
		expect(visibilityFor(deps([review]), "sara").approvals).toEqual([]); // member here (own task!)
		expect(visibilityFor(deps([review]), "khalid").approvals).toEqual([]); // no standing there
	});

	it("a state without a human-gated move approves for nobody", () => {
		for (const employee of ["maha", "salem", "sara"]) {
			expect(visibilityFor(deps([queued]), employee).approvals).toEqual([]);
		}
	});

	it("a same-edge non-human transition never smuggles the task into approvals", () => {
		// sara may move review→done herself via her own `by: assignee` edge —
		// that is her move, not an approval waiting on her authority.
		const dual = makeTask("t-dual", {
			owner: "sara",
			branch: "data-governance",
			capability: "data-governance-specialist",
			state: "review",
			workflow: "self-approve",
		});
		expect(visibilityFor(deps([dual]), "sara").approvals).toEqual([]);
		expect(ids(visibilityFor(deps([dual]), "maha").approvals)).toEqual(["t-dual"]); // the human edge is lead+
	});
});

describe("overlays", () => {
	it("derives blocked (state-name match), overdue (due past, non-terminal), needs-approval (human gate)", () => {
		const tasks = [
			makeTask("t-blocked", {
				owner: "faisal",
				branch: "bi-data-analytics",
				capability: "bi-developer",
				state: "blocked",
				workflow: "blockable",
			}),
			makeTask("t-overdue", {
				owner: "faisal",
				branch: "bi-data-analytics",
				capability: "bi-developer",
				state: "in-progress",
				due: "2026-01-01",
			}),
			makeTask("t-done-past-due", {
				owner: "faisal",
				branch: "bi-data-analytics",
				capability: "bi-developer",
				state: "done",
				due: "2026-01-01",
			}),
			makeTask("t-needs-approval", {
				owner: "faisal",
				branch: "bi-data-analytics",
				capability: "bi-developer",
				state: "review",
			}),
		];
		const v = visibilityFor(deps(tasks), "faisal");
		const overlays = new Map(v.own.map((a) => [a.task.id, a.overlays]));
		expect(overlays.get("t-blocked")).toEqual(["blocked"]);
		expect(overlays.get("t-overdue")).toEqual(["overdue"]);
		expect(overlays.get("t-done-past-due")).toEqual([]);
		expect(overlays.get("t-needs-approval")).toEqual(["needs-approval"]);
		expect(ids(v.blocked)).toEqual(["t-blocked"]);
	});

	it("blocked bucket covers downstream tasks too, and the vocabulary is office-editable", () => {
		const blocked = makeTask("t-blocked", {
			owner: "faisal",
			branch: "bi-data-analytics",
			capability: "bi-developer",
			state: "blocked",
			workflow: "blockable",
		});
		const v = visibilityFor(deps([blocked]), "nora");
		expect(ids(v.blocked)).toEqual(["t-blocked"]);
		// An office that removes "blocked" from statuses.yaml gets no blocked overlay.
		const noWord = deps([blocked], {
			admin: { ...admin, statuses: { task_overlays: ["escalated"], agent_statuses: [] } },
		});
		expect(visibilityFor(noWord, "nora").blocked).toEqual([]);
	});

	it("missing statuses.yaml falls back to the kernel vocabulary", () => {
		const blocked = makeTask("t-blocked", {
			owner: "faisal",
			branch: "bi-data-analytics",
			capability: "bi-developer",
			state: "blocked",
			workflow: "blockable",
		});
		const v = visibilityFor(deps([blocked], { admin: {} }), "faisal");
		expect(ids(v.blocked)).toEqual(["t-blocked"]);
	});
});

describe("broken tasks are a classification, not an exception", () => {
	// omar has no bi-developer agent in data-governance — ownership unresolvable.
	const orphan = makeTask("t-orphan", {
		owner: "omar",
		branch: "data-governance",
		capability: "bi-developer",
		state: "queued",
	});
	const ghost = makeTask("t-ghost", {
		owner: "maha",
		branch: "data-governance",
		capability: "data-classification-specialist",
		state: "queued",
		workflow: "no-such-workflow",
	});

	it("routes them to owners and department leads, and keeps them out of card buckets", () => {
		const omar = visibilityFor(deps([orphan]), "omar");
		expect(ids(omar.broken)).toEqual(["t-orphan"]);
		expect(omar.own).toEqual([]);

		const maha = visibilityFor(deps([orphan, ghost]), "maha"); // the governance manager
		expect(ids(maha.broken)).toEqual(["t-ghost", "t-orphan"]);
		expect(maha.downstream).toEqual([]);

		const nora = visibilityFor(deps([orphan]), "nora"); // no lead+ in that department
		expect(nora.broken).toEqual([]);
	});

	it("an unknown-workflow task with resolvable ownership follows the department graph", () => {
		// ghost's ownership resolves (maha's governance agent), so it is
		// downstream-broken for everyone whose scope covers governance —
		// including sara and salem at the root.
		expect(ids(visibilityFor(deps([ghost]), "sara").broken)).toEqual(["t-ghost"]);
		expect(ids(visibilityFor(deps([ghost]), "salem").broken)).toEqual(["t-ghost"]);
		expect(visibilityFor(deps([ghost]), "nora").broken).toEqual([]);
		// orphan's ownership does NOT resolve — sara holds only member standing
		// in governance (her specialist row), so the department fallback
		// excludes her (mirrors P3: she could not re-own it either).
		expect(visibilityFor(deps([orphan]), "sara").broken).toEqual([]);
	});

	it("a task in a nonexistent department surfaces as broken to its owner, never vanishes", () => {
		const typo = makeTask("t-typo", {
			owner: "maha",
			branch: "typo-department",
			capability: "data-governance-specialist",
			state: "queued",
		});
		const maha = visibilityFor(deps([typo]), "maha");
		expect(ids(maha.broken)).toEqual(["t-typo"]);
		expect(maha.broken[0].broken).toContain('department_id "typo-department" does not exist');
		expect(maha.downstream).toEqual([]);
	});

	it("names the reason teachably", () => {
		const v = visibilityFor(deps([orphan, ghost]), "maha");
		const reasons = v.broken.map((a) => a.broken);
		expect(reasons.join("\n")).toContain("has no bi-developer agent in data-governance");
		expect(reasons.join("\n")).toContain('unknown workflow "no-such-workflow"');
	});
});

describe("pendingFor", () => {
	it("composes assigned_to_me + approvals + handoffs_to_me, deduped", () => {
		const tasks = [
			makeTask("t-mine", {
				owner: "maha",
				branch: "data-governance",
				capability: "data-classification-specialist",
				state: "assigned",
			}),
			makeTask("t-handoff", {
				owner: "maha",
				branch: "data-governance",
				capability: "data-classification-specialist",
				state: "queued",
				refs: ["handoff-from:t-src"],
			}),
			makeTask("t-approve", {
				owner: "sara",
				branch: "data-governance",
				capability: "data-governance-specialist",
				state: "review",
			}),
		];
		expect(pendingFor(deps(tasks), "maha").map((a) => a.task.id)).toEqual(["t-approve", "t-handoff", "t-mine"]);
		// sara owns t-approve but cannot approve it and has no assignee move from review.
		expect(pendingFor(deps(tasks), "sara").map((a) => a.task.id)).toEqual([]);
	});
});

describe("selectView", () => {
	it("manager_default for lead+ anywhere, employee_default otherwise", () => {
		for (const employee of ["sara", "salem", "nora", "abdullah", "maha", "omar"]) {
			expect(selectView(deps([]), employee).name).toBe("manager_default");
		}
		for (const employee of ["faisal", "khalid"]) {
			expect(selectView(deps([]), employee).name).toBe("employee_default");
		}
	});

	it("falls back to the kernel default views when admin/board-views.yaml is missing", () => {
		const selected = selectView(deps([], { admin: {} }), "faisal");
		expect(selected.view).toEqual(KERNEL_DEFAULT_VIEWS.employee_default);
		expect(selected.view.show).toContain("handoffs_to_me");
	});
});

describe("renderBoardView", () => {
	// nora's manager board with all four color groups on it: own (neutral),
	// upstream teal, downstream blue, blocked red, plus an amber overdue card.
	const RENDER_SEED = [
		...SEED,
		makeTask("t-own-nora", {
			owner: "nora",
			branch: "bi-data-analytics",
			capability: "bi-manager",
			state: "in-progress",
		}),
		makeTask("t-own-salem", { owner: "salem", branch: "strategy", capability: "dmo-manager", state: "in-progress" }),
		makeTask("t-blocked", {
			owner: "faisal",
			branch: "bi-data-analytics",
			capability: "bi-developer",
			state: "blocked",
			workflow: "blockable",
		}),
		makeTask("t-overdue", {
			owner: "faisal",
			branch: "bi-data-analytics",
			capability: "bi-developer",
			state: "in-progress",
			due: "2026-01-01",
		}),
	];

	it("manager view carries the four color groups at a glance (exit criterion)", () => {
		const out = renderBoardView(deps(RENDER_SEED), "nora", { color: true });
		expect(out).toContain("── own (1) ──"); // neutral: no escape on the header
		expect(out).not.toContain("\x1b[36m── own");
		expect(out).toContain("\x1b[36m── upstream (headline) ──\x1b[0m"); // teal
		expect(out).toContain("\x1b[34m── downstream (4) ──\x1b[0m"); // blue
		expect(out).toContain("\x1b[34m[faisal] Task t-bi-faisal (t-bi-faisal, bi-developer)\x1b[0m");
		expect(out).toContain("\x1b[31m── blocked (1) ──\x1b[0m"); // red
		expect(out).toContain("\x1b[31m[faisal] Task t-blocked (t-blocked, bi-developer) · blocked\x1b[0m");
		// overdue card: amber overlay beats the blue downstream bucket color.
		expect(out).toContain("\x1b[33m[faisal] Task t-overdue (t-overdue, bi-developer) · overdue\x1b[0m");
		expect(out).toMatchSnapshot();
	});

	it("the same render with color off contains zero escape sequences", () => {
		const out = renderBoardView(deps(RENDER_SEED), "nora", { color: false });
		expect(out).not.toContain("\x1b");
		expect(out).toMatchSnapshot();
	});

	it("renders workload lines live from owner-triple matching", () => {
		const out = renderBoardView(deps(RENDER_SEED), "nora", { color: false });
		expect(out).toContain("── workload ──");
		expect(out).toContain("  faisal.bi-data-analytics.bi-developer 3/2"); // t-bi-faisal + t-blocked + t-overdue
		expect(out).toContain("  nora.bi-data-analytics.bi-manager 1/5");
		expect(out).toContain("  abdullah.bi-data-analytics.bi-lead 1/2");
	});

	it("a filter renders that single bucket only", () => {
		const mine = renderBoardView(deps(RENDER_SEED), "faisal", { color: false, filter: "mine" });
		expect(mine).toContain("── own (4) ──");
		expect(mine).not.toContain("── workload ──");
		expect(mine).not.toContain("upstream");
		const approvals = renderBoardView(deps(RENDER_SEED), "faisal", { color: false, filter: "approvals" });
		expect(approvals).toContain("── approvals (0) ──");
	});

	it("rejects an unknown filter with a teaching error", () => {
		expect(() =>
			renderBoardView(deps(RENDER_SEED), "salem", { color: false, filter: "everything" as never }),
		).toThrow(/Unknown board filter "everything" — filters: mine, upstream, downstream, blocked, approvals/);
	});

	it("an unknown color name renders uncolored instead of crashing", () => {
		const weird = deps(RENDER_SEED, {
			admin: {
				...admin,
				views: {
					manager_default: { show: ["own", "downstream"], colors: { own: "chartreuse", downstream: "hotpink" } },
					employee_default: { show: ["own"], colors: {} },
				},
			},
		});
		const out = renderBoardView(weird, "salem", { color: true });
		expect(out).not.toContain("\x1b");
		expect(out).toContain("── downstream (10) ──");
	});

	it("broken tasks render under needs re-own on the unfiltered board", () => {
		const orphan = makeTask("t-orphan", {
			owner: "omar",
			branch: "data-governance",
			capability: "bi-developer",
			state: "queued",
		});
		const out = renderBoardView(deps([...RENDER_SEED, orphan]), "maha", { color: false });
		expect(out).toContain("── needs re-own (1) ──");
		expect(out).toContain("omar owns this task, but has no bi-developer agent in data-governance");
	});

	it("keeps the friendly empty-board line", () => {
		expect(renderBoardView(deps([]), "salem", { color: false })).toContain("No tasks.");
	});

	it("groups multi-workflow buckets with a workflow subheader", () => {
		const tasks = [
			makeTask("t-a", {
				owner: "faisal",
				branch: "bi-data-analytics",
				capability: "bi-developer",
				state: "assigned",
			}),
			makeTask("t-b", {
				owner: "faisal",
				branch: "bi-data-analytics",
				capability: "bi-developer",
				state: "in-progress",
				workflow: "blockable",
			}),
		];
		const out = renderBoardView(deps(tasks), "faisal", { color: false, filter: "mine" });
		expect(out).toContain("· blockable");
		expect(out).toContain("· task");
		expect(out).toContain("  [faisal] Task t-a (t-a, bi-developer)");
	});
});

describe("renderPending / renderTaskList", () => {
	const tasks = [
		makeTask("t-mine", {
			owner: "maha",
			branch: "data-governance",
			capability: "data-classification-specialist",
			state: "assigned",
		}),
		makeTask("t-approve", {
			owner: "sara",
			branch: "data-governance",
			capability: "data-governance-specialist",
			state: "review",
			due: "2026-08-01",
		}),
	];

	it("renderPending lists the actionable cards with their state", () => {
		const out = renderPending(deps(tasks), "maha", { color: false });
		expect(out).toContain("── pending (2) ──");
		expect(out).toContain("  assigned: [maha] Task t-mine (t-mine, data-classification-specialist)");
		expect(out).toContain("  review: [sara] Task t-approve (t-approve, data-governance-specialist)");
		expect(renderPending(deps(tasks), "khalid", { color: false })).toContain("Nothing pending for khalid");
	});

	it("renderTaskList prints one flat line per task with due when set", () => {
		const out = renderTaskList(deps(tasks));
		expect(out).toContain("t-mine  assigned  [maha] Task t-mine (t-mine, data-classification-specialist)");
		expect(out).toContain(
			"t-approve  review due 2026-08-01  [sara] Task t-approve (t-approve, data-governance-specialist)",
		);
		expect(renderTaskList(deps([]))).toContain("No tasks.");
	});
});

describe("CLI surfaces (board, queue alias, pending, task list)", () => {
	const root = mkdtempSync(join(tmpdir(), "opendmo-board-cli-"));
	const layer = join(root, "salem-home", ".open-dmo");
	let logs: string[] = [];
	let logSpy: ReturnType<typeof vi.spyOn>;

	afterAll(() => {
		cliLayerDir = "";
		rmSync(root, { recursive: true, force: true });
	});
	afterEach(() => {
		logSpy?.mockRestore();
		process.exitCode = 0;
	});

	async function runCli(args: string[]): Promise<string> {
		logs = [];
		logSpy = vi.spyOn(console, "log").mockImplementation((message?: unknown) => {
			logs.push(String(message));
		});
		const errSpy = vi.spyOn(console, "error").mockImplementation((message?: unknown) => {
			logs.push(String(message));
		});
		try {
			const { handleOpendmoCommand } = await import("../src/opendmo/cli.ts");
			expect(await handleOpendmoCommand(args)).toBe(true);
		} finally {
			errSpy.mockRestore();
		}
		return logs.join("\n");
	}

	async function scaffoldLayer(): Promise<void> {
		if (cliLayerDir !== "") return;
		const { initHub, initClient } = await import("../src/opendmo/cli.ts");
		const { createTask } = await import("../src/opendmo/tasks.ts");
		const hubPath = join(root, "hub.git");
		initHub(hubPath);
		initClient({ remote: hubPath, me: { name: "Salem Alqahtani", employee_id: "salem" }, dir: layer });
		overlayOfficeV2(layer);
		createTask(layer, {
			title: "Classification sweep",
			ownerEmployeeId: "maha",
			departmentId: "data-governance",
			capabilityId: "data-classification-specialist",
			createdByEmployeeId: "salem",
			idActor: "Salem Alqahtani",
			ts: "2026-07-05T10:00:00.000Z",
			due: "2026-01-01",
		});
		cliLayerDir = layer;
	}

	it("opendmo board show renders the manager view from the real layer", async () => {
		await scaffoldLayer();
		const out = await runCli(["board", "show"]);
		expect(out).toContain("── downstream (1) ──");
		expect(out).toContain("[maha] Classification sweep");
		expect(out).toContain("── workload ──");
		expect(out).not.toContain("\x1b"); // no TTY in tests → color off
	});

	it("opendmo board show --filter renders one bucket and teaches on an unknown filter", async () => {
		await scaffoldLayer();
		expect(await runCli(["board", "show", "--filter", "blocked"])).toContain("── blocked (0) ──");
		expect(process.exitCode ?? 0).toBe(0);
		const err = await runCli(["board", "show", "--filter", "everything"]);
		expect(err).toContain('Unknown board filter "everything"');
		expect(process.exitCode).toBe(1);
	});

	it("a retired command is intercepted, never falls through to a chat session", async () => {
		await scaffoldLayer();
		const out = await runCli(["queue"]);
		expect(out).toContain("unknown command: queue · office commands are namespaced; run: opendmo --help");
		expect(process.exitCode).toBe(1);
		process.exitCode = 0;
	});

	it("opendmo board pending renders the pending slice with a clean exit", async () => {
		await scaffoldLayer();
		const out = await runCli(["board", "pending"]);
		expect(out).toContain("Nothing pending for salem");
		expect(out).not.toContain("rebuilt on the v2 office model");
		expect(process.exitCode ?? 0).toBe(0);
	});

	it("opendmo task list prints one flat line per task", async () => {
		await scaffoldLayer();
		const out = await runCli(["task", "list"]);
		expect(out).toMatch(/20260705-salem-alqahtani-1 {2}queued due 2026-01-01 {2}\[maha\] Classification sweep/);
	});
});

describe("loadBoardDeps", () => {
	const tmp = mkdtempSync(join(tmpdir(), "opendmo-board-"));
	afterAll(() => rmSync(tmp, { recursive: true, force: true }));

	it("composes office, workflows, admin, and tasks from a layer dir", () => {
		scaffoldOfficeV2(tmp);
		mkdirSync(join(tmp, "knowledge-base", "workflows"), { recursive: true });
		writeFileSync(
			join(tmp, "knowledge-base", "workflows", "task.yaml"),
			[
				"name: task",
				"states: [queued, done]",
				"initial: queued",
				"transitions:",
				"  - { from: queued, to: done, action: finish, by: assignee }",
			].join("\n"),
		);
		const loaded = loadBoardDeps(tmp);
		expect(loaded.office.employees.has("abdullah")).toBe(true);
		expect(loaded.workflows.has("task")).toBe(true);
		expect(loaded.admin.views).toHaveProperty("manager_default");
		expect(loaded.tasks).toEqual([]);
		expect(loaded.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
	});
});

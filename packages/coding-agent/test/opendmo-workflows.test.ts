import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadOffice } from "../src/opendmo/office.ts";
import {
	canTransition,
	loadWorkflows,
	requiredApprover,
	requireWorkflow,
	type TransitionContext,
	type WorkflowDef,
} from "../src/opendmo/workflows.ts";
import { officeV2Dir } from "./opendmo-fixtures.ts";

const basePackDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "packs", "base");

let dir: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "opendmo-workflows-"));
	mkdirSync(join(dir, "knowledge-base", "workflows"), { recursive: true });
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

describe("loadWorkflows over the shipped base pack", () => {
	it("loads exactly task — dispatch is gone, domain skeletons are skipped", () => {
		const workflows = loadWorkflows(basePackDir);
		expect([...workflows.keys()]).toEqual(["task"]);
		expect(workflows.get("task")?.initial).toBe("queued");
	});

	it("requiredApprover: the human gate sits on review → done", () => {
		const task = loadWorkflows(basePackDir).get("task");
		if (!task) throw new Error("base task workflow missing");
		expect(requiredApprover(task, "review", "done")).toBe(true);
		expect(requiredApprover(task, "assigned", "in-progress")).toBe(false);
	});
});

describe("loadWorkflows validation", () => {
	it("schema failure names the file", () => {
		writeFileSync(
			join(dir, "knowledge-base", "workflows", "bad.yaml"),
			"name: bad\nstates: []\ninitial: x\ntransitions: []\n",
		);
		expect(() => loadWorkflows(dir)).toThrow(/bad\.yaml: invalid workflow/);
	});

	it("initial state must be a listed state", () => {
		writeFileSync(
			join(dir, "knowledge-base", "workflows", "w.yaml"),
			"name: w\nstates: [a]\ninitial: b\ntransitions: []\n",
		);
		expect(() => loadWorkflows(dir)).toThrow(/initial state "b" is not in states/);
	});

	it("transitions must reference known states", () => {
		writeFileSync(
			join(dir, "knowledge-base", "workflows", "w.yaml"),
			"name: w\nstates: [a, b]\ninitial: a\ntransitions:\n  - {from: a, to: ghost, action: go, by: assignee}\n",
		);
		expect(() => loadWorkflows(dir)).toThrow(/unknown state "ghost"/);
	});

	it("by: must be the vocabulary — any, management, senior+, and capability names are gone", () => {
		for (const term of ["any", "management", "senior+", "data-governance-specialist"]) {
			writeFileSync(
				join(dir, "knowledge-base", "workflows", "w.yaml"),
				`name: w\nstates: [a, b]\ninitial: a\ntransitions:\n  - {from: a, to: b, action: go, by: ${term}}\n`,
			);
			expect(() => loadWorkflows(dir), term).toThrow(`unknown by: term "${term}"`);
		}
	});

	it("review_states must name listed states", () => {
		writeFileSync(
			join(dir, "knowledge-base", "workflows", "w.yaml"),
			"name: w\nstates: [a, b]\ninitial: a\ntransitions: []\nreview_states: [ghost]\n",
		);
		expect(() => loadWorkflows(dir)).toThrow(/review_states names unknown state "ghost"/);
	});

	it("comment-only and empty files are shipped skeletons — skipped, not errors", () => {
		writeFileSync(
			join(dir, "knowledge-base", "workflows", "skeleton.yaml"),
			"## SKELETON: uncomment to adopt this flow.\n# name: source-onboarding\n# states: [requested, done]\n",
		);
		writeFileSync(join(dir, "knowledge-base", "workflows", "empty.yaml"), "");
		writeFileSync(
			join(dir, "knowledge-base", "workflows", "live.yaml"),
			"name: live\nstates: [a]\ninitial: a\ntransitions: []\n",
		);
		expect([...loadWorkflows(dir).keys()]).toEqual(["live"]);
	});

	it("a half-filled file is malformed, not a skeleton — still throws with its path", () => {
		writeFileSync(join(dir, "knowledge-base", "workflows", "half.yaml"), "name: half\n# states: [a]\n");
		expect(() => loadWorkflows(dir)).toThrow(/half\.yaml: invalid workflow/);
	});

	it("duplicate workflow names across files throw", () => {
		const def = "name: same\nstates: [a]\ninitial: a\ntransitions: []\n";
		writeFileSync(join(dir, "knowledge-base", "workflows", "one.yaml"), def);
		writeFileSync(join(dir, "knowledge-base", "workflows", "two.yaml"), def);
		expect(() => loadWorkflows(dir)).toThrow(/duplicate workflow name "same"/);
	});

	it("a hub without the required workflow fails loudly toward the fix", () => {
		expect(() => requireWorkflow(loadWorkflows(dir), "task", dir)).toThrow(/re-provision|update-packs/);
	});
});

// ---------------------------------------------------------------------------
// canTransition v2 — resolved against the office-v2 fixture graph
// ---------------------------------------------------------------------------

const office = loadOffice(officeV2Dir());

/** The shipped task.yaml shape plus its review marker. */
const TASK: WorkflowDef = {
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

function ctx(
	actorEmployeeId: string,
	owningDepartmentId: string,
	extra?: Partial<TransitionContext>,
): TransitionContext {
	return { actorEmployeeId, office, owningDepartmentId, ...extra };
}

describe("canTransition (fixture office)", () => {
	it("unknown states are rejected", () => {
		const check = canTransition(TASK, "queued", "shipped", ctx("maha", "data-governance"));
		expect(check.ok).toBe(false);
		if (!check.ok) expect(check.reason).toContain('no state "shipped"');
	});

	it("undeclared edges are rejected", () => {
		const check = canTransition(TASK, "queued", "done", ctx("maha", "data-governance"));
		expect(check.ok).toBe(false);
		if (!check.ok) expect(check.reason).toContain("does not allow");
	});

	it("assignee: the owner employee drives their own task, nobody else", () => {
		const owned = { ownerEmployeeId: "maha" };
		expect(canTransition(TASK, "assigned", "in-progress", ctx("maha", "data-governance", owned)).ok).toBe(true);
		const other = canTransition(TASK, "assigned", "in-progress", ctx("sara", "data-governance", owned));
		expect(other.ok).toBe(false);
		if (!other.ok) {
			expect(other.reason).toContain("assignee");
			expect(other.reason).toContain("data-governance");
			expect(other.reason).toContain("member");
		}
	});

	it("department: any member of the owning department may pick up; outsiders get a teaching refusal", () => {
		const picked = canTransition(TASK, "queued", "assigned", ctx("sara", "data-governance"));
		expect(picked.ok).toBe(true);
		if (picked.ok) expect(picked.transition.action).toBe("pickup");
		const outsider = canTransition(TASK, "queued", "assigned", ctx("khalid", "data-governance"));
		expect(outsider.ok).toBe(false);
		if (!outsider.ok) expect(outsider.reason).toContain("no standing there");
	});

	it("lead+: the manager passes (threshold), a lead passes at home, a member does not", () => {
		expect(canTransition(TASK, "review", "done", ctx("maha", "data-governance")).ok).toBe(true);
		expect(canTransition(TASK, "review", "done", ctx("salem", "strategy")).ok).toBe(true);
		const member = canTransition(TASK, "review", "done", ctx("sara", "data-governance"));
		expect(member.ok).toBe(false);
		if (!member.ok) expect(member.reason).toContain("lead+");
	});

	it("manager threshold is department-scoped: multi-hat abdullah passes at home, fails in bi", () => {
		const def: WorkflowDef = {
			name: "w",
			states: ["a", "b"],
			initial: "a",
			transitions: [{ from: "a", to: "b", action: "approve", by: "manager" }],
		};
		expect(canTransition(def, "a", "b", ctx("abdullah", "data-management")).ok).toBe(true);
		const inBi = canTransition(def, "a", "b", ctx("abdullah", "bi-data-analytics"));
		expect(inBi.ok).toBe(false);
		if (!inBi.ok) {
			expect(inBi.reason).toContain("bi-data-analytics");
			expect(inBi.reason).toContain("member");
		}
		// a lead does not clear the manager threshold
		const lead = canTransition(def, "a", "b", ctx("salem", "strategy"));
		expect(lead.ok).toBe(false);
	});

	it("a new hire homed without an agent row: the refusal names the missing roster row (S89)", () => {
		// Faten's first day (2026-07-13 live walk): homed in the department
		// (authority: member) but not yet seated (no agent row). The old message
		// echoed "member" and hid WHY the department edge refused her.
		const copy = mkdtempSync(join(tmpdir(), "opendmo-newhire-"));
		cpSync(officeV2Dir(), copy, { recursive: true });
		writeFileSync(
			join(copy, "departments", "data-governance", "employees.yaml"),
			[
				"employees:",
				"  - id: maha",
				"    name: Maha Alotaibi",
				"    title: Data Governance Manager",
				"    email: maha.alotaibi@dmo.gov.sa",
				"    authority: manager",
				"    reports_to: [salem]",
				"    status: active",
				"  - id: faten",
				"    name: Faten Alharthi",
				"    title: Junior Analyst",
				"    email: faten.alharthi@dmo.gov.sa",
				"    authority: member",
				"    reports_to: [maha]",
				"    status: active",
				"",
			].join("\n"),
		);
		const hired = loadOffice(copy);
		const refused = canTransition(TASK, "queued", "assigned", {
			actorEmployeeId: "faten",
			office: hired,
			owningDepartmentId: "data-governance",
		});
		expect(refused.ok).toBe(false);
		if (!refused.ok) {
			expect(refused.reason).toContain("no agent row");
			expect(refused.reason).toContain("agents.yaml");
		}
		rmSync(copy, { recursive: true, force: true });
	});
});

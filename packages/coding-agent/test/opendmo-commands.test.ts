import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

// The CLI resolves its layer through getOpendmoDir(); point it at this test's
// scaffolded layer for the `opendmo office` / `opendmo switch` surface checks.
let cliLayerDir = "";
vi.mock("../src/opendmo/config.ts", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../src/opendmo/config.ts")>();
	return { ...actual, getOpendmoDir: () => cliLayerDir || actual.getOpendmoDir() };
});

import { readActivity } from "../src/opendmo/activity.ts";
import { loadCapabilities } from "../src/opendmo/capabilities.ts";
import { initClient, initHub } from "../src/opendmo/cli.ts";
import {
	type ActorContext,
	assignTask,
	describeMissingAgent,
	handoffTask,
	markDone,
	moveTask,
	renderOffice,
	reviewTask,
	suggestAgent,
	switchAgent,
	switchStatus,
	takeTask,
} from "../src/opendmo/commands.ts";
import { loadMe, setActiveAgentId, writeMe } from "../src/opendmo/config.ts";
import { loadOffice } from "../src/opendmo/office.ts";
import { createTask, listTasks, loadTask } from "../src/opendmo/tasks.ts";
import { loadWorkflows } from "../src/opendmo/workflows.ts";
import { overlayOfficeV2 } from "./opendmo-fixtures.ts";

// P5: the office command surface over the v2 model. A real layer (initClient
// composes the pack, incl. workflows/task.yaml; overlayOfficeV2 lays the
// fixture office over it) so the commands drive the P3 engine end to end.

const root = mkdtempSync(join(tmpdir(), "opendmo-commands-"));
const hubPath = join(root, "hub.git");
const dir = join(root, "salem-home", ".open-dmo");
initHub(hubPath);
initClient({ remote: hubPath, me: { name: "Salem Alqahtani", employee_id: "salem" }, dir });
overlayOfficeV2(dir);
const office = loadOffice(dir);

afterAll(() => rmSync(root, { recursive: true, force: true }));

const TS = "2026-07-05T10:00:00.000Z";
const actor = (employeeId: string, humanName: string): ActorContext => ({ layerDir: dir, employeeId, humanName });

/** A governance backlog task (no owner, queued). */
function backlogTask(title: string): string {
	return createTask(dir, {
		title,
		departmentId: "data-governance",
		capabilityId: "data-classification-specialist",
		createdByEmployeeId: "salem",
		idActor: "Salem Alqahtani",
		ts: TS,
	}).id;
}

describe("assign / take (backlog operations)", () => {
	it("a manager assigns a backlog task to a person", () => {
		const id = backlogTask("Classify HR export");
		const out = assignTask(actor("maha", "Maha Alotaibi"), id, "sara");
		expect(out).toContain(`${id} → assigned (owner: sara)`);
		const task = loadTask(dir, id);
		expect(task.owner_employee_id).toBe("sara");
	});

	it("a member is refused with the lead+ authority error", () => {
		const id = backlogTask("Classify finance export");
		expect(() => assignTask(actor("sara", "Sara Alharbi"), id, "maha")).toThrow(/lead\+|only be done by/);
	});

	it("/take self-assigns a member from their own department backlog", () => {
		const id = backlogTask("Steward the customer domain");
		const out = takeTask(actor("sara", "Sara Alharbi"), id);
		expect(out).toContain(`${id} → assigned`);
		expect(loadTask(dir, id).owner_employee_id).toBe("sara");
	});

	it("assign/take on an already-owned task hit the backlog guard before any transition", () => {
		const id = backlogTask("Owned already");
		assignTask(actor("maha", "Maha Alotaibi"), id, "sara");
		expect(() => assignTask(actor("maha", "Maha Alotaibi"), id, "sara")).toThrow(/already has an owner/);
		expect(() => takeTask(actor("maha", "Maha Alotaibi"), id)).toThrow(/already has an owner/);
	});

	it("a lead+ assignment is authorized regardless of workflow edge ORDER (adversarial: department edge first)", () => {
		// A workflow whose `by: department` pickup edge is ordered BEFORE the
		// `by: lead+` assign edge — canTransition matches the department edge
		// first, but the guard must gate on the actor's authority, not the edge.
		writeFileSync(
			join(dir, "knowledge-base", "workflows", "reorder.yaml"),
			[
				"name: reorder",
				"states: [queued, assigned, done]",
				"initial: queued",
				"transitions:",
				"  - { from: queued, to: assigned, action: pickup, by: department }",
				"  - { from: queued, to: assigned, action: assign, by: lead+ }",
				"  - { from: assigned, to: done, action: finish, by: assignee }",
			].join("\n"),
		);
		const mk = () =>
			createTask(dir, {
				title: "Reorder probe",
				departmentId: "data-governance",
				capabilityId: "data-classification-specialist",
				createdByEmployeeId: "salem",
				idActor: "Salem Alqahtani",
				ts: TS,
				workflow: "reorder",
			}).id;
		// maha is the governance manager (lead+) → assign to sara succeeds.
		const okId = mk();
		expect(assignTask(actor("maha", "Maha Alotaibi"), okId, "sara")).toContain(`${okId} → assigned (owner: sara)`);
		// sara is a plain member → assigning to someone else is still refused.
		const noId = mk();
		expect(() => assignTask(actor("sara", "Sara Alharbi"), noId, "maha")).toThrow(/self-assign|lead\+/);
	});

	it("/assign --capability rejects an unknown capability before writing", () => {
		const id = backlogTask("Bad capability");
		expect(() =>
			assignTask(actor("maha", "Maha Alotaibi"), id, "sara", { capabilityId: "no-such-capability" }),
		).toThrow(/Unknown capability "no-such-capability"/);
		// unchanged: still a backlog task, no partial write.
		expect(loadTask(dir, id).owner_employee_id).toBeUndefined();
	});

	it("assign with --department/--capability overrides the task context and warns on a missing agent", () => {
		const id = backlogTask("Cross-department ask");
		// Reassign to omar in strategy as a data-strategy-specialist (he HAS that agent) — no warning.
		const ok = assignTask(actor("maha", "Maha Alotaibi"), id, "omar", {
			departmentId: "strategy",
			capabilityId: "data-strategy-specialist",
		});
		const task = loadTask(dir, id);
		expect(task.department_id).toBe("strategy");
		expect(task.capability_id).toBe("data-strategy-specialist");
		expect(ok).not.toContain("but has no");

		const id2 = backlogTask("Cross-department ask 2");
		// omar has no bi-developer agent in bi-data-analytics → the miss line appends.
		const warn = assignTask(actor("maha", "Maha Alotaibi"), id2, "omar", {
			departmentId: "bi-data-analytics",
			capabilityId: "bi-developer",
		});
		expect(warn).toContain("Omar Alzahrani owns this task, but has no");
		expect(warn).toContain("agent in BI and Data Analytics.");
	});
});

describe("review / done / move", () => {
	/** Backlog a data-management task at the owner's own capability, assign, then start it. */
	function seedInProgress(owner: string, humanName: string, capabilityId: string): string {
		const id = createTask(dir, {
			title: `Pipeline for ${owner}`,
			departmentId: "data-management",
			capabilityId,
			createdByEmployeeId: "abdullah",
			idActor: "Abdullah Alharbi",
			ts: TS,
		}).id;
		// abdullah (manager) assigns to owner, then owner starts it.
		assignTask(actor("abdullah", "Abdullah Alharbi"), id, owner);
		moveTask(actor(owner, humanName), id, "in-progress");
		return id;
	}

	it("/review submits into the review state, /done needs authority", () => {
		const id = seedInProgress("nora", "Nora Almutairi", "senior-data-engineer"); // member here
		expect(reviewTask(actor("nora", "Nora Almutairi"), id)).toContain(`${id} → review`);
		// nora is a member in data-management → approve (lead+, human:true) refuses her…
		expect(() => markDone(actor("nora", "Nora Almutairi"), id)).toThrow(/lead\+/);
		// …and abdullah, the department manager, approves from a human surface.
		expect(markDone(actor("abdullah", "Abdullah Alharbi"), id)).toContain(`${id} → done`);
	});

	it("/review teaches when no review state is reachable", () => {
		const id = createTask(dir, {
			title: "Fresh backlog",
			departmentId: "data-management",
			capabilityId: "data-engineer",
			createdByEmployeeId: "abdullah",
			idActor: "Abdullah Alharbi",
			ts: TS,
		}).id;
		expect(() => reviewTask(actor("abdullah", "Abdullah Alharbi"), id)).toThrow(
			/no review state is reachable from "queued"/,
		);
	});
});

describe("inferred agent context on the activity trail", () => {
	it("records the actor's matching agent id on the transition", () => {
		const id = createTask(dir, {
			title: "Agent-context probe",
			departmentId: "data-management",
			capabilityId: "data-engineer",
			createdByEmployeeId: "abdullah",
			idActor: "Abdullah Alharbi",
			ts: TS,
		}).id;
		// faisal owns a data-engineer task in data-management → his data-engineer agent is inferred.
		assignTask(actor("abdullah", "Abdullah Alharbi"), id, "faisal");
		moveTask(actor("faisal", "Faisal Aldossari"), id, "in-progress");
		const entries = readActivity(dir).filter((e) => e.task === id && e.action === "workflow_transition");
		const start = entries.find((e) => e.to === "in-progress");
		expect(start?.employee).toBe("faisal");
		expect(start?.agent).toBe("faisal.data-management.data-engineer");
	});
});

describe("handoff", () => {
	it("creates a new linked task and leaves the source untouched", () => {
		const id = backlogTask("Needs downstream classification");
		assignTask(actor("maha", "Maha Alotaibi"), id, "maha");
		const before = loadTask(dir, id);
		const out = handoffTask(
			actor("maha", "Maha Alotaibi"),
			id,
			"sara",
			"data-governance",
			"data-governance-specialist",
		);
		expect(out).toMatch(/handoff .+ → .+ \(owner sara, data-governance\/data-governance-specialist\)/);
		const after = loadTask(dir, id);
		expect(after.state).toBe(before.state); // source unchanged
		expect(after.refs?.some((r) => r.startsWith("handoff-to:"))).toBe(true);
	});
});

describe("runtime inference", () => {
	it("matchingAgent resolves an existing triple and misses a nonexistent one", () => {
		expect(office.matchingAgent("abdullah", "data-management", "data-management-manager")?.id).toBe(
			"abdullah.data-management.data-management-manager",
		);
		expect(office.matchingAgent("abdullah", "data-governance", "bi-developer")).toBeUndefined();
	});

	it("describeMissingAgent renders the ideas-doc shape with display names", () => {
		const caps = loadCapabilities(dir);
		const msg = describeMissingAgent(office, caps, "abdullah", "data-governance", "bi-developer");
		expect(msg).toBe(
			`Abdullah Alharbi owns this task, but has no ${caps.get("bi-developer")?.display_name} agent in Data Governance.`,
		);
	});
});

describe("/office summary", () => {
	it("names every department, its manager + member count, and the totals", () => {
		const out = renderOffice(dir);
		expect(out).toContain("8 employees, 15 agents, 5 departments, 4 assets");
		expect(out).toContain("BI and Data Analytics (bi-data-analytics)");
		expect(out).toContain("manager Maha Alotaibi");
		expect(out).toMatch(/member(s)?/);
	});
});

describe("/switch persistence + suggestion", () => {
	it("setActiveAgentId preserves the me.md body byte-for-byte and switchAgent rejects an invalid id", () => {
		const meDir = join(root, "switch-home");
		writeMe(meDir, { name: "Abdullah Alharbi", employee_id: "abdullah" }, "# About me\n\nMy custom notes.\nKeep me.");
		const bodyRegionBefore = readFileSync(join(meDir, "me.md"), "utf8").split("---\n", 3)[2];
		setActiveAgentId(meDir, "abdullah.bi-data-analytics.bi-lead");
		const loaded = loadMe(meDir);
		expect(loaded.me.active_agent_id).toBe("abdullah.bi-data-analytics.bi-lead");
		expect(loaded.body).toBe("# About me\n\nMy custom notes.\nKeep me.");
		// The body region is unchanged verbatim (frontmatter is the only edit).
		expect(readFileSync(join(meDir, "me.md"), "utf8").split("---\n", 3)[2]).toBe(bodyRegionBefore);

		// An intentionally-empty body survives (not resurrected to the scaffold).
		const emptyDir = join(root, "switch-empty");
		writeMe(emptyDir, { name: "Sara Alharbi", employee_id: "sara" }, "");
		setActiveAgentId(emptyDir, "sara.strategy.cdo");
		expect(readFileSync(join(emptyDir, "me.md"), "utf8")).not.toContain("Personal identity for open-dmo");

		expect(() => switchAgent(dir, "abdullah", "abdullah.data-management.data-management-manager")).not.toThrow();
		expect(() => switchAgent(dir, "abdullah", "abdullah.data-governance.bi-developer")).toThrow(
			/not one of your computed agents/,
		);
	});

	it("suggestAgent points at the agent matching an active owned task, else nothing", () => {
		const office2 = loadOffice(dir);
		const workflows = loadWorkflows(dir);
		const id = createTask(dir, {
			title: "Suggestion probe",
			ownerEmployeeId: "khalid",
			departmentId: "data-sharing-collection",
			capabilityId: "data-sharing-specialist",
			createdByEmployeeId: "omar",
			idActor: "Omar Alzahrani",
			ts: TS,
		}).id;
		const hit = suggestAgent(office2, workflows, listTasks(dir), "khalid");
		expect(hit?.agentId).toBe("khalid.data-sharing-collection.data-sharing-specialist");
		expect(hit?.reason).toContain(id);
		expect(suggestAgent(office2, workflows, [], "khalid")).toBeUndefined();
		expect(
			switchStatus(dir, "khalid")
				.split("\n")
				.some((l) => l.startsWith("Suggested:")),
		).toBe(true);
	});
});

describe("CLI surfaces (opendmo office show / employee switch)", () => {
	let logs: string[] = [];

	async function runCli(args: string[]): Promise<string> {
		cliLayerDir = dir;
		logs = [];
		const logSpy = vi.spyOn(console, "log").mockImplementation((m?: unknown) => void logs.push(String(m)));
		try {
			const { handleOpendmoCommand } = await import("../src/opendmo/cli.ts");
			expect(await handleOpendmoCommand(args)).toBe(true);
		} finally {
			logSpy.mockRestore();
			cliLayerDir = "";
		}
		return logs.join("\n");
	}

	it("opendmo office show prints the structure summary", async () => {
		expect(await runCli(["office", "show"])).toContain("8 employees, 15 agents, 5 departments");
	});

	it("opendmo employee switch <agent> validates + persists, no-arg lists", async () => {
		// me.md in this layer is salem; switch to one of salem's computed agents.
		expect(await runCli(["employee", "switch", "salem.strategy.dmo-manager"])).toContain("Paired with salem");
		expect(loadMe(dir).me.active_agent_id).toBe("salem.strategy.dmo-manager");
		expect(await runCli(["employee", "switch"])).toContain("Current employee: salem");
	});
});

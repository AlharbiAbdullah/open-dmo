import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import type { ExtensionContext } from "../src/core/extensions/types.ts";
import { needsConfirmation } from "../src/opendmo/policy.ts";
import { createSandbox } from "../src/opendmo/sandbox.ts";
import { createTask, loadTask, transitionTask } from "../src/opendmo/tasks.ts";
import { createOpendmoToolDefinitions, type OpendmoToolDefinition } from "../src/opendmo/tools/tools.ts";
import { scaffoldOfficeV2 } from "./opendmo-fixtures.ts";

// The office-query surface: natural-language reads answered from real state
// (board, tasks, office, pairings) through the SAME renderers the /board and
// CLI surfaces use — while the human-only write gate (`human: true` +
// viaAgentTool) stays enforced. Fixture facts: abdullah is authority manager
// in data-management with agent row
// abdullah.data-management.data-management-manager.

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const tmp = mkdtempSync(join(tmpdir(), "opendmo-query-tools-"));
scaffoldOfficeV2(tmp, { employeeId: "abdullah", name: "Abdullah Alharbi" });
// The office-v2 fixture ships no workflows/ — provision the shipped default.
mkdirSync(join(tmp, "knowledge-base", "workflows"), { recursive: true });
cpSync(
	join(repoRoot, "packs", "base", "knowledge-base", "workflows", "task.yaml"),
	join(tmp, "knowledge-base", "workflows", "task.yaml"),
);

afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const QUERY_TOOLS = ["board.show", "board.pending", "tasks.list", "office.show", "office.agents"] as const;

const tools = new Map<string, OpendmoToolDefinition>(
	createOpendmoToolDefinitions({
		layerDir: () => tmp,
		sandbox: () => createSandbox(tmp),
		employeeId: () => "abdullah",
		activeAgentId: () => "abdullah.data-management.data-management-manager",
	}).map((tool) => [tool.name, tool]),
);

async function run(name: string, params: Record<string, unknown> = {}): Promise<string> {
	const tool = tools.get(name);
	if (!tool) throw new Error(`no tool ${name}`);
	const result = await tool.execute("test-call", params, undefined, undefined, {} as ExtensionContext);
	const part = result.content[0];
	if (part.type !== "text") throw new Error(`${name} returned non-text content`);
	return part.text;
}

const task = createTask(tmp, {
	title: "HR extract pipeline",
	ownerEmployeeId: "abdullah",
	departmentId: "data-management",
	capabilityId: "data-management-manager",
	createdByEmployeeId: "abdullah",
	idActor: "Abdullah Alharbi",
	ts: new Date().toISOString(),
});

describe("office query tools answer from real state", () => {
	it("board.show renders the real board, not raw YAML", async () => {
		const board = await run("board.show");
		expect(board).toContain("HR extract pipeline");
		expect(board).toContain(task.id);
		expect(board).toContain("own");
	});

	it("board.show accepts a filter", async () => {
		const mine = await run("board.show", { filter: "mine" });
		expect(mine).toContain("HR extract pipeline");
	});

	it("tasks.list shows every task with id and state", async () => {
		const list = await run("tasks.list");
		expect(list).toContain(task.id);
		expect(list).toContain("queued");
	});

	it("office.show renders the office structure", async () => {
		const office = await run("office.show");
		expect(office).toContain("Office:");
		expect(office).toContain("Data Management");
	});

	it("office.agents lists the computed agents with the active pairing", async () => {
		const agents = await run("office.agents");
		expect(agents).toContain("Current employee: abdullah");
		expect(agents).toContain("abdullah.data-management.data-management-manager");
	});
});

describe("query tools stay read-classified", () => {
	it.each([...QUERY_TOOLS])("%s carries no writes flag and passes /ask", (name) => {
		const tool = tools.get(name);
		expect(tool).toBeDefined();
		expect(tool?.writes).toBeUndefined();
		expect(
			needsConfirmation({
				toolName: name,
				mode: "ask",
				tier: "guarded",
				seenActionTypes: new Set<string>(),
				write: false,
				destructive: false,
			}),
		).toEqual({ allow: true, confirm: false });
	});
});

describe("the human gate survives the query opening", () => {
	it("agent tool path cannot stamp review -> done; the human path can walk to review", async () => {
		// A dedicated task: the query-tool cases above assert the module-scope
		// task stays at queued, so this walk must not share it.
		const gated = createTask(tmp, {
			title: "Review the HR extract mapping",
			ownerEmployeeId: "abdullah",
			departmentId: "data-management",
			capabilityId: "data-management-manager",
			createdByEmployeeId: "abdullah",
			idActor: "Abdullah Alharbi",
			ts: new Date().toISOString(),
		});
		// Walk to review as the AUTHORIZED human (abdullah is manager, so the
		// lead+ assign edge passes; the viaAgentTool gate must be what refuses,
		// not an authority check).
		const human = { actorEmployeeId: "abdullah", actorHuman: "Abdullah Alharbi" };
		transitionTask(tmp, { id: gated.id, to: "assigned", ts: new Date().toISOString(), ...human });
		transitionTask(tmp, { id: gated.id, to: "in-progress", ts: new Date().toISOString(), ...human });
		transitionTask(tmp, { id: gated.id, to: "review", ts: new Date().toISOString(), ...human });

		expect(() =>
			transitionTask(tmp, {
				id: gated.id,
				to: "done",
				ts: new Date().toISOString(),
				...human,
				viaAgentTool: true,
			}),
		).toThrow(/human approver.*opendmo task move/s);
		expect(loadTask(tmp, gated.id).state).toBe("review");

		// At review the human-gated approve edge lands in abdullah's pending.
		const pending = await run("board.pending");
		expect(pending).toContain(gated.id);
	});
});

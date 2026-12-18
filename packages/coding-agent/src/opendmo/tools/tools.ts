/**
 * The opendmo tools — MCP-shaped ToolDefinitions registered by the bundled
 * extension. All filesystem paths route through sandbox.ts; all activity
 * writes route through appendActivity(); the office query tools (board.*,
 * tasks.list, office.*) render through the same board.ts/commands.ts
 * functions the /board and CLI surfaces use. knowledge-base.lookup is a stub
 * until M7 wires the framework KB.
 */

import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { Type } from "typebox";
import type { ToolDefinition } from "../../core/extensions/types.ts";
import { type ActivityEntry, appendActivity, readActivity } from "../activity.ts";
import {
	BOARD_FILTERS,
	type BoardFilter,
	loadBoardDeps,
	renderBoardView,
	renderPending,
	renderTaskList,
} from "../board.ts";
import { renderOffice, switchStatus } from "../commands.ts";
import type { Sandbox } from "../sandbox.ts";

/**
 * Tool definitions self-classify: `writes: true` marks a tool as a write
 * action. The extension derives the write set from this metadata and feeds
 * policy.ts — registering a new write tool never edits the policy module.
 */
export type OpendmoToolDefinition = ToolDefinition & { writes?: boolean };

function text(content: string) {
	return { content: [{ type: "text" as const, text: content }], details: undefined };
}

export interface OpendmoToolDeps {
	layerDir: () => string;
	sandbox: () => Sandbox;
	/** The session employee the query tools render for. Resolved LAZILY at execute time. */
	employeeId: () => string;
	/** The paired agent id, when one is paired (office.agents marks it active). */
	activeAgentId?: () => string | undefined;
	/** knowledge-base.lookup implementation — replaced when M7 lands the KB loader. */
	kbLookup?: (query: string, framework?: string) => string;
	/** Task store operations, bound to the session's actor/roles by the extension. */
	tasks?: {
		create: (params: {
			title: string;
			owner_employee_id?: string;
			department_id: string;
			capability_id: string;
			refs?: string[];
			priority?: "low" | "normal" | "high" | "urgent";
			due?: string;
		}) => string;
		update: (params: { id: string; to: string; new_owner_employee_id?: string }) => string;
	};
}

export function createOpendmoToolDefinitions(deps: OpendmoToolDeps): OpendmoToolDefinition[] {
	const filesystemRead: OpendmoToolDefinition = {
		name: "filesystem.read",
		label: "Read file",
		description:
			"Read a file from the open-dmo layer (KB, templates, entity.md, activity, outputs) or the configured project directory. Relative paths resolve against the layer root.",
		parameters: Type.Object({ path: Type.String({ description: "File path to read" }) }),
		execute: async (_id, rawParams) => {
			const params = rawParams as Record<string, unknown>;
			const target = deps.sandbox().resolveRead(String(params.path));
			return text(readFileSync(target, "utf8"));
		},
	};

	const filesystemList: OpendmoToolDefinition = {
		name: "filesystem.list",
		label: "List directory",
		description: "List directory entries within the open-dmo layer or the configured project directory.",
		parameters: Type.Object({ path: Type.String({ description: "Directory path to list" }) }),
		execute: async (_id, rawParams) => {
			const params = rawParams as Record<string, unknown>;
			const target = deps.sandbox().resolveRead(String(params.path));
			const names = readdirSync(target).map((name) => {
				try {
					return statSync(`${target}/${name}`).isDirectory() ? `${name}/` : name;
				} catch {
					return name;
				}
			});
			return text(names.join("\n") || "(empty)");
		},
	};

	const filesystemWrite: OpendmoToolDefinition = {
		name: "filesystem.write",
		writes: true,
		label: "Write file",
		description:
			"Write a file. Writes are confined to output/ (deliverables), activity/ (log), and scratch/ (personal WIP).",
		parameters: Type.Object({
			path: Type.String({ description: "Destination path (under output/, activity/, or scratch/)" }),
			content: Type.String({ description: "Full file content" }),
		}),
		execute: async (_id, rawParams) => {
			const params = rawParams as Record<string, unknown>;
			const target = deps.sandbox().resolveWrite(String(params.path));
			mkdirSync(dirname(target), { recursive: true });
			writeFileSync(target, String(params.content));
			return text(`Wrote ${target}`);
		},
	};

	const activityRead: OpendmoToolDefinition = {
		name: "activity.read",
		label: "Read activity log",
		description:
			"Read the office activity log (awareness layer). Filter by actor, action, tag, or since (ISO time); use limit to cap results.",
		parameters: Type.Object({
			actor: Type.Optional(Type.String()),
			action: Type.Optional(Type.String()),
			tag: Type.Optional(Type.String()),
			since: Type.Optional(Type.String()),
			limit: Type.Optional(Type.Number()),
		}),
		execute: async (_id, rawParams) => {
			const params = rawParams as Record<string, unknown>;
			const entries = readActivity(deps.layerDir(), {
				actor: params.actor ? String(params.actor) : undefined,
				action: params.action ? String(params.action) : undefined,
				tag: params.tag ? String(params.tag) : undefined,
				since: params.since ? String(params.since) : undefined,
				limit: params.limit ? Number(params.limit) : 50,
			});
			return text(entries.map((e) => JSON.stringify(e)).join("\n") || "(no matching activity)");
		},
	};

	const activityAppend: OpendmoToolDefinition = {
		name: "activity.append",
		writes: true,
		label: "Append activity entry",
		description:
			"Append an entry to the office activity log. Required: ts (ISO), actor, action. Optional: subject, downstream, tags, priority, routed_via, …",
		parameters: Type.Object(
			{
				ts: Type.String(),
				actor: Type.String(),
				action: Type.String(),
				subject: Type.Optional(Type.Union([Type.String(), Type.Array(Type.String())])),
				downstream: Type.Optional(Type.Array(Type.String())),
				tags: Type.Optional(Type.Array(Type.String())),
				priority: Type.Optional(Type.String()),
			},
			{ additionalProperties: true },
		),
		execute: async (_id, rawParams) => {
			const params = rawParams as Record<string, unknown>;
			const file = appendActivity(deps.layerDir(), params as ActivityEntry);
			return text(`Logged to ${file}`);
		},
	};

	const kbLookup: OpendmoToolDefinition = {
		name: "knowledge-base.lookup",
		label: "Knowledge base lookup",
		description:
			"Look up framework controls, cross-map concepts, entity rulings, or supporting-department contacts in the knowledge base.",
		parameters: Type.Object({
			query: Type.String({ description: "Control ID, canonical ID, or search terms" }),
			framework: Type.Optional(Type.String({ description: "Limit to one framework file (e.g. ndmo, pdpl)" })),
		}),
		execute: async (_id, rawParams) => {
			const params = rawParams as Record<string, unknown>;
			if (deps.kbLookup) {
				return text(deps.kbLookup(String(params.query), params.framework ? String(params.framework) : undefined));
			}
			return text("KB not yet seeded (arrives with M7). Cite nothing rather than inventing a reference.");
		},
	};

	// --- Office query tools: read-only answers about the Board, tasks, roster.
	// All render through the same board.ts/commands.ts functions the /board
	// and CLI surfaces use; color off — tool results feed the model, not a TTY.

	const boardShow: OpendmoToolDefinition = {
		name: "board.show",
		label: "Show board",
		description:
			"Render your human's office Board (own tasks, backlog, downstream, upstream headlines, approvals, blocked). Read-only — answers questions like \"what's on my board?\".",
		parameters: Type.Object({
			filter: Type.Optional(
				Type.Union(
					BOARD_FILTERS.map((f) => Type.Literal(f)),
					{ description: "Render a single bucket instead of the full view" },
				),
			),
		}),
		execute: async (_id, rawParams) => {
			const params = rawParams as { filter?: BoardFilter };
			return text(
				renderBoardView(loadBoardDeps(deps.layerDir()), deps.employeeId(), {
					filter: params.filter,
					color: false,
				}),
			);
		},
	};

	const boardPending: OpendmoToolDefinition = {
		name: "board.pending",
		label: "Show pending",
		description:
			"Everything waiting on your human's action: their moves, approvals waiting on their authority, handoffs to them. Read-only — answers \"what's waiting on a human?\".",
		parameters: Type.Object({}),
		execute: async () => {
			return text(renderPending(loadBoardDeps(deps.layerDir()), deps.employeeId(), { color: false }));
		},
	};

	const tasksList: OpendmoToolDefinition = {
		name: "tasks.list",
		label: "List tasks",
		description:
			'Every task on the office Board, one line each (id, state, owner, title, due). Read-only — answers "list every task" or task-state questions.',
		parameters: Type.Object({}),
		execute: async () => {
			return text(renderTaskList(loadBoardDeps(deps.layerDir())));
		},
	};

	const officeShow: OpendmoToolDefinition = {
		name: "office.show",
		label: "Show office",
		description:
			'Office structure: departments, managers, employee/agent/asset counts. Read-only — answers "who is in this office?".',
		parameters: Type.Object({}),
		execute: async () => {
			return text(renderOffice(deps.layerDir()));
		},
	};

	const officeAgents: OpendmoToolDefinition = {
		name: "office.agents",
		label: "Show my agents",
		description:
			'Your human\'s computed agents (employee + capability + department), the active pairing, and a suggestion. Read-only — answers "what agents am I paired with?".',
		parameters: Type.Object({}),
		execute: async () => {
			return text(switchStatus(deps.layerDir(), deps.employeeId(), deps.activeAgentId?.()));
		},
	};

	const tasksCreate: OpendmoToolDefinition = {
		name: "tasks.create",
		writes: true,
		label: "Create task",
		description:
			"Create a task on the office Board (tasks/ on the hub). It enters the workflow's initial state. Owner is owner_employee_id (a person); omit it to place the task on the department's backlog.",
		parameters: Type.Object({
			title: Type.String({ description: "What needs to be done" }),
			owner_employee_id: Type.Optional(
				Type.String({ description: "The employee who owns this task; omit for the department backlog" }),
			),
			department_id: Type.String({ description: "The department the work belongs to (departments/<id>)" }),
			capability_id: Type.String({ description: "The capability context (a blueprint in capabilities/)" }),
			refs: Type.Optional(Type.Array(Type.String(), { description: "Activity refs, deliverable ids, or task ids" })),
			priority: Type.Optional(
				Type.Union([Type.Literal("low"), Type.Literal("normal"), Type.Literal("high"), Type.Literal("urgent")], {
					description: "low | normal | high | urgent",
				}),
			),
			due: Type.Optional(Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "Due date, YYYY-MM-DD" })),
		}),
		execute: async (_id, rawParams) => {
			if (!deps.tasks) return text("Task store not available — is the open-dmo layer initialized?");
			const params = rawParams as Parameters<NonNullable<OpendmoToolDeps["tasks"]>["create"]>[0];
			return text(deps.tasks.create(params));
		},
	};

	const tasksUpdate: OpendmoToolDefinition = {
		name: "tasks.update",
		writes: true,
		label: "Update task",
		description:
			"Move a task to another workflow state (and optionally reassign it). The workflow decides who may make which move; transitions are logged to activity. Human-gated moves (e.g. a final approval) are refused here — the human performs them via `opendmo task move` or the /board surface.",
		parameters: Type.Object({
			id: Type.String({ description: "Task id (from tasks.create or the Board)" }),
			to: Type.String({ description: "Target state (a state of the task's workflow)" }),
			new_owner_employee_id: Type.Optional(
				Type.String({ description: "New owner employee (assign from a backlog, or reassignment)" }),
			),
		}),
		execute: async (_id, rawParams) => {
			if (!deps.tasks) return text("Task store not available — is the open-dmo layer initialized?");
			const params = rawParams as { id: string; to: string; new_owner_employee_id?: string };
			return text(deps.tasks.update(params));
		},
	};

	return [
		filesystemRead,
		filesystemList,
		filesystemWrite,
		activityRead,
		activityAppend,
		kbLookup,
		boardShow,
		boardPending,
		tasksList,
		officeShow,
		officeAgents,
		tasksCreate,
		tasksUpdate,
	];
}

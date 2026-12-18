/**
 * The bundled open-dmo extension — the single integration point between the
 * DMO layer and the engine. Registers the six tools, enforces mode/tier
 * policy at the tool_call gate, logs every executed tool through
 * appendActivity(), owns the /ask //act //switch commands, and feeds the
 * system-prompt composition state that main.ts's systemPromptOverride reads.
 */

import { closeSync, existsSync, openSync, readSync } from "node:fs";
import type { ExtensionAPI, ExtensionContext } from "../core/extensions/types.ts";
import { activitySlice, appendActivity, renderSlice } from "./activity.ts";
import { type BoardFilter, loadBoardDeps, renderBoardView, renderPending } from "./board.ts";
import { buildKanban, KanbanBoardComponent } from "./board-kanban.ts";
import { buildPromptContext, type Capability } from "./capabilities.ts";
import {
	type ActorContext,
	assignTask,
	handoffTask,
	markDone,
	moveTask,
	renderOffice,
	reviewTask,
	switchAgent,
	switchStatus,
	takeTask,
} from "./commands.ts";
import { getOpendmoDir } from "./config.ts";
import { buildContext, type Mode, type OpendmoContext } from "./context.ts";
import { type Kb, kbSliceFor, loadKb, lookup } from "./knowledge-base.ts";
import type { AgentRow } from "./office.ts";
import { KERNEL_DEFAULT_POLICY, loadOfficePolicy, type OfficePolicy } from "./office-policy.ts";
import { needsConfirmation, type ResolvedTier, resolveTier } from "./policy.ts";
import { renderSystemPrompt } from "./prompt.ts";
import { createSandbox, type Sandbox } from "./sandbox.ts";
import { createTask, transitionTask } from "./tasks.ts";
import { createOpendmoToolDefinitions } from "./tools/tools.ts";

const MAX_TOOL_ITERATIONS_PER_TURN = 20;

/** The paired agent: a department-scoped instance row plus its capability blueprint. */
interface ActiveAgent {
	row: AgentRow;
	capability: Capability;
}

interface OpendmoSessionState {
	ctx?: OpendmoContext;
	activeAgent?: ActiveAgent;
	mode: Mode;
	sessionId?: string;
	seenActionTypes: Set<string>;
	toolCallsThisTurn: number;
	consecutiveErrors: Map<string, number>;
	sandbox?: Sandbox;
	kb?: Kb;
	officePolicy?: OfficePolicy;
	initError?: string;
}

const state: OpendmoSessionState = {
	mode: "ask",
	seenActionTypes: new Set(),
	toolCallsThisTurn: 0,
	consecutiveErrors: new Map(),
};

function resetSessionApprovals(sessionId: string | undefined): void {
	state.seenActionTypes.clear();
	state.toolCallsThisTurn = 0;
	state.consecutiveErrors.clear();
	state.sessionId = sessionId;
}

/** Resolve an agent id to its row + capability; undefined when not among `allowed`. */
function toActiveAgent(ctx: OpendmoContext, allowed: AgentRow[], agentId: string | undefined): ActiveAgent | undefined {
	if (!agentId) return undefined;
	const row = allowed.find((candidate) => candidate.id === agentId);
	if (!row) return undefined;
	const capability = ctx.capabilities.get(row.capability_id);
	return capability ? { row, capability } : undefined;
}

/** Lazy-load the layer context; degrade gracefully before `opendmo employee create`. */
function ensureContext(): OpendmoContext | undefined {
	const dir = getOpendmoDir();
	if (state.ctx && state.ctx.dir === dir) return state.ctx;
	if (state.ctx && state.ctx.dir !== dir) {
		state.ctx = undefined;
		state.activeAgent = undefined;
		state.sandbox = undefined;
		state.kb = undefined;
		state.officePolicy = undefined;
		state.initError = undefined;
	}
	if (state.initError) return undefined;
	try {
		state.ctx = buildContext(dir);
		state.ctx.mode = state.mode;
		const allowed = state.ctx.office.agentsByEmployee(state.ctx.me.me.employee_id);
		// Headless/scripted runs may pin the paired agent (opendmo employee ask <agent-id>).
		const pinned = toActiveAgent(state.ctx, allowed, process.env.OPENDMO_AGENT);
		state.activeAgent =
			pinned ??
			toActiveAgent(state.ctx, allowed, state.ctx.activeAgentId) ??
			toActiveAgent(state.ctx, allowed, allowed[0]?.id);
		if (process.env.OPENDMO_MODE === "act") {
			state.mode = "act";
			state.ctx.mode = "act";
		}
		state.sandbox = createSandbox(dir);
		state.kb = loadKb(dir);
		state.officePolicy = loadOfficePolicy(dir);
		return state.ctx;
	} catch (error) {
		state.initError = error instanceof Error ? error.message : String(error);
		return undefined;
	}
}

/**
 * P1 bridge: activity actor strings the awareness slice matches on —
 * my employee id plus my capability ids. P5 (prompt composition v2) recuts
 * awareness on the department graph.
 */
function myActorStrings(ctx: OpendmoContext): string[] {
	return [
		ctx.me.me.employee_id,
		...ctx.office.agentsByEmployee(ctx.me.me.employee_id).map((row) => row.capability_id),
	];
}

/** Called by main.ts's systemPromptOverride on every resource (re)load. */
export function currentSystemPrompt(): string {
	const ctx = ensureContext();
	if (!ctx || !state.activeAgent) {
		return renderSystemPrompt({ mode: state.mode });
	}
	ctx.mode = state.mode;
	ctx.tier = currentResolvedTier().tier;
	ctx.activeAgentId = state.activeAgent.row.id;
	const promptContext = buildPromptContext(ctx, state.activeAgent.row);
	try {
		promptContext.activitySlice = renderSlice(
			activitySlice(ctx.dir, { roles: myActorStrings(ctx), visibleRoles: new Set(), limit: 40 }),
		);
	} catch {
		// awareness is best-effort; the prompt still renders without it
	}
	if (state.kb) {
		promptContext.kbSlice = kbSliceFor(state.kb, state.activeAgent.capability.frameworks);
	}
	return renderSystemPrompt(promptContext);
}

function currentResolvedTier(): ResolvedTier {
	const ctx = ensureContext();
	if (!ctx || !state.activeAgent) return { tier: "guarded", clamped: false };
	return resolveTier(
		state.activeAgent.capability.default_tier,
		ctx.config.ui?.default_tier,
		state.officePolicy ?? KERNEL_DEFAULT_POLICY,
		state.activeAgent.capability.name,
	);
}

function currentTier() {
	return currentResolvedTier().tier;
}

function isDestructive(toolName: string): boolean {
	// v0.1 tool-level floor: none of the six is destructive; capabilities may add.
	return state.activeAgent?.capability.destructive_actions?.includes(toolName) ?? false;
}

/**
 * The confirm message for a gated tool. TUI children carry the human prose
 * untouched; hosted desktop children (OPENDMO_DESKTOP=1, set only by the
 * desktop shell's rpc-child) carry a structured JSON envelope the shell
 * parses into dialog metadata (session-manager.ts parseEnvelope) so the GUI
 * can localize and style the approval — the prose still rides inside for
 * the details view. Exported pure so tests lock the shape (and the TUI
 * regression) directly.
 */
export function confirmMessageFor(
	toolName: string,
	decision: { reason: string; remember?: string },
	destructive: boolean,
	tier: string,
	desktop: boolean,
	evidence?: EvidenceForConfirm,
): string {
	if (!desktop) return decision.reason;
	// undefined fields vanish in JSON.stringify, so pre-evidence envelopes
	// (and their locked test shapes) are byte-identical.
	return JSON.stringify({
		v: 1,
		tool: toolName,
		actionType: decision.remember ?? toolName,
		destructive,
		params: { tier },
		prose: decision.reason,
		payload: evidence?.payload,
		payloadTruncated: evidence?.payloadTruncated,
		before: evidence?.before,
		beforeTruncated: evidence?.beforeTruncated,
		beforeUnavailable: evidence?.beforeUnavailable,
	});
}

/** Cap evidence text so a huge document cannot bloat the dialog envelope. */
const EVIDENCE_TEXT_CAP = 20_000;

export interface EvidenceForConfirm {
	payload?: Record<string, unknown>;
	/** Dotted paths of payload string leaves cut at the cap. */
	payloadTruncated?: string[];
	before?: string;
	/** True when `before` was cut at the cap — the card must say so. */
	beforeTruncated?: boolean;
	/** The write target EXISTS but its content could not be read — the card
	 * must warn that this is an overwrite of unseen content, never present
	 * it as a new file. */
	beforeUnavailable?: boolean;
}

/** Cap every string LEAF at any depth, recording dotted paths of the cuts. */
function capStrings(value: unknown, path: string, truncated: string[]): unknown {
	if (typeof value === "string") {
		if (value.length > EVIDENCE_TEXT_CAP) {
			truncated.push(path);
			return value.slice(0, EVIDENCE_TEXT_CAP);
		}
		return value;
	}
	if (Array.isArray(value)) {
		return value.map((entry, index) => capStrings(entry, `${path}[${index}]`, truncated));
	}
	if (typeof value === "object" && value !== null) {
		const out: Record<string, unknown> = {};
		for (const [key, entry] of Object.entries(value)) {
			out[key] = capStrings(entry, path ? `${path}.${key}` : key, truncated);
		}
		return out;
	}
	return value;
}

/**
 * The gated call's arguments become approval evidence, and for
 * filesystem.write the current file content rides along as `before` so the
 * GUI can show a real diff. Every string leaf at ANY depth is capped WITH a
 * truncation marker — a silently cut diff would present a false picture of
 * the write being approved — and the existing file is read BOUNDED (never
 * fully materialized: a huge target must not stall the child). Reading
 * through the sandbox's resolver keeps the confinement rules authoritative.
 */
export function evidenceFor(toolName: string, input: Record<string, unknown> | undefined): EvidenceForConfirm {
	const evidence: EvidenceForConfirm = {};
	const source = input ?? {};
	if (Object.keys(source).length > 0) {
		const truncated: string[] = [];
		evidence.payload = capStrings(source, "", truncated) as Record<string, unknown>;
		if (truncated.length > 0) evidence.payloadTruncated = truncated;
	}
	if (toolName === "filesystem.write" && typeof source.path === "string") {
		let target: string | undefined;
		try {
			if (!state.sandbox) state.sandbox = createSandbox(getOpendmoDir());
			target = state.sandbox.resolveWrite(source.path);
		} catch {
			// Out-of-bounds — the write itself will fail the same way; the
			// approval card simply shows no before-content.
		}
		if (target !== undefined && existsSync(target)) {
			try {
				// Bounded read: cap+1 bytes decides truncation without ever
				// loading the rest of the file.
				const fd = openSync(target, "r");
				try {
					const buffer = Buffer.alloc(EVIDENCE_TEXT_CAP + 1);
					const bytes = readSync(fd, buffer, 0, buffer.length, 0);
					const text = buffer.subarray(0, bytes).toString("utf8");
					evidence.before = text.slice(0, EVIDENCE_TEXT_CAP);
					if (text.length > EVIDENCE_TEXT_CAP) evidence.beforeTruncated = true;
				} finally {
					closeSync(fd);
				}
			} catch {
				// The target EXISTS but cannot be read (permissions, EISDIR):
				// this is an overwrite of unseen content — say so, never
				// disguise it as a new-file write.
				evidence.beforeUnavailable = true;
			}
		}
	}
	return evidence;
}

async function confirmWithHuman(
	ctx: ExtensionContext,
	toolName: string,
	decision: { reason: string; remember?: string },
	destructive: boolean,
	input: Record<string, unknown> | undefined,
): Promise<boolean> {
	if (process.env.OPENDMO_AUTO_APPROVE === "1") {
		// Explicit scripted opt-in (demos/automation). The launching human IS
		// the approver — the activity log still records them on every action.
		return true;
	}
	if (!ctx.hasUI) {
		// Headless: nobody to ask — never silently approve a gated write.
		return false;
	}
	const desktop = process.env.OPENDMO_DESKTOP === "1";
	const message = confirmMessageFor(
		toolName,
		decision,
		destructive,
		state.mode === "act" ? currentTier() : state.mode,
		desktop,
		desktop ? evidenceFor(toolName, input) : undefined,
	);
	return ctx.ui.confirm(`Allow ${toolName}?`, message);
}

function logExecutedTool(toolName: string, isError: boolean): void {
	const octx = state.ctx;
	if (!octx) return;
	try {
		appendActivity(octx.dir, {
			ts: new Date().toISOString(),
			actor: `${state.activeAgent?.capability.name ?? "unpaired"}-agent`,
			action: isError ? `tool_failed:${toolName}` : `tool_executed:${toolName}`,
			tier: state.mode === "act" ? currentTier() : undefined,
			human_approver: octx.me.me.name,
			destructive: isDestructive(toolName) || undefined,
			tags: ["harness"],
			agent: state.activeAgent?.row.id,
		});
	} catch {
		// Logging must never take the session down; sync surfaces missing entries.
	}
}

export function opendmoExtension(pi: ExtensionAPI): void {
	// --- The six tools -------------------------------------------------------
	const tools = createOpendmoToolDefinitions({
		layerDir: () => getOpendmoDir(),
		sandbox: () => {
			ensureContext();
			if (!state.sandbox) state.sandbox = createSandbox(getOpendmoDir());
			return state.sandbox;
		},
		employeeId: () => {
			const octx = ensureContext();
			if (!octx) throw new Error(state.initError ?? "open-dmo layer not initialized.");
			return octx.me.me.employee_id;
		},
		activeAgentId: () => {
			// Hydrate first — never depend on employeeId() having run earlier
			// in the same argument list.
			ensureContext();
			return state.activeAgent?.row.id;
		},
		kbLookup: (query, framework) => {
			ensureContext();
			if (!state.kb) state.kb = loadKb(getOpendmoDir());
			return lookup(state.kb, query, framework);
		},
		tasks: {
			create: ({ title, owner_employee_id, department_id, capability_id, refs, priority, due }) => {
				const octx = ensureContext();
				if (!octx || !state.activeAgent) throw new Error(state.initError ?? "open-dmo layer not initialized.");
				const task = createTask(octx.dir, {
					title,
					ownerEmployeeId: owner_employee_id,
					departmentId: department_id,
					capabilityId: capability_id,
					createdByEmployeeId: octx.me.me.employee_id,
					createdByAgentId: state.activeAgent.row.id,
					// Ids key on the HUMAN: agent actor strings repeat across laptops.
					idActor: octx.me.me.name,
					ts: new Date().toISOString(),
					refs,
					priority,
					due,
				});
				const owner = task.owner_employee_id ?? `backlog:${task.department_id}`;
				return `Created ${task.id} ("${task.title}") — ${task.state}, owner ${owner}.`;
			},
			update: ({ id, to, new_owner_employee_id }) => {
				const octx = ensureContext();
				if (!octx || !state.activeAgent) {
					throw new Error(state.initError ?? "open-dmo layer not initialized.");
				}
				const task = transitionTask(octx.dir, {
					id,
					to,
					actorEmployeeId: octx.me.me.employee_id,
					actorHuman: octx.me.me.name,
					actorAgentId: state.activeAgent.row.id,
					ts: new Date().toISOString(),
					newOwnerEmployeeId: new_owner_employee_id,
					viaAgentTool: true,
				});
				return `${task.id} → ${task.state}${new_owner_employee_id ? ` (owner: ${task.owner_employee_id})` : ""}.`;
			},
		},
	});
	// Write-ness comes from the definitions themselves — policy.ts never
	// learns tool names, so a future write tool registers with zero policy edits.
	const writeToolNames = new Set(tools.filter((tool) => tool.writes).map((tool) => tool.name));
	for (const tool of tools) {
		pi.registerTool(tool);
	}

	// --- Mode/tier gate + runtime caps ---------------------------------------
	pi.on("turn_start", () => {
		state.toolCallsThisTurn = 0;
	});

	pi.on("tool_call", async (event, ctx) => {
		const currentSessionId = ctx.sessionManager?.getSessionId();
		if (currentSessionId !== undefined && state.sessionId !== undefined && state.sessionId !== currentSessionId) {
			resetSessionApprovals(currentSessionId);
		} else if (state.sessionId === undefined && currentSessionId !== undefined) {
			state.sessionId = currentSessionId;
		}
		state.toolCallsThisTurn += 1;
		if (state.toolCallsThisTurn > MAX_TOOL_ITERATIONS_PER_TURN) {
			return { block: true, reason: `Iteration cap reached (${MAX_TOOL_ITERATIONS_PER_TURN} tool calls per turn).` };
		}

		const errorStreak = state.consecutiveErrors.get(event.toolName) ?? 0;
		if (errorStreak >= 2) {
			return {
				block: true,
				reason: `${event.toolName} failed twice in a row — stopping. Tell the human what you were trying to do.`,
			};
		}

		// Policy is safety state: re-read at every gate so a synced policy
		// edit takes effect immediately, not at the next session. An
		// unreadable policy blocks rather than silently reverting to defaults.
		try {
			state.officePolicy = loadOfficePolicy(getOpendmoDir());
		} catch (error) {
			return {
				block: true,
				reason: `policy.yaml is unreadable — fix it on the hub before acting. ${error instanceof Error ? error.message : String(error)}`,
			};
		}

		const decision = needsConfirmation({
			toolName: event.toolName,
			mode: state.mode,
			tier: currentTier(),
			seenActionTypes: state.seenActionTypes,
			write: writeToolNames.has(event.toolName),
			destructive: isDestructive(event.toolName),
			officePolicy: state.officePolicy,
		});

		if (!decision.allow) {
			return { block: true, reason: decision.reason };
		}
		if (decision.confirm) {
			// The office's destructive additions ride the envelope too — same
			// union needsConfirmation just evaluated.
			const destructiveForGate =
				isDestructive(event.toolName) ||
				(state.officePolicy?.destructive_actions?.includes(event.toolName) ?? false);
			const approved = await confirmWithHuman(ctx, event.toolName, decision, destructiveForGate, event.input);
			if (!approved) {
				return {
					block: true,
					reason: `The human declined ${event.toolName}${ctx.hasUI ? "" : " (no interactive UI to confirm in this mode)"}.`,
				};
			}
			if (decision.remember) {
				state.seenActionTypes.add(decision.remember);
			}
		}
	});

	pi.on("tool_result", (event) => {
		const isError = event.isError === true;
		const streak = state.consecutiveErrors.get(event.toolName) ?? 0;
		state.consecutiveErrors.set(event.toolName, isError ? streak + 1 : 0);
		logExecutedTool(event.toolName, isError);
	});

	// --- Mode + office commands -----------------------------------------------
	const modeStatus = () => {
		if (state.mode !== "act") return "ask";
		const resolved = currentResolvedTier();
		return `act · ${resolved.tier}${resolved.clamped ? " (policy ceiling)" : ""}`;
	};

	// Mode is baked into the system prompt, so every switch needs a reload.
	async function applyMode(mode: Mode, ctx: ExtensionContext & { reload(): Promise<void> }): Promise<void> {
		state.mode = mode;
		await ctx.reload();
		ctx.ui.setStatus("mode", modeStatus());
		ctx.ui.notify(
			mode === "ask"
				? "Mode: /ask (read-only)."
				: `Mode: /act — tier "${currentTier()}". Destructive actions always confirm.`,
			"info",
		);
	}

	// Fires on startup, session switches (new/resume/fork), and reload (which clears footer statuses).
	// Approvals are session-scoped: reset on every new/resumed/forked conversation, keep on same-session reload.
	pi.on("session_start", (event, ctx) => {
		const nextSessionId = ctx.sessionManager.getSessionId();
		if (event.reason !== "reload" || (state.sessionId !== undefined && state.sessionId !== nextSessionId)) {
			resetSessionApprovals(nextSessionId);
		} else {
			state.sessionId = nextSessionId;
		}
		ctx.ui.setStatus("mode", modeStatus());
	});

	pi.registerCommand("ask", {
		description: "Switch to /ask (read-only) mode",
		handler: async (_args, ctx) => applyMode("ask", ctx),
	});

	pi.registerCommand("act", {
		description: "Opt into /act mode (write tools, tier-gated)",
		handler: async (_args, ctx) => applyMode("act", ctx),
	});

	pi.registerShortcut("shift+tab", {
		description: "Toggle ask/act mode",
		handler: async (ctx) => applyMode(state.mode === "ask" ? "act" : "ask", ctx),
	});

	// The Board surfaces are one-liners into board.ts: load fresh deps every
	// render (tasks change under the session), render, notify the string.
	const withContext = (ctx: ExtensionContext, render: (octx: OpendmoContext) => string): void => {
		const octx = ensureContext();
		if (!octx) {
			ctx.ui.notify(state.initError ?? "open-dmo layer not initialized — run `opendmo employee create`.", "error");
			return;
		}
		try {
			ctx.ui.notify(render(octx), "info");
		} catch (error) {
			ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
		}
	};
	const boardFor = (octx: OpendmoContext, filter?: BoardFilter) =>
		renderBoardView(loadBoardDeps(octx.dir), octx.me.me.employee_id, { filter, color: true });

	pi.registerCommand("board", {
		description:
			"The office Board — interactive kanban; filters render text (mine, upstream, downstream, blocked, approvals)",
		handler: async (args, ctx) => {
			const word = args.trim();
			// Filters and non-TUI surfaces keep the text board; the bare /board
			// in a terminal opens the kanban.
			if (word !== "" || ctx.mode !== "tui" || !ctx.hasUI) {
				withContext(ctx, (octx) => boardFor(octx, word === "" ? undefined : (word as BoardFilter)));
				return;
			}
			const octx = ensureContext();
			if (!octx) {
				ctx.ui.notify(
					state.initError ?? "open-dmo layer not initialized — run `opendmo employee create`.",
					"error",
				);
				return;
			}
			const employeeId = octx.me.me.employee_id;
			const actor: ActorContext = { layerDir: octx.dir, employeeId, humanName: octx.me.me.name };
			await ctx.ui.custom<void>((_tui, _theme, _keybindings, done) => {
				return new KanbanBoardComponent(
					{
						load: () => buildKanban(loadBoardDeps(octx.dir), employeeId),
						// Both actions run the SAME validated engine paths the slash
						// commands use — the kanban never writes tasks/ itself.
						move: (taskId, to) => moveTask(actor, taskId, to),
						take: (taskId) => takeTask(actor, taskId),
						close: () => done(undefined),
					},
					`Board — ${octx.me.me.name} (${employeeId})`,
				);
			});
		},
	});

	pi.registerCommand("pending", {
		description: "Everything needing your action (your moves, approvals, handoffs)",
		handler: async (_args, ctx) => {
			withContext(ctx, (octx) => renderPending(loadBoardDeps(octx.dir), octx.me.me.employee_id, { color: true }));
		},
	});

	pi.registerCommand("approvals", {
		description: "Human approvals waiting on your authority",
		handler: async (_args, ctx) => {
			withContext(ctx, (octx) => boardFor(octx, "approvals"));
		},
	});

	// --- Office + task commands (thin over commands.ts) ----------------------
	const actorOf = (octx: OpendmoContext): ActorContext => ({
		layerDir: octx.dir,
		employeeId: octx.me.me.employee_id,
		humanName: octx.me.me.name,
	});

	pi.registerCommand("office", {
		description: "Office structure: departments, managers, employee/agent/asset counts",
		handler: async (_args, ctx) => withContext(ctx, (octx) => renderOffice(octx.dir)),
	});

	pi.registerCommand("assign", {
		description: "/assign <task> employee:<id> [--department <id>] [--capability <id>]",
		handler: async (args, ctx) =>
			withContext(ctx, (octx) => {
				const p = parseCommandArgs(args);
				const employee = requireArg(
					p.employee,
					"/assign <task> employee:<id> [--department <id>] [--capability <id>]",
				);
				return assignTask(actorOf(octx), requireArg(p.task, "/assign needs a task id"), employee, {
					departmentId: p.department,
					capabilityId: p.capability,
				});
			}),
	});

	pi.registerCommand("take", {
		description: "/take <task> — self-assign a task from your department's backlog",
		handler: async (args, ctx) =>
			withContext(ctx, (octx) => takeTask(actorOf(octx), requireArg(parseCommandArgs(args).task, "/take <task>"))),
	});

	pi.registerCommand("handoff", {
		description: "/handoff <task> employee:<id> --department <id> --capability <id>",
		handler: async (args, ctx) =>
			withContext(ctx, (octx) => {
				const p = parseCommandArgs(args);
				const usage = "/handoff <task> employee:<id> --department <id> --capability <id>";
				return handoffTask(
					actorOf(octx),
					requireArg(p.task, usage),
					requireArg(p.employee, usage),
					requireArg(p.department, usage),
					requireArg(p.capability, usage),
				);
			}),
	});

	pi.registerCommand("review", {
		description: "/review <task> — submit a task into its review state",
		handler: async (args, ctx) =>
			withContext(ctx, (octx) =>
				reviewTask(actorOf(octx), requireArg(parseCommandArgs(args).task, "/review <task>")),
			),
	});

	pi.registerCommand("done", {
		description: "/done <task> — move a task into its terminal state (authority + joiner gates apply)",
		handler: async (args, ctx) =>
			withContext(ctx, (octx) => markDone(actorOf(octx), requireArg(parseCommandArgs(args).task, "/done <task>"))),
	});

	pi.registerCommand("move", {
		description: "/move <task> <state> — the general transition (any workflow state)",
		handler: async (args, ctx) =>
			withContext(ctx, (octx) => {
				const p = parseCommandArgs(args);
				return moveTask(
					actorOf(octx),
					requireArg(p.task, "/move <task> <state>"),
					requireArg(p.state, "/move <task> <state>"),
				);
			}),
	});

	pi.registerCommand("sign", {
		description: "Sign the current version of a deliverable: /sign <deliverable-id>",
		handler: async (args, ctx) => {
			const octx = ensureContext();
			if (!octx) {
				ctx.ui.notify(
					state.initError ?? "open-dmo layer not initialized — run `opendmo employee create`.",
					"error",
				);
				return;
			}
			const id = args.trim();
			if (!id) {
				ctx.ui.notify("Usage: /sign <deliverable-id> (e.g. /sign governance-policy)", "info");
				return;
			}
			try {
				const { signDeliverable } = await import("./deliverables.ts");
				const result = signDeliverable(octx.dir, {
					deliverable: id,
					signedBy: octx.me.me.name,
					// P1 bridge: approver chains match capability ids (re-pointed in P2).
					signerRoles: octx.office.agentsByEmployee(octx.me.me.employee_id).map((row) => row.capability_id),
				});
				ctx.ui.notify(
					`Signed ${id} v${result.version} as ${octx.me.me.name}.${result.preservedEdit ? " Your direct edit was preserved as the signed version." : ""}`,
					"info",
				);
			} catch (error) {
				ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
			}
		},
	});

	pi.registerCommand("switch", {
		description: "Switch among YOUR computed agents (employee + capability + department)",
		handler: async (args, ctx) => {
			const octx = ensureContext();
			if (!octx) {
				ctx.ui.notify(
					state.initError ?? "open-dmo layer not initialized — run `opendmo employee create`.",
					"error",
				);
				return;
			}
			const target = args.trim();
			if (!target) {
				ctx.ui.notify(switchStatus(octx.dir, octx.me.me.employee_id, state.activeAgent?.row.id), "info");
				return;
			}
			try {
				// commands.ts validates against computed agents AND persists to me.md;
				// the session then re-pairs from the returned row and reloads the prompt.
				const row = switchAgent(octx.dir, octx.me.me.employee_id, target);
				const found = toActiveAgent(octx, octx.office.agentsByEmployee(octx.me.me.employee_id), row.id);
				if (found) state.activeAgent = found;
				octx.activeAgentId = row.id;
				await ctx.reload();
				ctx.ui.notify(`Paired with ${row.id} (${found?.capability.display_name ?? row.capability_id}).`, "info");
			} catch (error) {
				ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
			}
		},
	});
}

/** Parse a slash-command arg string: positional task/state + employee:<id> + --department/--capability flags. */
function parseCommandArgs(args: string): {
	task?: string;
	state?: string;
	employee?: string;
	department?: string;
	capability?: string;
} {
	const tokens = args.trim().split(/\s+/).filter(Boolean);
	const positional: string[] = [];
	const result: { task?: string; state?: string; employee?: string; department?: string; capability?: string } = {};
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i];
		if (token.startsWith("employee:")) result.employee = token.slice("employee:".length);
		else if (token === "--department") result.department = tokens[++i];
		else if (token === "--capability") result.capability = tokens[++i];
		else positional.push(token);
	}
	result.task = positional[0];
	result.state = positional[1];
	return result;
}

function requireArg(value: string | undefined, usage: string): string {
	if (!value) throw new Error(`Usage: ${usage}`);
	return value;
}

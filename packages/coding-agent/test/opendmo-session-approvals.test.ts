import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ExtensionAPI, ExtensionContext, SessionStartEvent, ToolCallEvent } from "../src/core/extensions/types.ts";
import { opendmoExtension } from "../src/opendmo/extension.ts";
import { scaffoldOfficeV2 } from "./opendmo-fixtures.ts";

let root: string;
let layerDir: string;
let savedHome: string | undefined;
let savedUserProfile: string | undefined;
let savedMode: string | undefined;
let savedAutoApprove: string | undefined;

type ToolCallHandler = (
	event: ToolCallEvent,
	ctx: ExtensionContext,
) => Promise<{ block?: boolean; reason?: string } | undefined>;
type SessionStartHandler = (event: SessionStartEvent, ctx: ExtensionContext) => Promise<void> | void;
type CommandHandler = (args: string, ctx: ExtensionContext & { reload(): Promise<void> }) => Promise<void>;

function mountExtension() {
	const handlers = new Map<string, Array<(...args: never[]) => unknown>>();
	const commands = new Map<string, CommandHandler>();
	const pi = {
		registerTool: () => {},
		registerCommand: (name: string, options: { handler: CommandHandler }) => {
			commands.set(name, options.handler);
		},
		registerShortcut: () => {},
		on: (event: string, handler: (...args: never[]) => unknown) => {
			const list = handlers.get(event) ?? [];
			list.push(handler);
			handlers.set(event, list);
		},
	} as unknown as ExtensionAPI;

	opendmoExtension(pi);

	const emitSessionStart = async (event: SessionStartEvent, ctx: ExtensionContext) => {
		for (const handler of (handlers.get("session_start") ?? []) as SessionStartHandler[]) {
			await handler(event, ctx);
		}
	};

	const emitToolCall = async (event: ToolCallEvent, ctx: ExtensionContext) => {
		for (const handler of (handlers.get("tool_call") ?? []) as ToolCallHandler[]) {
			const result = await handler(event, ctx);
			if (result?.block) return result;
		}
		return undefined;
	};

	const runCommand = async (name: string, args: string, ctx: ExtensionContext) => {
		const handler = commands.get(name);
		if (!handler) throw new Error(`missing command ${name}`);
		await handler(args, {
			...ctx,
			reload: async () => {
				await emitSessionStart({ type: "session_start", reason: "reload" }, ctx);
			},
		} as ExtensionContext & { reload(): Promise<void> });
	};

	return { emitSessionStart, emitToolCall, runCommand };
}

function createContext(sessionId: string, onConfirm: () => boolean): ExtensionContext {
	return {
		hasUI: true,
		ui: {
			confirm: async () => onConfirm(),
			setStatus: () => {},
			notify: () => {},
		},
		sessionManager: {
			getSessionId: () => sessionId,
		},
	} as unknown as ExtensionContext;
}

beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "opendmo-session-approvals-"));
	layerDir = scaffoldOfficeV2(join(root, ".open-dmo"), {
		employeeId: "sara",
		activeAgentId: "sara.strategy.cdo",
		name: "Sara Alharbi",
	});
	savedHome = process.env.HOME;
	savedUserProfile = process.env.USERPROFILE;
	savedMode = process.env.OPENDMO_MODE;
	savedAutoApprove = process.env.OPENDMO_AUTO_APPROVE;
	process.env.HOME = root;
	process.env.USERPROFILE = root;
	process.env.OPENDMO_MODE = "act";
	delete process.env.OPENDMO_AUTO_APPROVE;
});

afterAll(() => {
	if (savedHome === undefined) delete process.env.HOME;
	else process.env.HOME = savedHome;
	if (savedUserProfile === undefined) delete process.env.USERPROFILE;
	else process.env.USERPROFILE = savedUserProfile;
	if (savedMode === undefined) delete process.env.OPENDMO_MODE;
	else process.env.OPENDMO_MODE = savedMode;
	if (savedAutoApprove === undefined) delete process.env.OPENDMO_AUTO_APPROVE;
	else process.env.OPENDMO_AUTO_APPROVE = savedAutoApprove;
	rmSync(root, { recursive: true, force: true });
});

describe("opendmoExtension session-scoped write approvals", () => {
	it("preserves balanced approvals on reload of the same conversation, and resets them on new, resume, and fork", async () => {
		writeFileSync(join(layerDir, "system", "policy.yaml"), 'tier_floor:\n  "*": balanced\n');
		const { emitSessionStart, emitToolCall, runCommand } = mountExtension();

		let confirmCalls = 0;
		const makeCtx = (sessionId: string) =>
			createContext(sessionId, () => {
				confirmCalls += 1;
				return true;
			});

		const writeEvent: ToolCallEvent = {
			type: "tool_call",
			toolCallId: "tc-1",
			toolName: "filesystem.write",
			input: { path: "scratch/out.md", content: "hello" },
		};

		const ctxA = makeCtx("session-a");
		await emitSessionStart({ type: "session_start", reason: "startup" }, ctxA);
		await runCommand("act", "", ctxA);
		expect(await emitToolCall(writeEvent, ctxA)).toBeUndefined();
		expect(confirmCalls).toBe(1);

		// Second write in session A proceeds without re-confirming.
		expect(await emitToolCall(writeEvent, ctxA)).toBeUndefined();
		expect(confirmCalls).toBe(1);

		// Ordinary reload of the SAME session preserves the approval.
		await emitSessionStart({ type: "session_start", reason: "reload" }, ctxA);
		expect(await emitToolCall(writeEvent, ctxA)).toBeUndefined();
		expect(confirmCalls).toBe(1);

		// Switching to a NEW conversation resets approvals.
		const ctxNew = makeCtx("session-b");
		await emitSessionStart({ type: "session_start", reason: "new" }, ctxNew);
		expect(await emitToolCall(writeEvent, ctxNew)).toBeUndefined();
		expect(confirmCalls).toBe(2);

		// RESUMING another conversation resets approvals.
		const ctxResume = makeCtx("session-c");
		await emitSessionStart({ type: "session_start", reason: "resume" }, ctxResume);
		expect(await emitToolCall(writeEvent, ctxResume)).toBeUndefined();
		expect(confirmCalls).toBe(3);

		// FORKING into a branched conversation resets approvals.
		const ctxFork = makeCtx("session-d");
		await emitSessionStart({ type: "session_start", reason: "fork" }, ctxFork);
		expect(await emitToolCall(writeEvent, ctxFork)).toBeUndefined();
		expect(confirmCalls).toBe(4);
	});

	it("resets autonomous handshake across new, resume, and fork while preserving it across same-session reload", async () => {
		writeFileSync(join(layerDir, "system", "policy.yaml"), 'tier_floor:\n  "*": autonomous\n');
		const { emitSessionStart, emitToolCall, runCommand } = mountExtension();

		let confirmCalls = 0;
		const makeCtx = (sessionId: string) =>
			createContext(sessionId, () => {
				confirmCalls += 1;
				return true;
			});

		const writeEvent: ToolCallEvent = {
			type: "tool_call",
			toolCallId: "tc-2",
			toolName: "filesystem.write",
			input: { path: "scratch/out.md", content: "hello" },
		};

		const ctxA = makeCtx("auto-session-a");
		await emitSessionStart({ type: "session_start", reason: "startup" }, ctxA);
		await runCommand("act", "", ctxA);
		expect(await emitToolCall(writeEvent, ctxA)).toBeUndefined();
		expect(confirmCalls).toBe(1);

		// Reload of the same conversation keeps the handshake.
		await emitSessionStart({ type: "session_start", reason: "reload" }, ctxA);
		expect(await emitToolCall(writeEvent, ctxA)).toBeUndefined();
		expect(confirmCalls).toBe(1);

		// New conversation resets handshake.
		const ctxNew = makeCtx("auto-session-new");
		await emitSessionStart({ type: "session_start", reason: "new" }, ctxNew);
		expect(await emitToolCall(writeEvent, ctxNew)).toBeUndefined();
		expect(confirmCalls).toBe(2);

		// Resume resets handshake.
		const ctxResume = makeCtx("auto-session-resume");
		await emitSessionStart({ type: "session_start", reason: "resume" }, ctxResume);
		expect(await emitToolCall(writeEvent, ctxResume)).toBeUndefined();
		expect(confirmCalls).toBe(3);

		// Fork resets handshake.
		const ctxFork = makeCtx("auto-session-fork");
		await emitSessionStart({ type: "session_start", reason: "fork" }, ctxFork);
		expect(await emitToolCall(writeEvent, ctxFork)).toBeUndefined();
		expect(confirmCalls).toBe(4);
	});
});

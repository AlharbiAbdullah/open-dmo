import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { SessionManager } from "../src/main/session-manager.ts";
import type { ServerFrame } from "../src/shared/protocol.ts";

/**
 * The session bridge against the stub engine (a real spawned process over
 * real stdio JSONL): frame conversion, streaming order, dialog passthrough
 * with envelope parsing, idempotent answers, child-death status frames, the
 * dead-child send guard, and the pid ledger + orphan sweep.
 */

const STUB = join(import.meta.dirname, "fixtures", "stub-engine.mjs");
const stubTarget = { command: process.execPath, args: [STUB, "--mode", "rpc"] };

const managers: SessionManager[] = [];

function makeManager(dataDir = mkdtempSync(join(tmpdir(), "opendmo-desktop-test-"))): {
	manager: SessionManager;
	frames: ServerFrame[];
	dataDir: string;
} {
	const manager = new SessionManager({ dataDir, spawnTarget: stubTarget });
	managers.push(manager);
	const frames: ServerFrame[] = [];
	manager.setSink({ send: (frame) => frames.push(frame) });
	return { manager, frames, dataDir };
}

afterEach(() => {
	for (const manager of managers.splice(0)) manager.shutdown();
});

function framesOf(frames: ServerFrame[], type: ServerFrame["type"]): ServerFrame[] {
	return frames.filter((frame) => frame.type === type);
}

async function until(predicate: () => boolean, ms = 5000): Promise<void> {
	const start = Date.now();
	while (!predicate()) {
		if (Date.now() - start > ms) throw new Error("condition never became true");
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
}

test("open resolves the engine session id and streams events in order", async () => {
	const { manager, frames } = makeManager();
	const { sessionId } = await manager.ensure();
	expect(sessionId).toBe("stub-session-1");
	expect(framesOf(frames, "session_status").at(-1)).toMatchObject({ state: "ready", sessionId });

	expect(manager.rpc(sessionId, { type: "prompt", message: "hello" })).toBe(true);
	await until(() =>
		frames.some((frame) => frame.type === "event" && (frame.payload as { type?: string }).type === "agent_end"),
	);
	const eventTypes = framesOf(frames, "event").map((frame) => (frame as { payload: { type?: string } }).payload.type);
	expect(eventTypes).toEqual(["agent_start", "message_update", "message_update", "agent_end"]);
});

test("confirm requests become dialog frames with parsed envelope meta; answers are idempotent", async () => {
	const { manager, frames } = makeManager();
	const { sessionId } = await manager.ensure();
	manager.rpc(sessionId, { type: "prompt", message: "confirm-me" });
	await until(() => framesOf(frames, "dialog").length > 0);
	const dialog = framesOf(frames, "dialog")[0] as ServerFrame & { type: "dialog" };
	expect(dialog.payload).toMatchObject({ id: "dlg-1", method: "confirm", title: "Allow filesystem.write?" });
	expect(dialog.meta).toMatchObject({
		reasonCode: "write:filesystem",
		destructive: false,
		prose: "write a draft",
	});

	expect(manager.answerDialog(sessionId, { id: "dlg-1", confirmed: true })).toBe(true);
	await until(() => framesOf(frames, "dialog_resolved").length > 0);
	expect(framesOf(frames, "dialog_resolved")[0]).toMatchObject({ id: "dlg-1", outcome: "answered", allowed: true });

	// A duplicate answer is a no-op (idempotent), not a second resolution.
	manager.answerDialog(sessionId, { id: "dlg-1", confirmed: false });
	await new Promise((resolve) => setTimeout(resolve, 100));
	expect(framesOf(frames, "dialog_resolved")).toHaveLength(1);
});

test("a reopened session replays its pending dialogs (renderer reload safety)", async () => {
	const { manager, frames } = makeManager();
	const { sessionId } = await manager.ensure();
	manager.rpc(sessionId, { type: "prompt", message: "confirm-me" });
	await until(() => framesOf(frames, "dialog").length > 0);

	// Same live session re-opened (what a reloaded renderer does): the SAME
	// card replays — not merely "another dialog appeared".
	await manager.ensure(sessionId);
	const dialogs = framesOf(frames, "dialog") as Array<ServerFrame & { type: "dialog" }>;
	expect(dialogs.length).toBeGreaterThanOrEqual(2);
	expect(dialogs.at(-1)?.payload.id).toBe("dlg-1");
	expect(dialogs.at(-1)?.meta).toEqual(dialogs[0].meta);
});

test("child death emits an exited status and send() reports failure after it", async () => {
	const { manager, frames } = makeManager();
	const { sessionId } = await manager.ensure();
	manager.rpc(sessionId, { type: "prompt", message: "die-now" });
	await until(() =>
		framesOf(frames, "session_status").some((frame) => (frame as { state?: string }).state === "exited"),
	);
	expect(manager.rpc(sessionId, { type: "prompt", message: "anyone there?" })).toBe(false);
	expect(manager.answerDialog(sessionId, { id: "x", confirmed: true })).toBe(false);
});

test("list() merges disk sessions (the TUI's store) with live children", async () => {
	// Point the engine's agent dir at a fixture so the REAL home stays out of
	// unit tests. getSessionsDir() honors OPENDMO_CODING_AGENT_DIR.
	const agentDir = mkdtempSync(join(tmpdir(), "opendmo-desktop-agent-"));
	const sessionsDir = join(agentDir, "sessions", "-home-employee-cwd");
	const previous = process.env.OPENDMO_CODING_AGENT_DIR;
	process.env.OPENDMO_CODING_AGENT_DIR = agentDir;
	try {
		const { manager } = makeManager();
		mkdirSync(sessionsDir, { recursive: true });
		writeFileSync(join(sessionsDir, "20260718T010101_tui-session-9.jsonl"), "{}\n");
		await manager.ensure();
		const list = manager.list();
		expect(list.find((row) => row.sessionId === "tui-session-9")).toMatchObject({ live: false });
		expect(list.find((row) => row.sessionId === "stub-session-1")).toMatchObject({ live: true });
	} finally {
		if (previous === undefined) delete process.env.OPENDMO_CODING_AGENT_DIR;
		else process.env.OPENDMO_CODING_AGENT_DIR = previous;
	}
});

test("pid ledger is written and the boot sweep never signals unrelated pids", async () => {
	const { manager, dataDir } = makeManager();
	await manager.ensure();
	const ledger = JSON.parse(readFileSync(join(dataDir, "children.json"), "utf8")) as { pids: number[] };
	expect(ledger.pids).toHaveLength(1);

	// A ledger pointing at THIS test process must not get signalled: the
	// PID-reuse guard only kills processes that look like agent children.
	writeFileSync(join(dataDir, "children.json"), JSON.stringify({ pids: [process.pid] }));
	makeManager(dataDir);
	// The sweep rewrites the ledger synchronously in the constructor, but a
	// slow CI box gets a real wait, not a fixed sleep.
	await until(() => {
		const cleared = JSON.parse(readFileSync(join(dataDir, "children.json"), "utf8")) as { pids: number[] };
		return cleared.pids.length === 0;
	});
	// Still alive (a SIGTERM would have killed the vitest worker).
	expect(process.pid).toBeGreaterThan(0);
});

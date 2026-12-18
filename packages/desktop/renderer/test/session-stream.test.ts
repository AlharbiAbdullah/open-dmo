import { beforeAll, expect, test } from "vitest";
import { useSession } from "../src/stores/session.ts";
import { useToasts } from "../src/ui/toast-store.ts";
import { type FakeTransport, flush, installFakeTransport } from "./helpers.ts";

/**
 * Drives the session store over the FakeTransport: snapshot hydration on
 * open, streaming updates, snapshot fidelity for tools and string-content
 * prompts, notify frames, the abort command, the agent_end unflushed-token
 * merge, and the send guards (no optimistic state for frames that never left).
 */

const SID = "desk-4157-1";

function slice() {
	const state = useSession.getState();
	const active = state.sessions[SID];
	if (!active) throw new Error("no active slice");
	return active;
}

/** rAF-coalesced live updates land on the next frame, not the microtask queue. */
async function nextFrame(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 30));
}

function eventFrame(payload: Record<string, unknown>) {
	return { type: "event", sessionId: SID, payload } as const;
}

let fake: FakeTransport;

beforeAll(async () => {
	fake = installFakeTransport({
		"session.open": () => ({ sessionId: SID }),
		sessions: () => ({ items: [{ sessionId: SID, live: true, pendingDialogCount: 0 }] }),
	});
	await useSession.getState().start();
	await flush();
});

test("opening a session requests the transcript snapshot", () => {
	expect(fake.invoked[0]).toMatchObject({ verb: "session.open" });
	expect(fake.sent[0]).toMatchObject({
		type: "rpc",
		sessionId: SID,
		payload: { id: "desktop-snapshot", type: "get_messages" },
	});
});

test("snapshot rebuild keeps string prompts, assistant text, and tool results", async () => {
	fake.emit({
		type: "rpc_response",
		sessionId: SID,
		payload: {
			id: "desktop-snapshot",
			type: "response",
			command: "get_messages",
			success: true,
			data: {
				messages: [
					{ role: "user", content: "اعرض لوحتي", timestamp: 1 },
					{
						role: "assistant",
						content: [
							{ type: "text", text: "سأعرض اللوحة الآن." },
							{ type: "toolCall", id: "tc-1", name: "board.show", arguments: { view: "mine" } },
						],
						timestamp: 2,
					},
					{
						role: "toolResult",
						toolCallId: "tc-1",
						toolName: "board.show",
						content: [{ type: "text", text: "3 tasks" }],
						isError: false,
						timestamp: 3,
					},
				],
			},
		},
	});
	await flush();
	const items = slice().items;
	expect(items).toHaveLength(3);
	expect(items[0]).toMatchObject({ kind: "user", text: "اعرض لوحتي" });
	expect(items[1]).toMatchObject({ kind: "assistant", text: "سأعرض اللوحة الآن." });
	expect(items[2]).toMatchObject({
		kind: "tool",
		key: "tc-1",
		toolName: "board.show",
		status: "ok",
		resultText: "3 tasks",
	});
});

test("assistant text grows incrementally on message_update, before message_end", async () => {
	fake.emit(eventFrame({ type: "agent_start" }));
	fake.emit(eventFrame({ type: "message_start", message: { role: "assistant", content: [], timestamp: 4 } }));
	fake.emit(
		eventFrame({
			type: "message_update",
			message: { role: "assistant", content: [{ type: "text", text: "مرح" }], timestamp: 4 },
		}),
	);
	await nextFrame();
	expect(slice().live).toMatchObject({ text: "مرح" });
	expect(slice().streaming).toBe(true);
	fake.emit(
		eventFrame({
			type: "message_update",
			message: { role: "assistant", content: [{ type: "text", text: "مرحبًا" }], timestamp: 4 },
		}),
	);
	fake.emit(
		eventFrame({
			type: "message_end",
			message: { role: "assistant", content: [{ type: "text", text: "مرحبًا" }], timestamp: 4 },
		}),
	);
	fake.emit(eventFrame({ type: "agent_end" }));
	await flush();
	const last = slice().items.at(-1);
	expect(last).toMatchObject({ kind: "assistant", text: "مرحبًا" });
	expect(slice().live).toBeUndefined();
	expect(slice().streaming).toBe(false);
});

test("agent_end merges the last unflushed token batch (abort keeps tail text)", async () => {
	fake.emit(eventFrame({ type: "agent_start" }));
	fake.emit(eventFrame({ type: "message_start", message: { role: "assistant", content: [], timestamp: 5 } }));
	fake.emit(
		eventFrame({
			type: "message_update",
			message: { role: "assistant", content: [{ type: "text", text: "جزء أول" }], timestamp: 5 },
		}),
	);
	await nextFrame();
	// The tail lands right before the abort — never flushed to the slice.
	fake.emit(
		eventFrame({
			type: "message_update",
			message: { role: "assistant", content: [{ type: "text", text: "جزء أول ثم الذيل" }], timestamp: 5 },
		}),
	);
	fake.emit(eventFrame({ type: "agent_end" }));
	await flush();
	const last = slice().items.at(-1);
	expect(last).toMatchObject({ kind: "assistant", text: "جزء أول ثم الذيل" });
	expect(slice().streaming).toBe(false);
});

test("tool execution streams partial output and settles with the result", async () => {
	fake.emit(eventFrame({ type: "tool_execution_start", toolCallId: "tc-2", toolName: "activity.read", args: {} }));
	fake.emit(
		eventFrame({
			type: "tool_execution_update",
			toolCallId: "tc-2",
			partialResult: { content: [{ type: "text", text: "reading…" }] },
		}),
	);
	await flush();
	let tool = slice().items.find((item) => item.kind === "tool" && item.key === "tc-2");
	expect(tool).toMatchObject({ status: "running", resultText: "reading…" });
	fake.emit(
		eventFrame({
			type: "tool_execution_end",
			toolCallId: "tc-2",
			result: { content: [{ type: "text", text: "12 entries" }] },
			isError: false,
		}),
	);
	await flush();
	tool = slice().items.find((item) => item.kind === "tool" && item.key === "tc-2");
	expect(tool).toMatchObject({ status: "ok", resultText: "12 entries" });
});

test("notify dialog frames land as system rows", async () => {
	fake.emit({
		type: "dialog",
		sessionId: SID,
		payload: { id: "n-1", method: "notify", message: "policy.yaml unreadable", notifyType: "warning" },
	});
	await flush();
	const lastRow = slice().items.at(-1);
	expect(lastRow).toMatchObject({ kind: "system", text: "policy.yaml unreadable", tone: "warning" });
});

test("sendPrompt appends the user row only when the frame left", () => {
	const before = slice().items.length;
	expect(useSession.getState().sendPrompt("مرحبًا")).toBe(true);
	expect(slice().items.length).toBe(before + 1);
	expect(fake.sent.at(-1)).toMatchObject({
		type: "rpc",
		sessionId: SID,
		payload: { type: "prompt", message: "مرحبًا" },
	});

	// Dead child: nothing leaves, nothing is faked, the composer keeps the draft.
	fake.sendResult = false;
	const countBefore = slice().items.length;
	const toastsBefore = useToasts.getState().toasts.length;
	expect(useSession.getState().sendPrompt("ضائعة")).toBe(false);
	expect(slice().items.length).toBe(countBefore);
	// The DELTA is the assertion — a stale toast from an earlier test cannot
	// satisfy it — and the text is the localized not-sent message.
	const toasts = useToasts.getState().toasts;
	expect(toasts.length).toBe(toastsBefore + 1);
	expect(toasts.at(-1)?.text.length).toBeGreaterThan(0);
	fake.sendResult = true;
});

test("setMode marks modePending only when the frame left", () => {
	fake.sendResult = false;
	useSession.getState().setMode("act");
	expect(slice().modePending).toBe(false);
	fake.sendResult = true;
	useSession.getState().setMode("act");
	expect(slice().modePending).toBe(true);
	expect(fake.sent.at(-1)).toMatchObject({
		type: "rpc",
		sessionId: SID,
		payload: { type: "prompt", message: "/act" },
	});
});

test("stop() sends abort for the active session", () => {
	useSession.getState().stop();
	const last = fake.sent.at(-1);
	expect(last).toMatchObject({ type: "rpc", sessionId: SID, payload: { type: "abort" } });
});

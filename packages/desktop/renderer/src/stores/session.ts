import { create } from "zustand";
import { api, transport } from "../api/transport.ts";
import { getMessages } from "../i18n/index.ts";
import type { ServerFrame, SessionSummaryDto } from "../protocol.ts";
import { useToasts } from "../ui/toast-store.ts";
import { usePrefs } from "./prefs.ts";

/**
 * The chat session store, keyed by sessionId. Each slice splits `items`
 * (completed rows, referentially stable during a stream) from `live` (the
 * one streaming assistant message), so token floods rerender a single leaf
 * component, coalesced to animation frames. Frames arrive over the shell
 * transport (same-process IPC — no reconnect, no replay machinery).
 */

export type TranscriptItem =
	| { kind: "user"; key: string; text: string; ts?: number }
	| { kind: "assistant"; key: string; text: string; ts?: number }
	| {
			kind: "tool";
			key: string;
			toolName: string;
			args?: Record<string, unknown>;
			status: "running" | "ok" | "error";
			resultText?: string;
			startTs?: number;
			endTs?: number;
	  }
	| { kind: "dialogRecord"; key: string; toolName?: string; outcome: "allowed" | "denied" | "expired"; ts?: number }
	| { kind: "system"; key: string; text: string; tone: "info" | "warning" | "error"; ts?: number };

export interface LiveMessage {
	key: string;
	text: string;
	ts?: number;
}

export interface SessionSlice {
	items: TranscriptItem[];
	live?: LiveMessage;
	streaming: boolean;
	/** Client receipt time of agent_start — drives the elapsed clock. */
	startedAt?: number;
	/** The extension's mode status line ("ask" | "act · balanced …"). */
	modeStatus: string;
	/** True between sending /ask · /act and the setStatus:mode confirmation. */
	modePending: boolean;
	/** Steer messages queued behind the current step (queue_update). */
	steerQueue: string[];
	error?: string;
}

interface SessionState {
	sessions: Record<string, SessionSlice>;
	activeSessionId?: string;
	sessionList: SessionSummaryDto[];
	starting: boolean;
	start(): Promise<void>;
	newConversation(): Promise<void>;
	switchTo(sessionId: string): Promise<void>;
	syncSessions(): Promise<void>;
	/** Returns false when the frame did not leave — the composer keeps the draft. */
	sendPrompt(text: string): boolean;
	stop(): void;
	setMode(mode: "ask" | "act"): void;
	addDialogRecord(sessionId: string, record: { toolName?: string; outcome: "allowed" | "denied" | "expired" }): void;
}

let wired = false;
let counter = 0;

const SNAPSHOT_ID = "desktop-snapshot";
const SESSION_KEY = "opendmo-active-session";

const EMPTY_SLICE: SessionSlice = {
	items: [],
	streaming: false,
	modeStatus: "ask",
	modePending: false,
	steerQueue: [],
};

function storedSessionId(): string | undefined {
	try {
		return localStorage.getItem(SESSION_KEY) ?? undefined;
	} catch {
		return undefined;
	}
}

function storeSessionId(sessionId: string): void {
	try {
		localStorage.setItem(SESSION_KEY, sessionId);
	} catch {
		// storage unavailable — a relaunch starts a fresh session
	}
}

function clearStoredSessionId(): void {
	try {
		localStorage.removeItem(SESSION_KEY);
	} catch {
		// nothing stored
	}
}

/** Join the text of a message-content value (plain string or block array). */
function blocksText(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.map((block) => {
			if (typeof block !== "object" || block === null) return "";
			const b = block as { type?: string; text?: string };
			return b.type === "text" && typeof b.text === "string" ? b.text : "";
		})
		.join("");
}

/** Extract the text blocks from a (partial) message. */
function textOf(message: unknown): string {
	if (typeof message !== "object" || message === null) return "";
	return blocksText((message as { content?: unknown }).content);
}

function tsOf(message: unknown): number | undefined {
	if (typeof message !== "object" || message === null) return undefined;
	const ts = (message as { timestamp?: unknown }).timestamp;
	return typeof ts === "number" ? ts : undefined;
}

/** Text of a tool result / partial result (object with content blocks, or raw text). */
function resultTextOf(result: unknown): string {
	if (typeof result === "string") return result;
	if (typeof result !== "object" || result === null) return "";
	return blocksText((result as { content?: unknown }).content);
}

/**
 * Rebuild transcript items from a get_messages snapshot. Keeps user prompts
 * (string or block content), assistant text, tool calls (from assistant
 * toolCall blocks) and their results — the same shape the live stream builds.
 */
function snapshotItems(messages: unknown[]): TranscriptItem[] {
	const items: TranscriptItem[] = [];
	const toolsByCallId = new Map<string, TranscriptItem & { kind: "tool" }>();
	for (const message of messages) {
		if (typeof message !== "object" || message === null) continue;
		const role = (message as { role?: string }).role;
		const ts = tsOf(message);
		if (role === "user") {
			const text = textOf(message);
			if (text) items.push({ kind: "user", key: `s-${++counter}`, text, ts });
			continue;
		}
		if (role === "assistant") {
			const text = textOf(message);
			if (text) items.push({ kind: "assistant", key: `s-${++counter}`, text, ts });
			const content = (message as { content?: unknown }).content;
			if (!Array.isArray(content)) continue;
			for (const block of content) {
				if (typeof block !== "object" || block === null) continue;
				const b = block as { type?: string; id?: string; name?: string; arguments?: Record<string, unknown> };
				if (b.type !== "toolCall" || typeof b.id !== "string") continue;
				const tool: TranscriptItem & { kind: "tool" } = {
					kind: "tool",
					key: b.id,
					toolName: b.name ?? "?",
					args: b.arguments,
					status: "ok",
					startTs: ts,
				};
				items.push(tool);
				toolsByCallId.set(b.id, tool);
			}
			continue;
		}
		if (role === "toolResult") {
			const b = message as { toolCallId?: string; isError?: boolean };
			if (typeof b.toolCallId !== "string") continue;
			const tool = toolsByCallId.get(b.toolCallId);
			if (!tool) continue;
			tool.status = b.isError ? "error" : "ok";
			tool.resultText = textOf(message) || undefined;
			tool.endTs = ts;
		}
	}
	return items;
}

/** Guarded string[] read for queue_update payloads. */
function stringList(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value.filter((entry): entry is string => typeof entry === "string");
}

// rAF-coalesced live-text updates: token floods collapse to one store write
// per frame (setTimeout fallback keeps tests and headless happy).
const pendingLive = new Map<string, string>();
let flushScheduled = false;

export const useSession = create<SessionState>((set, get) => {
	const updateSlice = (sessionId: string, update: (slice: SessionSlice) => Partial<SessionSlice>) => {
		set((state) => {
			const slice = state.sessions[sessionId] ?? EMPTY_SLICE;
			return { sessions: { ...state.sessions, [sessionId]: { ...slice, ...update(slice) } } };
		});
	};

	const flushLive = () => {
		flushScheduled = false;
		for (const [sessionId, text] of pendingLive) {
			updateSlice(sessionId, (slice) => (slice.live ? { live: { ...slice.live, text } } : {}));
		}
		pendingLive.clear();
	};

	const scheduleLive = (sessionId: string, text: string) => {
		pendingLive.set(sessionId, text);
		if (flushScheduled) return;
		flushScheduled = true;
		if (typeof requestAnimationFrame === "function") requestAnimationFrame(flushLive);
		else setTimeout(flushLive, 16);
	};

	// One snapshot path, two triggers: a resync frame from the shell (child
	// restarted) and opening a session with an empty transcript (history
	// hydration for resumed sessions).
	const requestSnapshot = (sessionId: string) => {
		const sent = transport().send({ type: "rpc", sessionId, payload: { id: SNAPSHOT_ID, type: "get_messages" } });
		if (!sent) {
			// A dead child cannot hydrate: surface it instead of a silent
			// empty transcript (the session_status frame carries the restart).
			updateSlice(sessionId, () => ({ error: "session-exited" }));
		}
	};

	const onFrame = (frame: ServerFrame) => {
		if (!("sessionId" in frame)) return;
		const sessionId = frame.sessionId;
		if (!(sessionId in get().sessions)) return;
		if (frame.type === "dialog") {
			// The queue lives in the dialogs store; the transcript only records
			// outcomes and informational notices.
			const dialog = frame.payload;
			if (dialog.method === "setStatus" && dialog.statusKey === "mode") {
				updateSlice(sessionId, () => ({ modeStatus: dialog.statusText ?? "", modePending: false }));
			}
			if (dialog.method === "notify") {
				const tone = dialog.notifyType ?? "info";
				updateSlice(sessionId, (slice) => ({
					items: [...slice.items, { kind: "system", key: `n-${++counter}`, text: dialog.message, tone }],
				}));
			}
			return;
		}
		if (frame.type !== "event") {
			if (frame.type === "session_status" && frame.state === "exited") {
				clearStoredSessionId();
				updateSlice(sessionId, () => ({ streaming: false, error: "session-exited" }));
			}
			if (frame.type === "resync") {
				requestSnapshot(sessionId);
			}
			if (frame.type === "rpc_response" && frame.payload.id === SNAPSHOT_ID && frame.payload.success) {
				const data = frame.payload.data as { messages?: unknown[] } | undefined;
				updateSlice(sessionId, () => ({ items: snapshotItems(data?.messages ?? []) }));
			}
			return;
		}
		const payload = frame.payload as {
			type?: string;
			message?: unknown;
			toolName?: string;
			toolCallId?: string;
			args?: Record<string, unknown>;
			isError?: boolean;
			result?: unknown;
			partialResult?: unknown;
			steering?: unknown;
		};
		switch (payload.type) {
			case "agent_start":
				updateSlice(sessionId, () => ({ streaming: true, startedAt: Date.now() }));
				return;
			case "agent_end": {
				// Merge the last unflushed token batch before dropping it — an
				// abort between schedule and flush must not lose tail text.
				const unflushed = pendingLive.get(sessionId);
				pendingLive.delete(sessionId);
				updateSlice(sessionId, (slice) => {
					const liveText = unflushed ?? slice.live?.text ?? "";
					return {
						streaming: false,
						startedAt: undefined,
						steerQueue: [],
						// An aborted stream can end without message_end — keep the text.
						items:
							slice.live && liveText !== ""
								? [
										...slice.items,
										{ kind: "assistant", key: slice.live.key, text: liveText, ts: slice.live.ts },
									]
								: slice.items,
						live: undefined,
					};
				});
				return;
			}
			case "message_start": {
				const role = (payload.message as { role?: string } | undefined)?.role;
				if (role === "assistant") {
					updateSlice(sessionId, () => ({
						live: { key: `a-${++counter}`, text: "", ts: tsOf(payload.message) },
					}));
				}
				return;
			}
			case "message_update":
				// The wire carries the full partial message on `message`
				// ({message, assistantMessageEvent}) — there is no `partial` field.
				scheduleLive(sessionId, textOf(payload.message));
				return;
			case "message_end": {
				pendingLive.delete(sessionId);
				const text = textOf(payload.message);
				updateSlice(sessionId, (slice) => ({
					items:
						slice.live || text
							? [
									...slice.items,
									{
										kind: "assistant",
										key: slice.live?.key ?? `a-${++counter}`,
										text: text || (slice.live?.text ?? ""),
										ts: tsOf(payload.message) ?? slice.live?.ts,
									},
								]
							: slice.items,
					live: undefined,
				}));
				return;
			}
			case "tool_execution_start":
				updateSlice(sessionId, (slice) => ({
					items: [
						...slice.items,
						{
							kind: "tool",
							key: payload.toolCallId ?? `t-${++counter}`,
							toolName: payload.toolName ?? "?",
							args: payload.args,
							status: "running",
							startTs: Date.now(),
						},
					],
				}));
				return;
			case "tool_execution_update":
				updateSlice(sessionId, (slice) => ({
					items: slice.items.map((item) =>
						item.kind === "tool" && item.key === payload.toolCallId
							? { ...item, resultText: resultTextOf(payload.partialResult) || item.resultText }
							: item,
					),
				}));
				return;
			case "tool_execution_end":
				updateSlice(sessionId, (slice) => ({
					items: slice.items.map((item) =>
						item.kind === "tool" && item.key === payload.toolCallId
							? {
									...item,
									status: payload.isError ? "error" : "ok",
									resultText: resultTextOf(payload.result) || item.resultText,
									endTs: Date.now(),
								}
							: item,
					),
				}));
				return;
			case "queue_update":
				updateSlice(sessionId, () => ({ steerQueue: stringList(payload.steering) }));
				return;
			default:
				return;
		}
	};

	const open = async (remembered: string | undefined) => {
		set({ starting: true });
		try {
			let sessionId: string;
			try {
				sessionId = (await api.sessionOpen(remembered)).sessionId;
			} catch (error) {
				if (!remembered) throw error;
				// The remembered session is gone (archived, file removed) — fall
				// back to a fresh one.
				clearStoredSessionId();
				sessionId = (await api.sessionOpen()).sessionId;
			}
			storeSessionId(sessionId);
			set((state) => ({
				activeSessionId: sessionId,
				starting: false,
				sessions: { ...state.sessions, [sessionId]: state.sessions[sessionId] ?? EMPTY_SLICE },
			}));
			// Hydrate a resumed session's transcript from the authoritative
			// snapshot; a brand-new session simply gets an empty list back.
			if ((get().sessions[sessionId]?.items.length ?? 0) === 0) {
				requestSnapshot(sessionId);
			}
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			useToasts.getState().push(message, "danger");
			set((state) => {
				const active = state.activeSessionId;
				if (!active) return { starting: false, sessions: state.sessions };
				const slice = state.sessions[active] ?? EMPTY_SLICE;
				return { starting: false, sessions: { ...state.sessions, [active]: { ...slice, error: message } } };
			});
		}
	};

	return {
		sessions: {},
		sessionList: [],
		starting: false,

		async start() {
			if (get().activeSessionId || get().starting) return;
			if (!wired) {
				wired = true;
				transport().onFrame(onFrame);
			}
			// Reopen the persisted session first — a pending approval must land
			// back in front of the human, not rot on an orphaned child.
			await open(storedSessionId());
		},

		async newConversation() {
			clearStoredSessionId();
			await open(undefined);
			await get().syncSessions();
		},

		async switchTo(sessionId) {
			if (get().activeSessionId === sessionId) return;
			await open(sessionId);
		},

		async syncSessions() {
			try {
				const { items } = await api.sessions();
				set({ sessionList: items });
				// Track every live session: background slices keep receiving
				// frames (badges, dialogs) while the rail shows them.
				set((state) => {
					const sessions = { ...state.sessions };
					for (const item of items) {
						if (item.live && !(item.sessionId in sessions)) sessions[item.sessionId] = EMPTY_SLICE;
					}
					return { sessions };
				});
			} catch {
				// The rail simply keeps its last list — sync is advisory.
			}
		},

		sendPrompt(text) {
			const { activeSessionId, sessions } = get();
			const trimmed = text.trim();
			if (!activeSessionId || !trimmed) return false;
			const streaming = sessions[activeSessionId]?.streaming ?? false;
			// Send FIRST: the optimistic user row appears only for a frame that
			// actually left, never for one silently dropped.
			const sent = transport().send({
				type: "rpc",
				sessionId: activeSessionId,
				payload: streaming
					? { type: "prompt", message: trimmed, streamingBehavior: "steer" }
					: { type: "prompt", message: trimmed },
			});
			if (!sent) {
				useToasts.getState().push(getMessages(usePrefs.getState().locale).chat.promptNotSent, "danger");
				return false;
			}
			set((state) => {
				const slice = state.sessions[activeSessionId] ?? EMPTY_SLICE;
				return {
					sessions: {
						...state.sessions,
						[activeSessionId]: {
							...slice,
							items: [...slice.items, { kind: "user", key: `u-${++counter}`, text: trimmed, ts: Date.now() }],
						},
					},
				};
			});
			return true;
		},

		stop() {
			const { activeSessionId } = get();
			if (!activeSessionId) return;
			transport().send({ type: "rpc", sessionId: activeSessionId, payload: { type: "abort" } });
		},

		setMode(mode) {
			const { activeSessionId } = get();
			if (!activeSessionId) return;
			// The extension owns mode state; /ask · /act are its registered
			// commands, routed like any prompt in RPC mode. modePending holds the
			// control in its in-between state until setStatus:mode confirms — but
			// only for a frame that actually left.
			const sent = transport().send({
				type: "rpc",
				sessionId: activeSessionId,
				payload: { type: "prompt", message: `/${mode}` },
			});
			if (!sent) return;
			set((state) => {
				const slice = state.sessions[activeSessionId] ?? EMPTY_SLICE;
				return { sessions: { ...state.sessions, [activeSessionId]: { ...slice, modePending: true } } };
			});
		},

		addDialogRecord(sessionId, record) {
			set((state) => {
				const slice = state.sessions[sessionId] ?? EMPTY_SLICE;
				return {
					sessions: {
						...state.sessions,
						[sessionId]: {
							...slice,
							items: [
								...slice.items,
								{ kind: "dialogRecord", key: `d-${++counter}`, ...record, ts: Date.now() },
							],
						},
					},
				};
			});
		},
	};
});

/** The active session's slice (a stable empty slice before start). */
export function useActiveSlice(): SessionSlice {
	return useSession((state) =>
		state.activeSessionId ? (state.sessions[state.activeSessionId] ?? EMPTY_SLICE) : EMPTY_SLICE,
	);
}

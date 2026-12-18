/**
 * The session manager: one `opendmo --mode rpc` child per open agent session
 * on THIS machine, for the one local employee. Ported from the hub web
 * tier's SessionHost (webui-v2-archive) minus everything multi-user or
 * lossy-transport shaped: no employee spaces, no session cap, no idle
 * reaper, no seq ring / attach replay — same-process IPC cannot drop frames.
 *
 * KEPT from the port: open-dedupe, request/response over the child,
 * switch_session resume, dialog conversion + pending-dialog store (replayed
 * when a session reopens after a renderer reload), title tracking, and the
 * pid ledger + startup orphan sweep — an app crash must not leak engine
 * children.
 *
 * Electron-free on purpose (module boundary rule): ipc.ts hands it client
 * frames and a sink; nothing in here knows about Electron.
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getSessionsDir } from "../../../coding-agent/src/config.ts";
import type {
	RpcCommand,
	RpcExtensionUIRequest,
	RpcExtensionUIResponse,
} from "../../../coding-agent/src/modes/rpc/rpc-types.ts";
import type {
	DialogAnswer,
	DialogMeta,
	DialogRequest,
	ServerFrame,
	SessionSummaryDto,
	RpcCommand as WireRpcCommand,
} from "../shared/protocol.ts";
import { type RpcChild, type SpawnTarget, spawnRpcChild } from "./rpc-child.ts";

export interface SessionSink {
	send(frame: ServerFrame): void;
}

interface PendingDialog {
	frame: ServerFrame & { type: "dialog" };
	timeout?: ReturnType<typeof setTimeout>;
}

interface Hosted {
	/** The engine session id once known ("pending" until get_state resolves). */
	sessionId: string;
	child: RpcChild;
	pendingDialogs: Map<string, PendingDialog>;
	lastActivity: number;
	/** The agent-set session title (extension setTitle), for the rail. */
	title?: string;
}

export interface SessionManagerOptions {
	/** Where the pid ledger lives (Electron userData in production). */
	dataDir: string;
	/** 0 (default) = a pending approval never auto-denies on this machine. */
	approvalTimeoutMs?: number;
	/** Test override for the child binary. */
	spawnTarget?: SpawnTarget;
	/** Fired after a write tool finishes — office-ipc refreshes + notifies. */
	onWriteToolEnd?: () => void;
}

/** The DMO tools whose results change the local office and must refresh it. */
const WRITE_TOOLS = new Set(["filesystem.write", "activity.append", "tasks.create", "tasks.update"]);

export class SessionManager {
	private readonly options: SessionManagerOptions;
	private readonly sessions = new Map<string, Hosted>();
	/** EVERY live child, including ones still starting — the ledger's truth. */
	private readonly children = new Set<RpcChild>();
	/** In-flight opens by requested id — dedupes concurrent resumes. */
	private readonly opening = new Map<string, Promise<{ sessionId: string }>>();
	private sink?: SessionSink;

	constructor(options: SessionManagerOptions) {
		this.options = options;
		this.sweepOrphans();
	}

	/** The one window. Setting it replays every pending dialog (reload safety). */
	setSink(sink: SessionSink | undefined): void {
		this.sink = sink;
		if (!sink) return;
		for (const hosted of this.sessions.values()) {
			if (hosted.child.exited) continue;
			for (const pending of hosted.pendingDialogs.values()) {
				sink.send(pending.frame);
			}
		}
	}

	// -- lifecycle ---------------------------------------------------------------

	/** Spawn (or return) the child hosting one agent session. */
	async ensure(sessionId?: string): Promise<{ sessionId: string }> {
		if (sessionId === "new") sessionId = undefined; // never a dedupe key
		if (sessionId !== undefined) {
			const existing = this.sessions.get(sessionId);
			if (existing && !existing.child.exited) {
				existing.lastActivity = Date.now();
				// A renderer reload re-opens the session: pending approvals must
				// land back in front of the human.
				for (const pending of existing.pendingDialogs.values()) {
					this.sink?.send(pending.frame);
				}
				return { sessionId: existing.sessionId };
			}
			const inflight = this.opening.get(sessionId);
			if (inflight) return inflight;
		}
		const open = this.open(sessionId);
		if (sessionId !== undefined) {
			this.opening.set(sessionId, open);
			// The cleanup chain must swallow the rejection — the CALLER gets the
			// original promise; this branch would otherwise be an unhandled one.
			void open.finally(() => this.opening.delete(sessionId)).catch(() => {});
		}
		return open;
	}

	private async open(sessionId?: string): Promise<{ sessionId: string }> {
		const child = spawnRpcChild({ spawnTarget: this.options.spawnTarget });
		// Ledgered from the FIRST moment it exists: a crash during startup
		// (including the 30s readiness window) must leave a sweepable row.
		this.children.add(child);
		this.writePidLedger();
		const hosted: Hosted = {
			sessionId: "pending",
			child,
			pendingDialogs: new Map(),
			lastActivity: Date.now(),
		};
		child.onFrame((frame) => this.onChildFrame(hosted, frame));
		child.onExit((code) => {
			this.children.delete(child);
			// A dead session keeps no pending state: cancel deny-timers so a
			// late timeout can never write to a dead pipe or double-resolve.
			for (const pending of hosted.pendingDialogs.values()) {
				if (pending.timeout) clearTimeout(pending.timeout);
			}
			hosted.pendingDialogs.clear();
			if (hosted.sessionId !== "pending") {
				this.sessions.delete(hosted.sessionId);
				this.sink?.send({
					type: "session_status",
					sessionId: hosted.sessionId,
					state: "exited",
					code: code ?? undefined,
				});
			}
			this.writePidLedger();
		});

		try {
			// Resolve the engine session id (and optionally resume an existing one).
			if (sessionId !== undefined) {
				const path = sessionPathFor(sessionId);
				if (path === undefined) {
					throw new Error(`no session "${sessionId}" on this machine.`);
				}
				// The child handles stdin lines CONCURRENTLY — an unawaited switch
				// races the get_state below and resolves the wrong session id.
				await this.request(hosted, { type: "switch_session", sessionPath: path } as RpcCommand);
			}
			const resolved = await this.requestState(hosted);
			hosted.sessionId = resolved;
			this.sessions.set(resolved, hosted);
			this.writePidLedger();
			this.sink?.send({ type: "session_status", sessionId: resolved, state: "ready" });
			return { sessionId: resolved };
		} catch (error) {
			child.stop();
			throw error;
		}
	}

	/** Disk sessions (shared with the TUI) merged with live children. */
	list(): SessionSummaryDto[] {
		const out = new Map<string, SessionSummaryDto>();
		for (const file of sessionFiles(getSessionsDir())) {
			out.set(file.sessionId, {
				sessionId: file.sessionId,
				live: false,
				lastActiveTs: mtimeOf(file.path),
				pendingDialogCount: 0,
			});
		}
		for (const hosted of this.sessions.values()) {
			if (!hosted.child.exited) {
				out.set(hosted.sessionId, {
					sessionId: hosted.sessionId,
					live: true,
					title: hosted.title,
					lastActiveTs: hosted.lastActivity,
					pendingDialogCount: hosted.pendingDialogs.size,
				});
			}
		}
		return [...out.values()];
	}

	// -- client frames ---------------------------------------------------------------

	rpc(sessionId: string, payload: WireRpcCommand): boolean {
		const hosted = this.live(sessionId);
		if (!hosted) return false;
		hosted.lastActivity = Date.now();
		// The compile-checked boundary: every wire RpcCommand IS an RpcCommand.
		const command: RpcCommand = payload;
		return hosted.child.send(command);
	}

	/** First answer wins; duplicates and unknown ids are ignored (idempotent). */
	answerDialog(sessionId: string, payload: DialogAnswer): boolean {
		const hosted = this.live(sessionId);
		if (!hosted) return false;
		const pending = hosted.pendingDialogs.get(payload.id);
		if (!pending) return true; // already answered — idempotent success
		// The answer must actually reach the engine before anything resolves:
		// a dead pipe keeps the card (and the pending row) for a retry, and no
		// audit record is minted for a decision the tool never received.
		if (!hosted.child.send(toUiResponse(payload))) return false;
		if (pending.timeout) clearTimeout(pending.timeout);
		hosted.pendingDialogs.delete(payload.id);
		hosted.lastActivity = Date.now();
		const allowed = "confirmed" in payload ? payload.confirmed : "value" in payload;
		this.sink?.send({
			type: "dialog_resolved",
			sessionId: hosted.sessionId,
			id: payload.id,
			outcome: "answered",
			allowed,
		});
		return true;
	}

	// -- shutdown -------------------------------------------------------------------

	/**
	 * SIGTERM every child, wait bounded for real exits, SIGKILL stragglers.
	 * The quit path AWAITS this (before-quit defers app.exit) — an unref'd
	 * timer alone would die with the process and leak a hung engine.
	 */
	async shutdown(graceMs = 3000): Promise<void> {
		const live = [...this.children].filter((child) => !child.exited);
		for (const child of live) {
			child.stop();
		}
		const deadline = Date.now() + graceMs;
		while (live.some((child) => !child.exited) && Date.now() < deadline) {
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
		for (const child of live) {
			if (!child.exited) child.kill();
		}
		this.writePidLedger();
	}

	// -- internals --------------------------------------------------------------------

	private live(sessionId: string): Hosted | undefined {
		const hosted = this.sessions.get(sessionId);
		if (!hosted || hosted.child.exited) return undefined;
		return hosted;
	}

	private onChildFrame(hosted: Hosted, frame: Record<string, unknown>): void {
		hosted.lastActivity = Date.now();
		const type = frame.type;
		if (type === "extension_ui_request") {
			const request = frame as unknown as RpcExtensionUIRequest;
			const payload = toDialogRequest(request);
			if (payload === null) return; // explicitly unsupported on this surface
			// Fire-and-forget methods stream through; only dialogs block a tool.
			const blocking =
				request.method === "confirm" ||
				request.method === "select" ||
				request.method === "input" ||
				request.method === "editor";
			if (request.method === "setTitle") {
				hosted.title = request.title;
			}
			const dialog: ServerFrame & { type: "dialog" } = {
				type: "dialog",
				sessionId: hosted.sessionId,
				payload,
				meta: parseEnvelope(request),
			};
			const timeoutMs = this.options.approvalTimeoutMs ?? 0;
			if (blocking && timeoutMs > 0) {
				dialog.expiresAt = Date.now() + timeoutMs;
			}
			if (blocking) {
				const pending: PendingDialog = { frame: dialog };
				if (timeoutMs > 0) {
					pending.timeout = setTimeout(() => {
						// Timeout fails safe to DENY: cancelled resolves every dialog
						// kind to its default (confirm=false, select/input=undefined).
						hosted.pendingDialogs.delete(request.id);
						hosted.child.send({
							type: "extension_ui_response",
							id: request.id,
							cancelled: true,
						} satisfies RpcExtensionUIResponse);
						this.sink?.send({
							type: "dialog_resolved",
							sessionId: hosted.sessionId,
							id: request.id,
							outcome: "expired",
						});
					}, timeoutMs);
					pending.timeout.unref?.();
				}
				hosted.pendingDialogs.set(request.id, pending);
			}
			this.sink?.send(dialog);
			return;
		}
		if (type === "response") {
			this.sink?.send({
				type: "rpc_response",
				sessionId: hosted.sessionId,
				payload: frame as never,
			});
			return;
		}
		// Everything else is the AgentSessionEvent stream.
		if (type === "tool_execution_end") {
			const toolName = frame.toolName;
			if (typeof toolName === "string" && WRITE_TOOLS.has(toolName)) {
				this.options.onWriteToolEnd?.();
			}
		}
		this.sink?.send({ type: "event", sessionId: hosted.sessionId, payload: frame });
	}

	/** get_state → the engine session id; also the readiness barrier. */
	private async requestState(hosted: Hosted): Promise<string> {
		const data = (await this.request(hosted, { type: "get_state" })) as { sessionId?: string } | undefined;
		if (typeof data?.sessionId !== "string" || data.sessionId.length === 0) {
			// A malformed readiness response must fail the open, never mint a
			// shared "unknown" key that collides across broken children.
			throw new Error("the agent process reported no session id.");
		}
		return data.sessionId;
	}

	/** Send one command and await ITS response (bounded; exit-aware). */
	private request(hosted: Hosted, command: RpcCommand): Promise<unknown> {
		return new Promise((resolvePromise, rejectPromise) => {
			if (hosted.child.exited) {
				rejectPromise(new Error("the agent process is not running."));
				return;
			}
			const commandId = `desk-${command.type}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
			// A hung child must not hang the open (or leak a zombie): bounded
			// startup, then kill + teaching error.
			const timer = setTimeout(() => {
				off();
				offExit();
				rejectPromise(new Error("the agent process did not become ready in time — try again."));
			}, 30_000);
			timer.unref?.();
			const off = hosted.child.onFrame((frame) => {
				if (frame.type !== "response" || frame.id !== commandId) return;
				clearTimeout(timer);
				off();
				offExit();
				if (frame.success === true) {
					resolvePromise(frame.data);
				} else {
					rejectPromise(new Error(String(frame.error ?? `${command.type} failed`)));
				}
			});
			const offExit = hosted.child.onExit(() => {
				clearTimeout(timer);
				off();
				offExit();
				rejectPromise(new Error("the agent process exited during startup."));
			});
			hosted.child.send({ ...command, id: commandId } as RpcCommand);
		});
	}

	/** pid ledger: <dataDir>/children.json — swept on boot so crashes leave no orphans. */
	private writePidLedger(): void {
		const pids = [...this.children]
			.filter((child) => !child.exited && child.pid !== undefined)
			.map((child) => child.pid);
		mkdirSync(this.options.dataDir, { recursive: true });
		writeFileSync(join(this.options.dataDir, "children.json"), JSON.stringify({ pids }));
	}

	private sweepOrphans(): void {
		const path = join(this.options.dataDir, "children.json");
		if (!existsSync(path)) return;
		try {
			const { pids } = JSON.parse(readFileSync(path, "utf8")) as { pids: number[] };
			const signalled: number[] = [];
			for (const pid of pids) {
				// PID-reuse guard: only signal a process that still LOOKS like an
				// agent child. Unverifiable (ps missing) → leave it be.
				if (!looksLikeAgentChild(pid)) continue;
				try {
					process.kill(pid, "SIGTERM");
					signalled.push(pid);
				} catch {
					// already gone
				}
			}
			if (signalled.length > 0) {
				// A SIGTERM-ignoring orphan must not survive forever: one bounded
				// follow-up SIGKILL for anything still recognizably an agent child.
				const followUp = setTimeout(() => {
					for (const pid of signalled) {
						if (!looksLikeAgentChild(pid)) continue;
						try {
							process.kill(pid, "SIGKILL");
						} catch {
							// already gone
						}
					}
				}, 2000);
				followUp.unref?.();
			}
		} catch {
			// unreadable ledger — nothing to sweep
		}
		mkdirSync(this.options.dataDir, { recursive: true });
		writeFileSync(path, JSON.stringify({ pids: [] }));
	}
}

/** Does this pid still run an opendmo RPC child? (PID-reuse guard.) */
function looksLikeAgentChild(pid: number): boolean {
	if (process.platform === "win32") return false;
	const result = spawnSync("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8" });
	if (result.status !== 0) return false; // process gone
	const command = (result.stdout ?? "").trim();
	// Real children run `--mode rpc`; test stubs run the fixture script.
	return command.includes("--mode rpc") || command.includes("stub-engine");
}

function sessionPathFor(sessionId: string): string | undefined {
	return sessionFiles(getSessionsDir()).find((f) => f.sessionId === sessionId)?.path;
}

function sessionFiles(sessionDir: string): Array<{ sessionId: string; path: string }> {
	if (!existsSync(sessionDir)) return [];
	const out: Array<{ sessionId: string; path: string }> = [];
	// The engine's default layout nests one <encoded-cwd> level below the
	// sessions dir (<dir>/<cwd>/<timestamp>_<sessionId>.jsonl); a flat file
	// layout also appears with explicit session-dir envs. Scan both.
	const collect = (dir: string, entry: string): void => {
		const match = /_([^_]+)\.jsonl$/.exec(entry);
		if (match) out.push({ sessionId: match[1], path: join(dir, entry) });
	};
	for (const entry of readdirSafe(sessionDir)) {
		collect(sessionDir, entry);
		for (const nested of readdirSafe(join(sessionDir, entry))) {
			collect(join(sessionDir, entry), nested);
		}
	}
	return out;
}

function mtimeOf(path: string): number | undefined {
	try {
		return statSync(path).mtimeMs;
	} catch {
		return undefined;
	}
}

function readdirSafe(dir: string): string[] {
	try {
		return readdirSync(dir);
	} catch {
		return [];
	}
}

/**
 * The two compile-checked boundaries between the internal RPC protocol and
 * the wire contract: extension UI requests are narrowed to DialogRequest
 * (the type tag drops, every variant is matched), and dialog answers are
 * widened back to RpcExtensionUIResponse.
 */
function toDialogRequest(request: RpcExtensionUIRequest): DialogRequest | null {
	switch (request.method) {
		case "confirm":
			return {
				id: request.id,
				method: "confirm",
				title: request.title,
				message: request.message,
				timeout: request.timeout,
			};
		case "select":
			return {
				id: request.id,
				method: "select",
				title: request.title,
				options: request.options,
				timeout: request.timeout,
			};
		case "input":
			return {
				id: request.id,
				method: "input",
				title: request.title,
				placeholder: request.placeholder,
				timeout: request.timeout,
			};
		case "editor":
			return { id: request.id, method: "editor", title: request.title, prefill: request.prefill };
		case "notify":
			return { id: request.id, method: "notify", message: request.message, notifyType: request.notifyType };
		case "setStatus":
			return { id: request.id, method: "setStatus", statusKey: request.statusKey, statusText: request.statusText };
		case "setWidget":
			return { id: request.id, method: "setWidget", widgetKey: request.widgetKey, widgetLines: request.widgetLines };
		case "setTitle":
			return { id: request.id, method: "setTitle", title: request.title };
		case "set_editor_text":
			// Composer prefill has no desktop surface yet — dropped explicitly
			// rather than disguised as a notify toast.
			return null;
	}
}

function toUiResponse(answer: DialogAnswer): RpcExtensionUIResponse {
	if ("value" in answer) return { type: "extension_ui_response", id: answer.id, value: answer.value };
	if ("confirmed" in answer) return { type: "extension_ui_response", id: answer.id, confirmed: answer.confirmed };
	return { type: "extension_ui_response", id: answer.id, cancelled: true };
}

/**
 * The fork's structured confirm envelope (extension.ts, OPENDMO_DESKTOP=1):
 * message = JSON {v:1, tool, actionType, destructive, params, prose}.
 * Absent or unparseable → plain prose (TUI-era child), meta stays minimal.
 */
function parseEnvelope(request: RpcExtensionUIRequest): DialogMeta | undefined {
	if (request.method !== "confirm") return undefined;
	try {
		const parsed = JSON.parse(request.message) as {
			v?: number;
			tool?: string;
			actionType?: string;
			destructive?: boolean;
			params?: Record<string, string>;
			prose?: string;
			payload?: Record<string, unknown>;
			payloadTruncated?: string[];
			before?: string;
			beforeTruncated?: boolean;
			beforeUnavailable?: boolean;
		};
		if (parsed.v !== 1) return undefined;
		return {
			destructive: parsed.destructive,
			reasonCode: parsed.actionType ?? parsed.tool,
			params: parsed.params,
			prose: parsed.prose,
			payload: parsed.payload,
			payloadTruncated: parsed.payloadTruncated,
			before: parsed.before,
			beforeTruncated: parsed.beforeTruncated,
			beforeUnavailable: parsed.beforeUnavailable,
		};
	} catch {
		return { prose: request.message };
	}
}

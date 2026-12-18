/**
 * One agent child process: `opendmo --mode rpc` speaking JSONL over stdio.
 * Ported from the hub web tier's rpc-child.ts (webui-v2-archive) with the
 * employee-space machinery removed: NO dir overrides — the child uses the
 * engine's default `~/.open-dmo` layer and session store, so the app and the
 * TUI share one office and one set of conversations.
 *
 * Env is assembled EXPLICITLY: OPENDMO_AUTO_APPROVE must never reach a child
 * (it bypasses human confirmation), and OPENDMO_DESKTOP=1 tells the fork's
 * extension to emit structured confirm envelopes (M5).
 *
 * Electron-free on purpose (module boundary rule): tests drive this with
 * plain Node. When the shell runs inside Electron, ELECTRON_RUN_AS_NODE
 * makes process.execPath behave as node for script targets.
 */

import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { attachJsonlLineReader, serializeJsonLine } from "../../../coding-agent/src/modes/rpc/jsonl.ts";

export interface SpawnTarget {
	command: string;
	args: string[];
}

export interface RpcChildOptions {
	/** Test override; production resolves the real engine. */
	spawnTarget?: SpawnTarget;
}

export interface RpcChild {
	pid: number | undefined;
	/** Write one frame; reports whether the bytes were accepted by a live pipe. */
	send(frame: object): boolean;
	onFrame(listener: (frame: Record<string, unknown>) => void): () => void;
	onExit(listener: (code: number | null) => void): () => void;
	/** SIGTERM; rpc-mode.ts shuts down cleanly on it. Bounded by a force-kill. */
	stop(): void;
	/** Immediate SIGKILL (quit-path stragglers). */
	kill(): void;
	exited: boolean;
}

/**
 * Engine entry resolution: `OPENDMO_ENGINE` env (a binary, or a .js/.mjs
 * script run under node) → the packaged binary staged next to the app (M7)
 * → the repo's built coding-agent CLI (dev). A missing dev build fails with
 * the build command, never a cryptic spawn error (v2 lesson: a stale dist
 * silently runs old engine code — rebuild before real-engine runs).
 */
export function resolveSpawnTarget(): SpawnTarget {
	const override = process.env.OPENDMO_ENGINE;
	if (override) {
		return override.endsWith(".js") || override.endsWith(".mjs")
			? { command: process.execPath, args: [override, "--mode", "rpc"] }
			: { command: override, args: ["--mode", "rpc"] };
	}
	// Packaged: electron-builder stages the engine under resources/engine/
	// (extraResources); resourcesPath exists only inside Electron.
	const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
	if (resources) {
		const staged = join(resources, "engine", "opendmo");
		if (existsSync(staged)) return { command: staged, args: ["--mode", "rpc"] };
	}
	const packaged = join(dirname(process.execPath), "opendmo");
	if (existsSync(packaged)) {
		return { command: packaged, args: ["--mode", "rpc"] };
	}
	const devCli = resolve(process.cwd(), "..", "coding-agent", "dist", "cli.js");
	if (existsSync(devCli)) {
		return { command: process.execPath, args: [devCli, "--mode", "rpc"] };
	}
	throw new Error(
		"cannot spawn an agent child: no OPENDMO_ENGINE, no packaged engine, and " +
			`${devCli} not built — run \`npm run build -w packages/coding-agent\` first.`,
	);
}

export function spawnRpcChild(options: RpcChildOptions = {}): RpcChild {
	const target = options.spawnTarget ?? resolveSpawnTarget();

	// Explicit env assembly: start from the shell env for PATH/HOME/env:// key
	// variables, then strip the one poison flag and pin the desktop markers.
	const env: Record<string, string | undefined> = { ...process.env };
	delete env.OPENDMO_AUTO_APPROVE;
	env.OPENDMO_DESKTOP = "1";
	env.NO_COLOR = "1";
	if (target.command === process.execPath) {
		// Inside Electron, execPath is the electron binary; this flag makes it
		// run the script as plain node. Harmless under real node (tests, dev).
		env.ELECTRON_RUN_AS_NODE = "1";
	} else {
		// A real engine binary must never inherit the flag — it would run the
		// binary's embedded node instead of the app.
		delete env.ELECTRON_RUN_AS_NODE;
	}

	const child: ChildProcess = spawn(target.command, target.args, {
		cwd: homedir(),
		env: env as NodeJS.ProcessEnv,
		stdio: ["pipe", "pipe", "pipe"],
	});

	const frameListeners = new Set<(frame: Record<string, unknown>) => void>();
	const exitListeners = new Set<(code: number | null) => void>();
	const handle: RpcChild = {
		pid: child.pid,
		exited: false,
		send(frame) {
			if (handle.exited || !child.stdin || child.stdin.destroyed) return false;
			try {
				child.stdin.write(serializeJsonLine(frame));
				return true;
			} catch {
				// EPIPE race with an exiting child: the exit event carries state.
				return false;
			}
		},
		onFrame(listener) {
			frameListeners.add(listener);
			return () => frameListeners.delete(listener);
		},
		onExit(listener) {
			exitListeners.add(listener);
			return () => exitListeners.delete(listener);
		},
		stop() {
			child.kill("SIGTERM");
			// Bounded: a child that ignores SIGTERM (hung engine) is force-killed
			// so a non-quit stop never leaks; the QUIT path awaits exits itself
			// (session-manager.shutdown) because this unref'd timer dies with a
			// fast process exit.
			const force = setTimeout(() => {
				if (!handle.exited) child.kill("SIGKILL");
			}, 3000);
			force.unref?.();
		},
		kill() {
			child.kill("SIGKILL");
		},
	};

	const markExited = (code: number | null) => {
		if (handle.exited) return;
		handle.exited = true;
		for (const listener of exitListeners) {
			listener(code);
		}
	};

	// A spawn failure (bad OPENDMO_ENGINE, EACCES) emits "error", not "exit":
	// without this listener it becomes an uncaught EventEmitter error and the
	// open() request would sit on its 30s timeout.
	child.once("error", (error) => {
		console.error(`[opendmo desktop] agent child failed to spawn: ${String(error)}`);
		markExited(-1);
	});
	child.stdin?.on("error", () => {
		// EPIPE surfaces here too; send() already reports false.
	});

	if (child.stdout) {
		attachJsonlLineReader(child.stdout, (line) => {
			let parsed: unknown;
			try {
				parsed = JSON.parse(line);
			} catch {
				return; // a torn line at kill time is not a protocol error
			}
			if (typeof parsed !== "object" || parsed === null) return;
			for (const listener of frameListeners) {
				listener(parsed as Record<string, unknown>);
			}
		});
	}
	// stderr is drained (never inherited): a chatty child must not corrupt the
	// shell's own stdio; a rolling tail is kept for exit diagnostics.
	let lastStderr = "";
	child.stderr?.on("data", (chunk: Buffer) => {
		lastStderr = (lastStderr + chunk.toString("utf8")).slice(-2000);
	});
	child.once("exit", (code) => {
		if (code !== 0 && code !== null && lastStderr) {
			console.error(`[opendmo desktop] agent child pid=${child.pid} exited ${code}: ${lastStderr.trim()}`);
		}
		markExited(code);
	});
	return handle;
}

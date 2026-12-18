/**
 * The preload bridge IS the renderer's transport: `window.opendmo` matches
 * the renderer's Transport interface exactly (send / onFrame / invoke), so
 * main.tsx uses the bridge directly and falls back to the mock outside
 * Electron. Sandboxed preload: CJS bundle, electron APIs only.
 */

import { contextBridge, ipcRenderer } from "electron";
import type { ClientFrame, ServerFrame } from "../shared/protocol.ts";

contextBridge.exposeInMainWorld("opendmo", {
	send(frame: ClientFrame): boolean {
		return ipcRenderer.sendSync("opendmo:send", frame) === true;
	},
	onFrame(listener: (frame: ServerFrame) => void): () => void {
		const wrapped = (_event: unknown, frame: ServerFrame) => listener(frame);
		ipcRenderer.on("opendmo:frame", wrapped);
		return () => ipcRenderer.removeListener("opendmo:frame", wrapped);
	},
	invoke(verb: string, args?: Record<string, unknown>): Promise<unknown> {
		return ipcRenderer.invoke("opendmo:invoke", verb, args);
	},
	/** Notification click routing: main names the session to bring forward. */
	onFocusSession(listener: (sessionId: string) => void): () => void {
		const wrapped = (_event: unknown, sessionId: string) => listener(sessionId);
		ipcRenderer.on("opendmo:focus-session", wrapped);
		return () => ipcRenderer.removeListener("opendmo:focus-session", wrapped);
	},
});

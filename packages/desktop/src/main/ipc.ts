/**
 * The IPC boundary: routes renderer frames into the SessionManager and
 * invoke verbs onto their handlers, and streams ServerFrames back over one
 * channel. One of the four electron-touching modules (module boundary rule).
 */

import { type BrowserWindow, ipcMain } from "electron";
import type { ClientFrame } from "../shared/protocol.ts";
import type { SessionManager } from "./session-manager.ts";

export type InvokeHandler = (args?: Record<string, unknown>) => unknown;

export function wireIpc(
	manager: SessionManager,
	getWindow: () => BrowserWindow | undefined,
	verbs: Record<string, InvokeHandler>,
): void {
	manager.setSink({
		send: (frame) => getWindow()?.webContents.send("opendmo:frame", frame),
	});

	// Synchronous on purpose: Transport.send reports whether the frame
	// actually reached a LIVE child, so the renderer never fakes optimistic
	// state. Frames are small and user-action-frequency. The renderer is a
	// boundary: malformed shapes answer false, never throw into main.
	ipcMain.on("opendmo:send", (event, frame: ClientFrame) => {
		try {
			if (typeof frame !== "object" || frame === null || typeof frame.sessionId !== "string") {
				event.returnValue = false;
				return;
			}
			if (frame.type === "rpc" && typeof frame.payload === "object" && frame.payload !== null) {
				event.returnValue = manager.rpc(frame.sessionId, frame.payload);
				return;
			}
			if (frame.type === "dialog_response" && typeof frame.payload === "object" && frame.payload !== null) {
				event.returnValue = manager.answerDialog(frame.sessionId, frame.payload);
				return;
			}
			event.returnValue = false;
		} catch {
			event.returnValue = false;
		}
	});

	ipcMain.handle("opendmo:invoke", async (_event, verb: string, args?: Record<string, unknown>) => {
		const handler = verbs[verb];
		if (!handler) throw new Error(`unknown verb "${verb}"`);
		return await handler(args);
	});
}

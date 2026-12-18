/**
 * Native notifications, renderer-driven: the renderer's attention logic
 * decides WHEN (dialogs store, unfocused window); this module only shows the
 * notice and routes a click back to the window (and, when the notice names a
 * session, tells the renderer to focus it). One of the four
 * electron-touching modules (module boundary rule).
 */

import { type BrowserWindow, Notification } from "electron";

export interface NotifyArgs {
	title: string;
	body?: string;
	sessionId?: string;
}

export function showNotification(getWindow: () => BrowserWindow | undefined, args: NotifyArgs): void {
	if (!Notification.isSupported()) return;
	const notification = new Notification({
		title: args.title,
		body: args.body ?? "",
		silent: false,
	});
	notification.on("click", () => {
		const window = getWindow();
		if (!window) return;
		if (window.isMinimized()) window.restore();
		window.show();
		window.focus();
		if (args.sessionId) {
			window.webContents.send("opendmo:focus-session", args.sessionId);
		}
	});
	notification.show();
}

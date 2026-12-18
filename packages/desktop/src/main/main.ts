/**
 * Electron main entry — window lifecycle only. Everything session- and
 * office-shaped lives behind IPC; electron imports stay confined to
 * main.ts / ipc.ts / preload.ts / notifications.ts so the deep modules test
 * headless.
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, Menu } from "electron";
import type { ServerFrame } from "../shared/protocol.ts";
import { wireIpc } from "./ipc.ts";
import { showNotification } from "./notifications.ts";
import { officeVerbs } from "./office-ipc.ts";
import { SessionManager } from "./session-manager.ts";

const distDir = fileURLToPath(new URL(".", import.meta.url));

let mainWindow: BrowserWindow | undefined;

// -- crash log: ONE capped file, truncated at startup past ~1MB ---------------

function logPath(): string {
	const dir = join(app.getPath("userData"), "logs");
	mkdirSync(dir, { recursive: true });
	return join(dir, "main.log");
}

function logError(context: string, error: unknown): void {
	try {
		const path = logPath();
		if (existsSync(path) && statSync(path).size > 1_000_000) writeFileSync(path, "");
		const line = `${new Date().toISOString()} ${context}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`;
		appendFileSync(path, line);
	} catch {
		// logging must never take the shell down
	}
}

// An uncaught main-process error means unknown partial state: log it and
// QUIT (the quit path SIGTERMs the children) rather than limp on corrupt.
// Rejections are logged only — they are surfaced per-call over IPC.
process.on("uncaughtException", (error) => {
	logError("uncaughtException", error);
	app.quit();
});
process.on("unhandledRejection", (reason) => logError("unhandledRejection", reason));

// -- window state: bounds + zoom persisted across launches --------------------

interface WindowState {
	bounds?: { x: number; y: number; width: number; height: number };
	maximized?: boolean;
	zoomLevel?: number;
}

function windowStatePath(): string {
	return join(app.getPath("userData"), "window-state.json");
}

function readWindowState(): WindowState {
	try {
		return JSON.parse(readFileSync(windowStatePath(), "utf8")) as WindowState;
	} catch {
		return {};
	}
}

function saveWindowState(window: BrowserWindow): void {
	try {
		const state: WindowState = {
			bounds: window.getNormalBounds(),
			maximized: window.isMaximized(),
			zoomLevel: window.webContents.getZoomLevel(),
		};
		writeFileSync(windowStatePath(), JSON.stringify(state));
	} catch (error) {
		logError("saveWindowState", error);
	}
}

function createWindow(): void {
	const state = readWindowState();
	mainWindow = new BrowserWindow({
		width: state.bounds?.width ?? 1280,
		height: state.bounds?.height ?? 840,
		x: state.bounds?.x,
		y: state.bounds?.y,
		minWidth: 960,
		minHeight: 600,
		backgroundColor: "#1a1a19",
		show: false,
		webPreferences: {
			preload: join(distDir, "preload.cjs"),
			contextIsolation: true,
			sandbox: true,
			nodeIntegration: false,
		},
	});
	if (state.maximized) mainWindow.maximize();
	mainWindow.once("ready-to-show", () => {
		if (state.zoomLevel !== undefined) mainWindow?.webContents.setZoomLevel(state.zoomLevel);
		mainWindow?.show();
	});
	mainWindow.on("close", () => {
		if (mainWindow) saveWindowState(mainWindow);
	});
	mainWindow.on("closed", () => {
		mainWindow = undefined;
	});

	// The renderer is privileged (the preload bridge exposes the whole local
	// office): navigation is a closed set. Dev may point at vite via
	// OPENDMO_RENDERER_URL; a PACKAGED app loads only its own file — an env
	// var must never be able to hand the bridge to a remote page.
	mainWindow.webContents.on("will-navigate", (event) => event.preventDefault());
	mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));

	const devUrl = app.isPackaged ? undefined : process.env.OPENDMO_RENDERER_URL;
	if (devUrl) {
		void mainWindow.loadURL(devUrl);
		return;
	}
	void mainWindow.loadFile(join(distDir, "..", "renderer", "dist", "index.html"));
}

/** Minimal chrome menu: quit + zoom roles (accelerators ride the roles). */
function installMenu(): void {
	Menu.setApplicationMenu(
		Menu.buildFromTemplate([
			{
				label: "open-dmo",
				submenu: [{ role: "quit" }],
			},
			{
				label: "View",
				submenu: [
					{ role: "resetZoom" },
					{ role: "zoomIn" },
					{ role: "zoomOut" },
					{ type: "separator" },
					{ role: "togglefullscreen" },
					...(app.isPackaged ? [] : [{ role: "toggleDevTools" } as const, { role: "reload" } as const]),
				],
			},
		]),
	);
}

const locked = app.requestSingleInstanceLock();
if (!locked) {
	app.quit();
} else {
	const sendFrame = (frame: ServerFrame) => mainWindow?.webContents.send("opendmo:frame", frame);
	const manager = new SessionManager({
		dataDir: app.getPath("userData"),
		// An agent write changed the office — open screens refresh.
		onWriteToolEnd: () => sendFrame({ type: "office_changed" }),
	});
	wireIpc(manager, () => mainWindow, {
		...officeVerbs({ emit: sendFrame }),
		"session.open": (args) => manager.ensure(typeof args?.sessionId === "string" ? args.sessionId : undefined),
		sessions: () => ({ items: manager.list() }),
		notify: (args) => {
			const title = typeof args?.title === "string" ? args.title : "open-dmo";
			try {
				showNotification(() => mainWindow, {
					title,
					body: typeof args?.body === "string" ? args.body : undefined,
					sessionId: typeof args?.sessionId === "string" ? args.sessionId : undefined,
				});
			} catch (error) {
				// A broken notification subsystem must never fail the caller.
				logError("notify", error);
			}
			return undefined;
		},
	});
	app.on("second-instance", () => {
		if (!mainWindow) return;
		if (mainWindow.isMinimized()) mainWindow.restore();
		mainWindow.focus();
	});
	app.whenReady().then(() => {
		installMenu();
		createWindow();
		// A renderer reload replaces the document: replay pending approval
		// cards once the new document is listening (setSink re-send).
		mainWindow?.webContents.on("did-finish-load", () => {
			manager.setSink({ send: sendFrame });
		});
	});
	app.on("window-all-closed", () => {
		app.quit();
	});
	let childrenDown = false;
	app.on("before-quit", (event) => {
		// Engine children die with the app — never orphaned. The quit is
		// DEFERRED until the bounded SIGTERM→SIGKILL wait really finishes; an
		// unref'd timer alone would die with the process and leak a hung child.
		if (childrenDown) return;
		event.preventDefault();
		void manager.shutdown().finally(() => {
			childrenDown = true;
			app.quit();
		});
	});
}

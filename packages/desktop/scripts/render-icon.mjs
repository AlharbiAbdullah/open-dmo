// Rasterize the brand mark into build/icon.png (512x512) for electron-builder.
// Dev-time script run via electron (no rasterizer CLI on the build machine):
//   ELECTRON_DISABLE_SANDBOX=1 ../../node_modules/.bin/electron scripts/render-icon.mjs
// The icon composes the DARK mark on the brand surface (#1a1a19) in a
// rounded square — the mark itself is never distorted or mirrored.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow } from "electron";

const here = dirname(fileURLToPath(import.meta.url));
const markSvg = readFileSync(join(here, "..", "..", "..", "assets", "brand", "open-dmo-mark-dark.svg"), "utf8");

const page = `<!doctype html><html><head><meta charset="utf-8"><style>
	html,body{margin:0;width:512px;height:512px;background:transparent}
	.tile{width:512px;height:512px;background:#1a1a19;border-radius:96px;display:grid;place-items:center}
	svg{width:384px;height:auto}
</style></head><body><div class="tile">${markSvg}</div></body></html>`;

app.whenReady().then(async () => {
	const win = new BrowserWindow({
		width: 512,
		height: 512,
		show: false,
		frame: false,
		transparent: true,
		webPreferences: { offscreen: true },
	});
	await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`);
	await new Promise((resolve) => setTimeout(resolve, 300));
	const image = await win.webContents.capturePage({ x: 0, y: 0, width: 512, height: 512 });
	mkdirSync(join(here, "..", "build"), { recursive: true });
	writeFileSync(join(here, "..", "build", "icon.png"), image.toPNG());
	console.log("wrote build/icon.png");
	app.quit();
});

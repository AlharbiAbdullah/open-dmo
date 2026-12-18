// Stage the engine binary for packaging: copies a build-binaries payload
// (scripts/build-binaries.sh output) into engine/ so electron-builder ships
// it as resources/engine/. Without a payload the AppImage still builds and
// runs against OPENDMO_ENGINE or an installed opendmo — the app is a client
// of the same engine either way.
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = join(here, "..");
const stage = join(pkgRoot, "engine");

rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });

const payload = process.env.OPENDMO_PAYLOAD ?? join(pkgRoot, "..", "coding-agent", "binaries", "linux-x64");
if (existsSync(join(payload, "opendmo"))) {
	cpSync(payload, stage, { recursive: true });
	console.log(`staged engine payload from ${payload}`);
} else {
	console.log(`no engine payload at ${payload} — AppImage ships without a bundled engine (OPENDMO_PAYLOAD overrides)`);
}

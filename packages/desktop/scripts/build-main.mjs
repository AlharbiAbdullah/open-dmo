import { build } from "esbuild";

// Electron main runs as ESM (package.json "main": dist/main.mjs); the preload
// must be CJS — sandboxed preload scripts do not support ESM.
const shared = {
	bundle: true,
	platform: "node",
	target: "node22",
	external: ["electron"],
	sourcemap: true,
	logLevel: "info",
};

await build({
	...shared,
	entryPoints: ["src/main/main.ts"],
	format: "esm",
	outfile: "dist/main.mjs",
	// Bundled CJS deps (cross-spawn via coding-agent) call require() at
	// runtime; an ESM bundle needs it recreated.
	banner: {
		js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
	},
});

await build({
	...shared,
	entryPoints: ["src/preload/preload.ts"],
	format: "cjs",
	outfile: "dist/preload.cjs",
});

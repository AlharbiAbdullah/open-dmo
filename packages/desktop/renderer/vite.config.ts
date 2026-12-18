import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// Air-gap CSP, BUILD ONLY: vite dev injects an inline react-refresh preamble
// that a strict script-src would block, so the meta lands in the packaged
// html where it matters (the file:// app must make zero network requests).
const CSP =
	"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
	"img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'";

function buildCsp(): Plugin {
	return {
		name: "opendmo-build-csp",
		apply: "build",
		transformIndexHtml(html) {
			const out = html.replace(
				"<head>",
				`<head>\n\t\t<meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
			);
			if (!out.includes("Content-Security-Policy")) {
				throw new Error("CSP injection failed — index.html <head> shape changed");
			}
			return out;
		},
	};
}

// Single-chunk build: the repo bans inline/dynamic imports (AGENTS.md), so no
// route splitting. No dev proxy: the renderer talks to the shell over IPC in
// Electron, and to the in-process mock transport under plain `vite dev`.
export default defineConfig({
	plugins: [react(), buildCsp()],
	base: "./",
	// postcss + esbuild instead of the lightningcss default: no native optional
	// dependency, so builds behave identically on macOS, Linux CI, and Windows.
	css: { transformer: "postcss" },
	build: {
		target: ["chrome110", "edge110", "firefox115"],
		cssMinify: "esbuild",
		modulePreload: false,
		rollupOptions: { output: { manualChunks: undefined } },
	},
});

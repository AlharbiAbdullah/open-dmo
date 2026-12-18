import { defineConfig } from "vitest/config";

// Main-process suites: plain Node, no electron, no DOM (module boundary
// rule: session-manager/rpc-child/office-read never import electron).
export default defineConfig({
	test: {
		environment: "node",
		include: ["test/**/*.test.ts"],
	},
});

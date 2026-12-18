import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The real end-to-end: scripts/demo.sh drives the built CLI through
 * hub → fill office → join ×2 → sync → live policy generation → sign →
 * cross-employee Board handoff through the manager gate. Gated on a
 * reachable OpenAI-compatible endpoint.
 */
const endpoint = process.env.OPENDMO_LLM_ENDPOINT ?? "";

describe.skipIf(!endpoint)("opendmo e2e (live LLM)", () => {
	it("demo.sh completes the full office flow", () => {
		const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
		const output = execFileSync("bash", [join(root, "scripts", "demo.sh")], {
			encoding: "utf8",
			timeout: 10 * 60 * 1000,
			env: { ...process.env },
		});
		expect(output).toContain("✔ Demo complete.");
		expect(output).toContain("policy drafted with citations");
	}, 660_000);
});

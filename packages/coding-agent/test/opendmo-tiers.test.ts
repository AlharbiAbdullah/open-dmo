import { describe, expect, it } from "vitest";
import { AUTONOMOUS_HANDSHAKE_KEY, needsConfirmation } from "../src/opendmo/policy.ts";

// Write-ness is tool-definition metadata now (tools.ts `writes`); the
// matrix receives it as the `write` input.
const WRITE_TOOLS = ["filesystem.write", "activity.append"];
const READ_TOOLS = ["filesystem.read", "filesystem.list", "activity.read", "knowledge-base.lookup"];

function decide(overrides: Partial<Parameters<typeof needsConfirmation>[0]>) {
	return needsConfirmation({
		toolName: "filesystem.write",
		mode: "act",
		tier: "guarded",
		seenActionTypes: new Set<string>(),
		write: true,
		destructive: false,
		...overrides,
	});
}

describe("policy matrix: mode", () => {
	it("/ask blocks every write tool", () => {
		for (const toolName of WRITE_TOOLS) {
			const d = decide({ toolName, mode: "ask" });
			expect(d.allow).toBe(false);
		}
	});

	it("/ask allows read tools without confirmation", () => {
		for (const toolName of READ_TOOLS) {
			const d = decide({ toolName, mode: "ask", write: false });
			expect(d).toEqual({ allow: true, confirm: false });
		}
	});

	it("/act allows read tools without confirmation", () => {
		for (const toolName of READ_TOOLS) {
			expect(decide({ toolName, write: false })).toEqual({ allow: true, confirm: false });
		}
	});
});

describe("policy matrix: tiers in /act", () => {
	it("guarded confirms every write, never remembers", () => {
		const first = decide({ tier: "guarded" });
		expect(first.allow && first.confirm).toBe(true);
		if (first.allow && first.confirm) expect(first.remember).toBeUndefined();
		// Even with a populated seen-set, guarded still asks.
		const again = decide({ tier: "guarded", seenActionTypes: new Set(["filesystem.write"]) });
		expect(again.allow && again.confirm).toBe(true);
	});

	it("balanced confirms first of each action-type, then remembers", () => {
		const first = decide({ tier: "balanced" });
		expect(first.allow && first.confirm).toBe(true);
		if (first.allow && first.confirm) expect(first.remember).toBe("filesystem.write");
		const seen = new Set(["filesystem.write"]);
		expect(decide({ tier: "balanced", seenActionTypes: seen })).toEqual({ allow: true, confirm: false });
		// A different write action-type still asks.
		const other = decide({ tier: "balanced", toolName: "activity.append", seenActionTypes: seen });
		expect(other.allow && other.confirm).toBe(true);
	});

	it("autonomous asks once per session (handshake), then acts freely", () => {
		const first = decide({ tier: "autonomous" });
		expect(first.allow && first.confirm).toBe(true);
		if (first.allow && first.confirm) expect(first.remember).toBe(AUTONOMOUS_HANDSHAKE_KEY);
		const seen = new Set([AUTONOMOUS_HANDSHAKE_KEY]);
		expect(decide({ tier: "autonomous", seenActionTypes: seen })).toEqual({ allow: true, confirm: false });
		expect(decide({ tier: "autonomous", toolName: "activity.append", seenActionTypes: seen })).toEqual({
			allow: true,
			confirm: false,
		});
	});
});

describe("policy matrix: destructive override", () => {
	it("destructive always confirms in every tier, even with full memory", () => {
		const seen = new Set(["filesystem.write", "activity.append", AUTONOMOUS_HANDSHAKE_KEY]);
		for (const tier of ["guarded", "balanced", "autonomous"] as const) {
			const d = decide({ tier, destructive: true, seenActionTypes: seen });
			expect(d.allow && d.confirm).toBe(true);
			if (d.allow && d.confirm) expect(d.remember).toBeUndefined();
		}
	});

	it("destructive read-shaped tools still confirm (agent-declared destructive wins)", () => {
		const d = decide({ toolName: "knowledge-base.lookup", write: false, destructive: true, tier: "autonomous" });
		expect(d.allow && d.confirm).toBe(true);
	});

	it("destructive is blocked outright in /ask", () => {
		const d = decide({ mode: "ask", destructive: true });
		expect(d.allow).toBe(false);
	});
});

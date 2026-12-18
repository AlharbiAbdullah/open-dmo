import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { KERNEL_DEFAULT_POLICY, loadOfficePolicy, type OfficePolicy } from "../src/opendmo/office-policy.ts";
import { needsConfirmation, resolveTier } from "../src/opendmo/policy.ts";

const basePackDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "packs", "base");

let dir: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "opendmo-office-policy-"));
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

describe("loadOfficePolicy", () => {
	it("absent file means kernel defaults", () => {
		expect(loadOfficePolicy(dir)).toEqual(KERNEL_DEFAULT_POLICY);
	});

	it("the shipped skeleton (all comments) means kernel defaults", () => {
		expect(loadOfficePolicy(basePackDir)).toEqual(KERNEL_DEFAULT_POLICY);
	});

	it("parses a filled policy", () => {
		mkdirSync(join(dir, "system"), { recursive: true });
		writeFileSync(
			join(dir, "system", "policy.yaml"),
			'tier_ceiling:\n  "*": balanced\ndisabled_tools:\n  - filesystem.write\n',
		);
		const policy = loadOfficePolicy(dir);
		expect(policy.tier_ceiling?.["*"]).toBe("balanced");
		expect(policy.disabled_tools).toEqual(["filesystem.write"]);
	});

	it("rejects an invalid policy naming the file", () => {
		mkdirSync(join(dir, "system"), { recursive: true });
		writeFileSync(join(dir, "system", "policy.yaml"), 'tier_ceiling:\n  "*": maximum-overdrive\n');
		expect(() => loadOfficePolicy(dir)).toThrow(/policy\.yaml: invalid office policy/);
	});
});

describe("resolveTier precedence", () => {
	it("ceiling clamps personal config (never looser than policy)", () => {
		const policy: OfficePolicy = { tier_ceiling: { "*": "balanced" } };
		const resolved = resolveTier("guarded", "autonomous", policy, "governance");
		expect(resolved).toEqual({ tier: "balanced", clamped: true });
	});

	it("role-keyed ceiling wins over the wildcard", () => {
		const policy: OfficePolicy = { tier_ceiling: { "*": "autonomous", governance: "guarded" } };
		expect(resolveTier("balanced", "balanced", policy, "governance")).toEqual({ tier: "guarded", clamped: true });
		expect(resolveTier("balanced", "balanced", policy, "quality")).toEqual({ tier: "balanced", clamped: false });
	});

	it("floor raises the agent default", () => {
		const policy: OfficePolicy = { tier_floor: { "*": "balanced" } };
		expect(resolveTier("guarded", undefined, policy, "bi")).toEqual({ tier: "balanced", clamped: false });
	});

	it("a stricter personal choice beats the floor (personal may always be stricter)", () => {
		const policy: OfficePolicy = { tier_floor: { "*": "balanced" } };
		expect(resolveTier("balanced", "guarded", policy, "bi")).toEqual({ tier: "guarded", clamped: false });
	});

	it("kernel defaults resolve exactly like before policy existed", () => {
		expect(resolveTier(undefined, undefined, {}, "x")).toEqual({ tier: "guarded", clamped: false });
		expect(resolveTier("balanced", undefined, {}, "x")).toEqual({ tier: "balanced", clamped: false });
		expect(resolveTier("balanced", "autonomous", {}, "x")).toEqual({ tier: "autonomous", clamped: false });
	});
});

describe("needsConfirmation with office policy", () => {
	function decide(overrides: Partial<Parameters<typeof needsConfirmation>[0]>) {
		return needsConfirmation({
			toolName: "filesystem.write",
			mode: "act",
			tier: "autonomous",
			seenActionTypes: new Set(["session:handshake"]),
			write: true,
			destructive: false,
			...overrides,
		});
	}

	it("a policy-disabled tool is blocked with a reason naming policy.yaml", () => {
		const d = decide({ officePolicy: { disabled_tools: ["filesystem.write"] } });
		expect(d.allow).toBe(false);
		if (!d.allow) expect(d.reason).toContain("policy.yaml");
	});

	it("a policy-disabled tool is blocked even in /ask and even for read tools", () => {
		const d = decide({
			toolName: "knowledge-base.lookup",
			mode: "ask",
			write: false,
			officePolicy: { disabled_tools: ["knowledge-base.lookup"] },
		});
		expect(d.allow).toBe(false);
	});

	it("policy destructive additions force confirmation under every tier and full memory", () => {
		const seen = new Set(["filesystem.write", "activity.append", "session:handshake"]);
		for (const tier of ["guarded", "balanced", "autonomous"] as const) {
			const d = decide({
				tier,
				seenActionTypes: seen,
				officePolicy: { destructive_actions: ["filesystem.write"] },
			});
			expect(d.allow && d.confirm).toBe(true);
			if (d.allow && d.confirm) expect(d.remember).toBeUndefined();
		}
	});

	it("a registered writes:true tool is gated with zero policy.ts edits (name unknown to the module)", () => {
		// A tool policy.ts has never heard of: write-ness arrives as metadata.
		const d = needsConfirmation({
			toolName: "tasks.create",
			mode: "ask",
			tier: "guarded",
			seenActionTypes: new Set(),
			write: true,
			destructive: false,
		});
		expect(d.allow).toBe(false);
	});

	it("empty policy changes nothing", () => {
		expect(decide({ officePolicy: {} })).toEqual({ allow: true, confirm: false });
	});
});

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildPromptContext } from "../src/opendmo/capabilities.ts";
import { buildContext } from "../src/opendmo/context.ts";
import { renderSystemPrompt } from "../src/opendmo/prompt.ts";
import { scaffoldOfficeV2 } from "./opendmo-fixtures.ts";

// P5: prompt composition — capability charter + expertise + the department
// context (purpose, standing, manager, escalation) + the standing
// never-self-start invariant. Snapshotted per capability tier (a manager and
// an IC) against the fixture office.

const root = mkdtempSync(join(tmpdir(), "opendmo-prompt-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** A layer whose me.md employee matches the agent we pair with, for realistic prompts. */
function promptFor(employeeId: string, agentId: string): string {
	const dir = join(root, employeeId);
	scaffoldOfficeV2(dir, { employeeId, name: employeeId });
	const ctx = buildContext(dir);
	const agent = ctx.office.agents.get(agentId);
	if (!agent) throw new Error(`fixture missing agent ${agentId}`);
	return renderSystemPrompt(buildPromptContext(ctx, agent));
}

describe("manager capability (nora / bi-manager)", () => {
	const prompt = promptFor("nora", "nora.bi-data-analytics.bi-manager");

	it("carries department purpose, standing, manager, escalation, and the invariant", () => {
		expect(prompt).toContain("## Your department");
		expect(prompt).toContain("BI and Data Analytics:"); // department name + purpose
		expect(prompt).toContain("Your standing here: manager.");
		expect(prompt).toContain("Manager: Nora Almutairi.");
		expect(prompt).toContain("Escalates to: Strategy.");
		// never-self-start invariant, unconditional in BASE_IDENTITY
		expect(prompt).toContain("You never start work on your own initiative.");
	});

	it("includes the capability body and its resolved skill bodies", () => {
		expect(prompt).toContain("## Your capability");
		expect(prompt).toContain("### Your expertise");
	});

	it("matches the pinned shape", () => {
		expect(prompt).toMatchSnapshot();
	});
});

describe("IC capability (faisal / data-engineer)", () => {
	const prompt = promptFor("faisal", "faisal.data-management.data-engineer");

	it("carries its own department and member-level standing", () => {
		expect(prompt).toContain("Data Management:"); // department name + purpose
		expect(prompt).toContain("Your standing here: member.");
		expect(prompt).toContain("Manager: Abdullah Alharbi.");
		expect(prompt).toContain("Escalates to: Strategy.");
		expect(prompt).toContain("You never start work on your own initiative.");
	});

	it("matches the pinned shape", () => {
		expect(prompt).toMatchSnapshot();
	});
});

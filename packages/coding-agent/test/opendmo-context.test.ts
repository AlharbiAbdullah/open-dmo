import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildPromptContext } from "../src/opendmo/capabilities.ts";
import { buildContext } from "../src/opendmo/context.ts";
import { scaffoldOfficeV2 } from "./opendmo-fixtures.ts";

const tempRoot = mkdtempSync(join(tmpdir(), "opendmo-context-"));
let tempCount = 0;

afterAll(() => {
	rmSync(tempRoot, { recursive: true, force: true });
});

function scaffold(options?: Parameters<typeof scaffoldOfficeV2>[1]): string {
	return scaffoldOfficeV2(join(tempRoot, `case-${++tempCount}`), options);
}

describe("OpendmoContext v2", () => {
	it("composes the whole fixture office", () => {
		const ctx = buildContext(scaffold());
		expect(ctx.office.employees.size).toBe(8);
		expect(ctx.office.departments.size).toBe(5);
		expect(ctx.office.agents.size).toBe(15);
		expect(ctx.office.assets.size).toBe(4);
		expect(ctx.capabilities.size).toBe(15);
		expect(ctx.capabilityTree.root).toBe("cdo");
		expect(ctx.expertise.size).toBe(11);
		expect(ctx.admin.views?.manager_default).toBeTruthy();
		expect(ctx.mode).toBe("ask");
		expect(ctx.activeAgentId).toBeUndefined();
	});

	it("carries a valid active_agent_id", () => {
		const ctx = buildContext(scaffold({ activeAgentId: "abdullah.bi-data-analytics.bi-lead" }));
		expect(ctx.activeAgentId).toBe("abdullah.bi-data-analytics.bi-lead");
	});

	it("rejects an active_agent_id belonging to another employee", () => {
		const dir = scaffold({ activeAgentId: "salem.strategy.dmo-manager" });
		expect(() => buildContext(dir)).toThrow(/not one of your computed agents/);
	});

	it("rejects an employee_id missing from office/employees.yaml", () => {
		const dir = scaffold({ employeeId: "ghost" });
		expect(() => buildContext(dir)).toThrow(/employee_id "ghost" is not in office\/employees\.yaml/);
	});

	it("throws the full integrity list on a broken office", () => {
		const dir = scaffold();
		appendFileSync(
			join(dir, "departments", "strategy", "agents.yaml"),
			`  - id: omar.strategy.ghost
    employee_id: omar
    capability_id: ghost
    capacity: 1
    status: available
`,
		);
		expect(() => buildContext(dir)).toThrow(/integrity check failed[\s\S]*capability_id "ghost"/);
	});

	it("buildPromptContext bridges capability body + me v2 (no Roles line)", () => {
		const ctx = buildContext(scaffold({ activeAgentId: "abdullah.data-management.data-management-manager" }));
		const row = ctx.office.agents.get("abdullah.data-management.data-management-manager");
		if (!row) throw new Error("fixture row missing");
		const prompt = buildPromptContext(ctx, row);
		expect(prompt.agentBody).toContain("Data Management Manager");
		expect(prompt.me).toContain("Employee id: abdullah");
		expect(prompt.me).toContain("Paired agent: abdullah.data-management.data-management-manager");
		expect(prompt.me).not.toContain("Roles:");
	});

	it("skill bodies load into the prompt from day one (decisions.md)", () => {
		const ctx = buildContext(scaffold({ activeAgentId: "abdullah.bi-data-analytics.bi-lead" }));
		const row = ctx.office.agents.get("abdullah.bi-data-analytics.bi-lead");
		if (!row) throw new Error("fixture row missing");
		const prompt = buildPromptContext(ctx, row);
		expect(prompt.agentBody).toContain("### Your expertise");
		expect(prompt.agentBody).toContain("# SQL");
		expect(prompt.agentBody).toContain("# Semantic Modeling");
	});
});

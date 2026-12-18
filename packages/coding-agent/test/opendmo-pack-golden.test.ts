import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { loadAdmin } from "../src/opendmo/admin.ts";
import { buildCapabilityTree, loadCapabilities } from "../src/opendmo/capabilities.ts";
import { loadTemplates, templateOwner } from "../src/opendmo/deliverables.ts";
import { loadExpertise } from "../src/opendmo/expertise.ts";
import { loadKb } from "../src/opendmo/knowledge-base.ts";
import { checkOfficeIntegrity, loadOffice } from "../src/opendmo/office.ts";
import { loadOfficePolicy } from "../src/opendmo/office-policy.ts";
import { composePacks, discoverPacks, scanSkeletons } from "../src/opendmo/packs.ts";
import { loadWorkflows } from "../src/opendmo/workflows.ts";

/**
 * The golden pack test: the shipped base pack must load clean through every
 * P1 loader. This file is the machine-checked contract for pack CONTENT —
 * compose mechanics live in opendmo-packs.test.ts, entity overlays in
 * opendmo-entities.test.ts.
 */

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const hub = mkdtempSync(join(tmpdir(), "opendmo-pack-golden-"));
composePacks(discoverPacks(join(repoRoot, "packs")), hub);

afterAll(() => {
	rmSync(hub, { recursive: true, force: true });
});

const SHIPPED_CAPABILITIES = [
	"api-interoperability-specialist",
	"bi-analytics-manager",
	"cdo",
	"dashboard-reporting-developer",
	"data-access-governance-specialist",
	"data-catalog-glossary-specialist",
	"data-classification-manager",
	"data-custodian",
	"data-engineer",
	"data-governance-manager",
	"data-lineage-documentation-specialist",
	"data-masking-retention-specialist",
	"data-modeler",
	"data-owner",
	"data-platform-manager",
	"data-policy-standards-specialist",
	"data-product-value-specialist",
	"data-protection-officer",
	"data-quality-analyst",
	"data-quality-engineer",
	"data-quality-manager",
	"data-sharing-agreement-specialist",
	"data-sharing-manager",
	"data-steward",
	"data-strategy-performance-manager",
	"dataops-engineer",
	"dmo-director",
	"dmo-pmo-coordinator",
	"foi-officer",
	"integration-standards-architect",
	"lead-data-architect",
	"master-data-specialist",
	"mdm-manager",
	"metadata-catalog-manager",
	"ndmo-compliance-specialist",
	"open-data-manager",
	"open-data-portal-specialist",
	"pdpl-compliance-specialist",
	"privacy-impact-rights-specialist",
	"reference-data-analyst",
];

const SHIPPED_SKILLS = [
	"access-review-recertification",
	"adoption-measurement",
	"anonymization-publishing",
	"api-interoperability",
	"architecture-review",
	"breach-response",
	"business-glossary",
	"canonical-data-standards",
	"change-management",
	"classification-labeling",
	"compliance-assessment",
	"consent-management",
	"controls-audit-evidence",
	"cost-capacity-management",
	"cross-border-transfer",
	"custodianship-controls",
	"dashboard-design",
	"dashboard-ux",
	"data-access-governance",
	"data-architecture",
	"data-classification",
	"data-culture-literacy",
	"data-discovery",
	"data-exchange-security",
	"data-issue-triage",
	"data-lineage",
	"data-masking-techniques",
	"data-modeling",
	"data-product-value",
	"data-profiling",
	"data-quality",
	"data-sharing-agreements",
	"data-storytelling",
	"data-strategy-development",
	"data-subject-rights",
	"data-valuation",
	"dataops",
	"dlp-controls",
	"documentation-practice",
	"domain-ownership-model",
	"dq-dimensions-metrics",
	"dq-monitoring-alerting",
	"dq-rules-engineering",
	"environment-management",
	"etl",
	"executive-reporting",
	"foi-request-handling",
	"golden-record-design",
	"governance-operating-model",
	"hierarchy-management",
	"impact-analysis",
	"integration-patterns",
	"interoperability-standards",
	"issue-remediation-tracking",
	"kpi-design",
	"master-reference-data",
	"match-merge-survivorship",
	"maturity-assessment",
	"mdm-tooling-operations",
	"metadata-catalog",
	"metadata-standards",
	"metric-governance",
	"national-platform-integration",
	"ndmo",
	"office-queries",
	"open-data",
	"open-data-licensing",
	"operating-model-design",
	"oracle",
	"pdpl",
	"pipeline-orchestration",
	"platform-reliability",
	"pmo-governance",
	"policy-drafting",
	"portal-operations",
	"portfolio-prioritization",
	"privacy-by-design",
	"privacy-impact",
	"reference-data-operations",
	"regulatory-mapping",
	"remediation-planning",
	"retention-disposal",
	"root-cause-analysis",
	"ropa-management",
	"self-service-enablement",
	"semantic-modeling",
	"sharing-request-triage",
	"sql",
	"stakeholder-management",
	"standards-management",
	"stewardship-operations",
	"strategy-planning",
	"streaming-ingestion",
	"target-state-architecture",
	"warehouse-lakehouse-design",
];

const WORKFLOW_NAMES = new Set([
	"task",
	"source-onboarding",
	"pipeline-build",
	"classification-review",
	"collection-plan",
	"data-sharing-request",
	"dashboard-build",
	"executive-report",
	"metric-definition",
	"policy-draft",
	"stewardship-record",
	"strategy-initiative",
]);

const capabilities = loadCapabilities(hub);
const expertise = loadExpertise(hub);

describe("capabilities: the shipped shelf", () => {
	it("ships exactly the 40 locked capabilities", () => {
		expect([...capabilities.keys()].sort()).toEqual(SHIPPED_CAPABILITIES);
	});

	it("tree roots at cdo with no orphans or cycles", () => {
		expect(buildCapabilityTree(capabilities).root).toBe("cdo");
	});

	it("every parent and reports_to_capability resolves to a shipped capability", () => {
		for (const capability of capabilities.values()) {
			if (capability.parent !== null) {
				expect(capabilities.has(capability.parent), `${capability.name} parent`).toBe(true);
			}
			if (capability.reports_to_capability !== null) {
				expect(capabilities.has(capability.reports_to_capability), `${capability.name} reports_to`).toBe(true);
			}
		}
	});

	it("every expertise[] entry resolves to a shipped note", () => {
		for (const capability of capabilities.values()) {
			for (const note of capability.expertise) {
				expect(expertise.has(note), `${capability.name} → ${note}`).toBe(true);
			}
		}
	});

	it("every workflows[] entry is task or a shipped skeleton name", () => {
		for (const capability of capabilities.values()) {
			for (const workflow of capability.workflows) {
				expect(WORKFLOW_NAMES.has(workflow), `${capability.name} → ${workflow}`).toBe(true);
			}
		}
	});

	it("quality and security stay removed (orphan rule)", () => {
		expect(capabilities.has("quality")).toBe(false);
		expect(capabilities.has("security")).toBe(false);
	});
});

describe("expertise: the shipped taxonomy", () => {
	it("ships exactly the 95 locked expertise notes", () => {
		expect([...expertise.keys()].sort()).toEqual(SHIPPED_SKILLS);
	});

	it("used-by lists agree with capability expertise[] — both sides of one mapping", () => {
		for (const [id, body] of expertise) {
			const section = /## Used by\n([\s\S]*?)(?:\n## |$)/.exec(body);
			expect(section, `${id} has a ## Used by section`).toBeTruthy();
			const usedBy = (section as RegExpExecArray)[1]
				.split("\n")
				.map((line) => line.trim())
				.filter((line) => line.startsWith("- "))
				.map((line) => line.slice(2).trim())
				.sort();
			const listing = [...capabilities.values()]
				.filter((capability) => capability.expertise.includes(id))
				.map((capability) => capability.name)
				.sort();
			expect(usedBy, `skill ${id}`).toEqual(listing);
		}
	});
});

const SKELETON_WORKFLOWS = [
	"classification-review",
	"collection-plan",
	"dashboard-build",
	"data-sharing-request",
	"executive-report",
	"metric-definition",
	"pipeline-build",
	"policy-draft",
	"source-onboarding",
	"stewardship-record",
	"strategy-initiative",
];

describe("workflows: filled task, skeleton domains", () => {
	const workflows = loadWorkflows(hub);

	it("loads exactly task — skeletons skipped, dispatch gone", () => {
		expect([...workflows.keys()]).toEqual(["task"]);
		expect(readdirSync(join(hub, "knowledge-base", "workflows")).sort()).toEqual(
			[...SKELETON_WORKFLOWS, "task"].map((name) => `${name}.yaml`).sort(),
		);
	});

	it("task speaks only the by: vocabulary, human gate on approve, review marked", () => {
		const task = workflows.get("task");
		if (!task) throw new Error("task missing");
		const terms = new Set(task.transitions.map((t) => t.by));
		expect([...terms].sort()).toEqual(["assignee", "department", "lead+"]);
		expect(task.transitions.find((t) => t.action === "approve")?.human).toBe(true);
		expect(task.review_states).toEqual(["review"]);
	});
});

describe("admin: shipped defaults", () => {
	const admin = loadAdmin(hub);

	it("ships manager_default and employee_default with the locked colors", () => {
		expect(Object.keys(admin.views ?? {}).sort()).toEqual(["employee_default", "manager_default"]);
		expect(admin.views?.manager_default.show).toEqual([
			"own",
			"backlog",
			"upstream",
			"downstream",
			"approvals",
			"blocked",
		]);
		expect(admin.views?.manager_default.colors).toEqual({
			upstream: "teal",
			downstream: "blue",
			own: "neutral",
			blocked: "red",
			overdue: "amber",
		});
	});

	it("ships the status vocabulary", () => {
		expect(admin.statuses?.task_overlays).toEqual([
			"blocked",
			"needs-approval",
			"overdue",
			"escalated",
			"waiting-for-input",
		]);
		expect(admin.statuses?.agent_statuses).toEqual(["available", "out-of-office", "unavailable"]);
	});
});

describe("templates, kb, policy", () => {
	it("templates load; owner and approvers are shipped capability ids", () => {
		const templates = loadTemplates(hub, { workflows: loadWorkflows(hub) });
		expect(templates.size).toBeGreaterThan(0);
		for (const template of templates.values()) {
			const owner = templateOwner(template);
			if (owner !== undefined) expect(SHIPPED_CAPABILITIES, `owner of ${template.id}`).toContain(owner);
			for (const approver of template.approvers ?? []) {
				expect(SHIPPED_CAPABILITIES, `approver of ${template.id}`).toContain(approver);
			}
		}
	});

	it("kb loads; policy skeleton means kernel defaults", () => {
		expect(loadKb(hub).frameworks.size).toBeGreaterThan(0);
		expect(loadOfficePolicy(hub)).toEqual({});
	});
});

describe("skeleton inventory + dead ids", () => {
	it("scanSkeletons returns exactly the intended FILL-ME list", () => {
		// The office itself ships FILLED (13 departments, 91 placeholder seats);
		// only the entity-identity files remain the admin's setup TODO.
		expect(scanSkeletons(hub)).toEqual([
			"knowledge-base/contacts.yaml",
			"knowledge-base/domains.yaml",
			"system/entity.md",
			"system/llm.yaml",
			"system/policy.yaml",
		]);
	});

	it("no dead role id survives anywhere in the composed hub", () => {
		const offenders: string[] = [];
		const walk = (rel: string) => {
			for (const entry of readdirSync(join(hub, rel), { withFileTypes: true })) {
				const relPath = rel ? `${rel}/${entry.name}` : entry.name;
				if (entry.isDirectory()) walk(relPath);
				else {
					const content = readFileSync(join(hub, relPath), "utf8");
					if (
						content.includes("dmo_manager") ||
						content.includes("management_id:") ||
						content.includes("reports_to_agent_id") ||
						content.includes("seniority:")
					)
						offenders.push(relPath);
				}
			}
		};
		walk("");
		expect(offenders).toEqual([]);
	});
});

/** M3's uncomment convention: strip exactly one leading "# " per line — content goes live, ## headers stay comments. */
function uncomment(content: string): string {
	return content
		.split("\n")
		.map((line) => line.replace(/^# /, ""))
		.join("\n");
}

describe("the shipped office: the pack composes to a working 91-seat org", () => {
	it("loadOffice + checkOfficeIntegrity pass straight off the composed hub", () => {
		const office = loadOffice(hub);
		expect(office.employees.size).toBe(91);
		expect(office.agents.size).toBe(91);
		// 13 working departments + opendmo-administration (ships empty; hub
		// create seeds its admins).
		expect(office.departments.size).toBe(14);
		expect(office.homeDepartment("4101")).toBe("cdo-office-data-strategy-performance");
		expect(office.rootDepartments()).toEqual(["cdo-office-data-strategy-performance"]);
		expect(checkOfficeIntegrity(office, capabilities, expertise)).toEqual([]);
	});

	it("each domain workflow skeleton loads once uncommented", () => {
		const adopted = mkdtempSync(join(tmpdir(), "opendmo-skeleton-workflows-"));
		try {
			mkdirSync(join(adopted, "knowledge-base", "workflows"), { recursive: true });
			for (const name of SKELETON_WORKFLOWS) {
				writeFileSync(
					join(adopted, "knowledge-base", "workflows", `${name}.yaml`),
					uncomment(readFileSync(join(hub, "knowledge-base", "workflows", `${name}.yaml`), "utf8")),
				);
			}
			expect([...loadWorkflows(adopted).keys()].sort()).toEqual(SKELETON_WORKFLOWS);
		} finally {
			rmSync(adopted, { recursive: true, force: true });
		}
	});
});

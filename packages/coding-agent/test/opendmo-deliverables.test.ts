import { mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { readActivity } from "../src/opendmo/activity.ts";
import {
	currentVersion,
	detectDirectEdit,
	loadDeliverable,
	loadTemplates,
	reviewFilesFor,
	signDeliverable,
	templateOwner,
	writeDeliverable,
} from "../src/opendmo/deliverables.ts";
import { loadWorkflows } from "../src/opendmo/workflows.ts";

const seedDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "packs", "base");
const layer = mkdtempSync(join(tmpdir(), "opendmo-deliv-"));

/**
 * Does output/<id>/current point at <target>? A relative symlink normally;
 * on Windows without symlink rights, platform.ts substitutes a copy — then
 * "points at" means "carries the same content".
 */
function currentPointsAt(dir: string, target: string): boolean {
	const link = join(dir, "current");
	try {
		return readlinkSync(link) === target;
	} catch {
		return readFileSync(link, "utf8") === readFileSync(join(dir, target), "utf8");
	}
}

afterAll(() => {
	rmSync(layer, { recursive: true, force: true });
});

describe("templates (shipped seed)", () => {
	it("loads governance-policy EN + AR with manifest, sections, citations", () => {
		const templates = loadTemplates(seedDir, { workflows: loadWorkflows(seedDir) });
		const en = templates.get("governance-policy");
		const ar = templates.get("governance-policy-ar");
		expect(en && templateOwner(en)).toBe("data-governance-manager");
		expect(en?.approvers).toContain("cdo");
		expect(en?.workflow).toBe("task");
		expect(en?.required_sections).toContain("policy_statements");
		expect(en?.body).toContain("OPEN-DMO-GOV-004.1");
		expect(ar?.body).toContain("سياسة حوكمة البيانات");
	});

	it("legacy `agent:` key still resolves as the owner", () => {
		const dir = mkdtempSync(join(tmpdir(), "opendmo-tmpl-legacy-"));
		mkdirSync(join(dir, "system", "templates"), { recursive: true });
		writeFileSync(
			join(dir, "system", "templates", "old.md"),
			"---\nid: old-style\nagent: data-steward\n---\n\nBody.\n",
		);
		const template = loadTemplates(dir).get("old-style");
		expect(template && templateOwner(template)).toBe("data-steward");
		rmSync(dir, { recursive: true, force: true });
	});

	it("broken frontmatter throws with the file path (no silent skip)", () => {
		const dir = mkdtempSync(join(tmpdir(), "opendmo-tmpl-broken-"));
		mkdirSync(join(dir, "system", "templates"), { recursive: true });
		writeFileSync(join(dir, "system", "templates", "broken.md"), "No frontmatter at all.\n");
		expect(() => loadTemplates(dir)).toThrow(/broken\.md: missing frontmatter/);
		writeFileSync(join(dir, "system", "templates", "broken.md"), "---\nowner: data-steward\n---\n\nNo id.\n");
		expect(() => loadTemplates(dir)).toThrow(/broken\.md: invalid template frontmatter/);
		rmSync(dir, { recursive: true, force: true });
	});

	it("an unknown workflow reference is caught when workflows are supplied", () => {
		const dir = mkdtempSync(join(tmpdir(), "opendmo-tmpl-wf-"));
		mkdirSync(join(dir, "system", "templates"), { recursive: true });
		writeFileSync(join(dir, "system", "templates", "t.md"), "---\nid: t\nworkflow: ghost-flow\n---\n\nBody.\n");
		expect(() => loadTemplates(dir, { workflows: new Map() })).toThrow(/unknown workflow "ghost-flow"/);
		rmSync(dir, { recursive: true, force: true });
	});
});

describe("approver-gated sign-off", () => {
	const gated = mkdtempSync(join(tmpdir(), "opendmo-deliv-gated-"));
	mkdirSync(join(gated, "system", "templates"), { recursive: true });
	writeFileSync(
		join(gated, "system", "templates", "classification-report.md"),
		"---\nid: classification-report\nowner: data-classification-specialist\napprovers: [cdo, dmo-manager]\n---\n\n# Classification report\n",
	);
	writeDeliverable(gated, {
		deliverable: "classification-report",
		body: "# Q3 classification report",
		authoredBy: "data-classification-specialist-agent",
	});

	afterAll(() => {
		rmSync(gated, { recursive: true, force: true });
	});

	it("a signer holding none of the approver roles is refused, naming them", () => {
		expect(() =>
			signDeliverable(gated, {
				deliverable: "classification-report",
				signedBy: "Maha Alotaibi",
				signerRoles: ["data-classification-specialist"],
			}),
		).toThrow(/requires one of: cdo, dmo-manager/);
	});

	it("a signer holding an approver role succeeds", () => {
		const result = signDeliverable(gated, {
			deliverable: "classification-report",
			signedBy: "Salem Alqahtani",
			signerRoles: ["dmo-manager"],
		});
		expect(result.version).toBe(1);
		expect(loadDeliverable(gated, "classification-report")?.meta.signed_by).toBe("Salem Alqahtani");
	});
});

describe("versioning + sign-off", () => {
	it("v1 draft: frontmatter, current symlink, activity entry", () => {
		const { version } = writeDeliverable(layer, {
			deliverable: "governance-policy",
			body: "# Data Governance Policy\n\n## 1. Purpose\nImplements OPEN-DMO-GOV-002 (NDMO-DG.2.1).",
			authoredBy: "governance-agent",
		});
		expect(version).toBe(1);
		const current = loadDeliverable(layer, "governance-policy");
		expect(current?.meta.status).toBe("draft");
		expect(current?.meta.authored_by).toBe("governance-agent");
		expect(currentPointsAt(join(layer, "system", "output", "governance-policy"), "v1.md")).toBe(true);
		expect(readActivity(layer, { action: "draft_written" })).toHaveLength(1);
	});

	it("v2 revision moves current, keeps v1 in place", () => {
		const { version } = writeDeliverable(layer, {
			deliverable: "governance-policy",
			body: "# Data Governance Policy (revised)\n\nNarrowed to HR data.",
			authoredBy: "governance-agent",
		});
		expect(version).toBe(2);
		expect(currentVersion(layer, "governance-policy")).toBe(2);
		expect(loadDeliverable(layer, "governance-policy", 1)?.meta.version).toBe(1);
		expect(currentPointsAt(join(layer, "system", "output", "governance-policy"), "v2.md")).toBe(true);
	});

	it("sign: status → signed in place, activity logged, no folder moves", () => {
		const result = signDeliverable(layer, { deliverable: "governance-policy", signedBy: "Sara Alharbi" });
		expect(result.version).toBe(2);
		expect(result.preservedEdit).toBe(false);
		const signed = loadDeliverable(layer, "governance-policy");
		expect(signed?.meta.status).toBe("signed");
		expect(signed?.meta.signed_by).toBe("Sara Alharbi");
		expect(readActivity(layer, { action: "deliverable_signed" })).toHaveLength(1);
	});

	it("direct edit is detected and preserved as a new human-authored version on sign", () => {
		writeDeliverable(layer, {
			deliverable: "classification-standard",
			body: "Draft standard.",
			authoredBy: "governance-agent",
		});
		const path = join(layer, "system", "output", "classification-standard", "v1.md");
		writeFileSync(path, readFileSync(path, "utf8").replace("Draft standard.", "Draft standard, hand-tightened."));
		expect(detectDirectEdit(layer, "classification-standard")).toBe(true);

		const result = signDeliverable(layer, { deliverable: "classification-standard", signedBy: "Sara Alharbi" });
		expect(result.preservedEdit).toBe(true);
		expect(result.version).toBe(2);
		const signed = loadDeliverable(layer, "classification-standard");
		expect(signed?.meta.authored_by).toBe("Sara Alharbi");
		expect(signed?.body).toContain("hand-tightened");
	});

	it("signing a nonexistent deliverable fails plainly", () => {
		expect(() => signDeliverable(layer, { deliverable: "ghost", signedBy: "x" })).toThrow(/no deliverable/i);
	});

	it("review files (revision path 3) are discoverable", () => {
		writeFileSync(
			join(layer, "system", "output", "governance-policy", "review-v2.md"),
			"# Security review\nClassification levels must align to the entity ruling.",
		);
		expect(reviewFilesFor(layer, "governance-policy")).toHaveLength(1);
	});
});

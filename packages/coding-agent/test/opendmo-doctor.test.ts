import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { initClient, initHub, runDoctor, runOfficeDoctor } from "../src/opendmo/cli.ts";
import { renderProviderConfig, writeConfig } from "../src/opendmo/config.ts";
import { officeContentChecks } from "../src/opendmo/doctor.ts";
import { scanSkeletons } from "../src/opendmo/packs.ts";
import { createTask } from "../src/opendmo/tasks.ts";
import { overlayOfficeV2 } from "./opendmo-fixtures.ts";

const root = mkdtempSync(join(tmpdir(), "opendmo-doctor-"));
const hubPath = join(root, "hub.git");
const officeDir = join(root, "home", ".open-dmo");

let llmServer: Server;
let llmEndpoint: string;

function officeConfig(endpoint: string) {
	return {
		version: 1,
		llm: { provider: "openai_compat", endpoint, model: "test-model" },
		sync: { remote: hubPath, branch: "main" },
	};
}

beforeAll(async () => {
	initHub(hubPath);
	initClient({
		remote: hubPath,
		me: { name: "Dana Quality", employee_id: "quality" },
		dir: officeDir,
	});
	// The CDO's setup step: fill every shipped skeleton (doctor flags them until then).
	for (const skeleton of scanSkeletons(officeDir)) {
		const filled = readFileSync(join(officeDir, skeleton), "utf8").replaceAll("FILL-ME", "filled-for-test");
		writeFileSync(join(officeDir, skeleton), filled);
	}
	llmServer = createServer((request, response) => {
		if (request.url?.endsWith("/models")) {
			response.setHeader("content-type", "application/json");
			response.end(JSON.stringify({ data: [{ id: "test-model" }] }));
		} else {
			response.statusCode = 404;
			response.end();
		}
	});
	await new Promise<void>((resolve) => llmServer.listen(0, "127.0.0.1", resolve));
	const address = llmServer.address();
	if (typeof address === "object" && address) {
		llmEndpoint = `http://127.0.0.1:${address.port}/v1`;
	}
});

afterAll(async () => {
	await new Promise((resolve) => llmServer.close(resolve));
	rmSync(root, { recursive: true, force: true });
});

function byName(checks: Awaited<ReturnType<typeof runDoctor>>, name: string) {
	const check = checks.find((entry) => entry.name === name);
	if (!check) throw new Error(`no ${name} check`);
	return check;
}

describe("opendmo doctor", () => {
	it("all green with a joined office, reachable hub, answering endpoint", async () => {
		writeConfig(officeDir, officeConfig(llmEndpoint));
		renderProviderConfig(officeDir);
		const checks = await runDoctor(officeDir);
		expect(byName(checks, "git").ok).toBe(true);
		expect(byName(checks, "office").ok).toBe(true);
		expect(byName(checks, "hub").ok).toBe(true);
		expect(byName(checks, "llm").ok).toBe(true);
		expect(byName(checks, "llm").detail).toContain("test-model available");
		expect(byName(checks, "opendmo").detail).toMatch(/version \d/);
		expect(checks.every((check) => check.ok)).toBe(true);
		// The pack now ships a FILLED office (13 departments, 91 seats) — the
		// content checks run against the seeded hub and come back green.
		const content = officeContentChecks(officeDir);
		expect(content.length).toBeGreaterThan(0);
		expect(content.every((check) => check.ok)).toBe(true);
	});

	it("names the llm check when the endpoint is down", async () => {
		writeConfig(officeDir, officeConfig("http://127.0.0.1:1/v1"));
		const checks = await runDoctor(officeDir);
		const llm = byName(checks, "llm");
		expect(llm.ok).toBe(false);
		expect(llm.detail).toContain("unreachable");
		expect(checks.some((check) => !check.ok)).toBe(true);
		// restore the good endpoint for any later test
		writeConfig(officeDir, officeConfig(llmEndpoint));
	});

	it("points an unjoined machine at employee create", async () => {
		const checks = await runDoctor(join(root, "nowhere", ".open-dmo"));
		const office = byName(checks, "office");
		expect(office.ok).toBe(false);
		expect(office.detail).toContain("employee create");
		expect(byName(checks, "hub").detail).toContain("skipped");
		expect(byName(checks, "skeletons").detail).toContain("skipped");
	});

	it("flags an unfilled skeleton by name until the office fills it", async () => {
		const domains = join(officeDir, "knowledge-base", "domains.yaml");
		const filled = readFileSync(domains, "utf8");
		writeFileSync(domains, `${filled}\n# one more area\nextra: FILL-ME\n`);
		const checks = await runDoctor(officeDir);
		const skeletons = byName(checks, "skeletons");
		// Advisory, never a failure: FILL-ME files are the setup TODO list.
		expect(skeletons.ok).toBe(false);
		expect(skeletons.warn).toBe(true);
		expect(skeletons.detail).toContain("your setup TODO");
		expect(skeletons.detail).toContain("knowledge-base/domains.yaml");
		writeFileSync(domains, filled);
		expect(byName(await runDoctor(officeDir), "skeletons").ok).toBe(true);
	});
});

describe("opendmo doctor --office (content dir, no join)", () => {
	it("runs the dir-scoped groups against a plain office checkout", () => {
		// officeDir doubles as a plain content dir here — runOfficeDoctor must
		// not touch me.md/config.yaml or the network.
		const checks = runOfficeDoctor(officeDir);
		const names = checks.map((check) => check.name);
		expect(names).toContain("skeletons");
		expect(names).toContain("content");
		expect(names).not.toContain("office");
		expect(names).not.toContain("hub");
		expect(names).not.toContain("llm");
		expect(byName(checks, "skeletons").ok).toBe(true);
		expect(byName(checks, "content").ok).toBe(true);
	});

	it("fails on a dangling reference in an edited office", () => {
		const editedDir = join(root, "edited-office");
		cpSync(officeDir, editedDir, { recursive: true });
		overlayOfficeV2(editedDir);
		expect(runOfficeDoctor(editedDir).every((check) => check.ok || check.warn)).toBe(true);
		// break it: a branch agent row pointing at a person who left the roster
		const agentsPath = join(editedDir, "departments", "bi-data-analytics", "agents.yaml");
		writeFileSync(agentsPath, readFileSync(agentsPath, "utf8").replaceAll("employee_id: nora", "employee_id: ghost"));
		const broken = runOfficeDoctor(editedDir);
		expect(broken.some((check) => !check.ok && !check.warn)).toBe(true);
	});
});

describe("office-content checks (v2 office)", () => {
	const v2Root = mkdtempSync(join(tmpdir(), "opendmo-doctor-v2-"));
	const template = join(v2Root, "template", ".open-dmo");
	initHub(join(v2Root, "hub.git"));
	initClient({
		remote: join(v2Root, "hub.git"),
		me: { name: "Abdullah Alharbi", employee_id: "abdullah" },
		dir: template,
	});
	overlayOfficeV2(template); // real workflows/task.yaml from the pack + fixture office
	afterAll(() => rmSync(v2Root, { recursive: true, force: true }));

	let counter = 0;
	/** A fresh copy of the pristine v2 layer per test, so mutations don't bleed. */
	function layer(): string {
		const dir = join(v2Root, `layer-${counter++}`);
		cpSync(template, dir, { recursive: true });
		return dir;
	}
	const named = (dir: string, name: string) => {
		const check = officeContentChecks(dir).find((c) => c.name === name);
		if (!check) throw new Error(`no ${name} check`);
		return check;
	};
	const hardFailures = (dir: string) => officeContentChecks(dir).filter((c) => !c.ok && !c.warn);
	const patch = (dir: string, rel: string, from: string, to: string) => {
		const path = join(dir, rel);
		writeFileSync(path, readFileSync(path, "utf8").replace(from, to));
	};
	const TS = "2026-07-05T10:00:00.000Z";

	it("a clean v2 office has zero hard failures", () => {
		const dir = layer();
		expect(hardFailures(dir)).toEqual([]);
		expect(named(dir, "referential").ok).toBe(true);
		expect(named(dir, "task-owners").ok).toBe(true);
	});

	it("referential: an asset owner who is not an employee fails naming the asset", () => {
		const dir = layer();
		patch(dir, "departments/data-management/assets.yaml", "owner: abdullah", "owner: ghost");
		const check = named(dir, "referential");
		expect(check.ok).toBe(false);
		expect(check.detail).toContain('asset "data-platform": owner "ghost"');
	});

	it("task-owners: a task whose triple matches no agent fails naming it", () => {
		const dir = layer();
		// omar exists, data-governance exists, bi-developer capability exists — but
		// omar has no bi-developer agent in data-governance (creation-ahead-of-hiring).
		createTask(dir, {
			title: "Orphan",
			ownerEmployeeId: "omar",
			departmentId: "data-governance",
			capabilityId: "bi-developer",
			createdByEmployeeId: "salem",
			idActor: "Salem Alqahtani",
			ts: TS,
		});
		const check = named(dir, "task-owners");
		expect(check.ok).toBe(false);
		expect(check.detail).toContain("no bi-developer agent in data-governance");
	});

	it("task-owners: a DONE task owned by a departed hat is history, not breakage (S90)", () => {
		const dir = layer();
		const id = createTask(dir, {
			title: "Closed before she left",
			ownerEmployeeId: "omar",
			departmentId: "data-governance",
			capabilityId: "bi-developer",
			createdByEmployeeId: "salem",
			idActor: "Salem Alqahtani",
			ts: TS,
		}).id;
		// The card reached a terminal state while the hat still existed; only
		// the yaml state matters to the check, so set it directly.
		patch(dir, `system/tasks/${id}.yaml`, "state: queued", "state: done");
		expect(named(dir, "task-owners").ok).toBe(true);
	});

	it("task-workflows: an unknown workflow and an unknown state both fail", () => {
		const dir = layer();
		const id = createTask(dir, {
			title: "Bad workflow",
			departmentId: "data-governance",
			capabilityId: "data-governance-specialist",
			createdByEmployeeId: "salem",
			idActor: "Salem Alqahtani",
			ts: TS,
		}).id;
		patch(dir, `system/tasks/${id}.yaml`, "workflow: task", "workflow: no-such-workflow");
		expect(named(dir, "task-workflows").detail).toContain('unknown workflow "no-such-workflow"');

		const dir2 = layer();
		const id2 = createTask(dir2, {
			title: "Bad state",
			departmentId: "data-governance",
			capabilityId: "data-governance-specialist",
			createdByEmployeeId: "salem",
			idActor: "Salem Alqahtani",
			ts: TS,
		}).id;
		patch(dir2, `system/tasks/${id2}.yaml`, "state: queued", "state: bogus");
		expect(named(dir2, "task-workflows").detail).toContain('state "bogus"');
	});

	it("task-refs: a dangling handoff ref fails naming both ids", () => {
		const dir = layer();
		const id = createTask(dir, {
			title: "Dangling",
			departmentId: "data-governance",
			capabilityId: "data-governance-specialist",
			createdByEmployeeId: "salem",
			idActor: "Salem Alqahtani",
			ts: TS,
			refs: ["handoff-to:ghost-id"],
		}).id;
		const check = named(dir, "task-refs");
		expect(check.ok).toBe(false);
		expect(check.detail).toContain(id);
		expect(check.detail).toContain("ghost-id");
	});

	it("wip: exceeding a department's wip_limit warns (advisory), never a hard failure", () => {
		const dir = layer();
		patch(dir, "departments/data-governance/department.yaml", "wip_limit: 10", "wip_limit: 1");
		for (const title of ["W1", "W2"]) {
			createTask(dir, {
				title,
				departmentId: "data-governance",
				capabilityId: "data-governance-specialist",
				createdByEmployeeId: "salem",
				idActor: "Salem Alqahtani",
				ts: TS,
			});
		}
		const wip = named(dir, "wip");
		expect(wip.ok).toBe(false);
		expect(wip.warn).toBe(true);
		expect(wip.detail).toContain("data-governance 2/1");
		expect(hardFailures(dir)).toEqual([]);
	});

	it("referential: an agent whose employee does not exist surfaces via checkOfficeIntegrity", () => {
		const dir = layer();
		patch(dir, "departments/data-governance/agents.yaml", "employee_id: sara", "employee_id: ghost");
		const check = named(dir, "referential");
		expect(check.ok).toBe(false);
		expect(check.detail).toContain('employee_id "ghost"');
	});

	it("never throws: a malformed workflow/task/capability becomes a failing row, not a crash", () => {
		// Broken workflow yaml.
		const wfDir = layer();
		writeFileSync(join(wfDir, "knowledge-base", "workflows", "task.yaml"), "name: task\nstates: [only-one\n"); // invalid yaml
		expect(() => officeContentChecks(wfDir)).not.toThrow();
		expect(officeContentChecks(wfDir).find((c) => c.name === "task-workflows")?.ok).toBe(false);

		// Broken task file (schema-invalid).
		const tDir = layer();
		createTask(tDir, {
			title: "T",
			departmentId: "data-governance",
			capabilityId: "data-governance-specialist",
			createdByEmployeeId: "salem",
			idActor: "Salem Alqahtani",
			ts: TS,
		});
		const taskFile = readFileSync(join(tDir, "knowledge-base", "workflows", "task.yaml"), "utf8"); // touch to ensure dir exists
		expect(taskFile).toContain("name: task");
		writeFileSync(join(tDir, "system", "tasks", "broken.yaml"), "not: a valid task\n");
		expect(() => officeContentChecks(tDir)).not.toThrow();
		expect(officeContentChecks(tDir).find((c) => c.name === "task-owners")?.ok).toBe(false);

		// Broken capability frontmatter.
		const cDir = layer();
		writeFileSync(join(cDir, "knowledge-base", "capabilities", "data-engineer.md"), "no frontmatter here");
		expect(() => officeContentChecks(cDir)).not.toThrow();
		expect(officeContentChecks(cDir).find((c) => c.name === "referential")?.ok).toBe(false);
	});

	it("an office that will not load for a non-skeleton reason surfaces as office-graph", () => {
		const dir = layer();
		// Duplicate an employee id — loadOffice throws (not a skeleton message).
		// abdullah's home is data-management; redefining him in governance
		// violates one-home-department-per-person.
		patch(
			dir,
			"departments/data-governance/employees.yaml",
			"  - id: maha",
			"  - id: abdullah\n    name: Dup\n    authority: member\n    status: active\n  - id: maha",
		);
		const checks = officeContentChecks(dir);
		expect(checks).toHaveLength(1);
		expect(checks[0].name).toBe("office-graph");
		expect(checks[0].ok).toBe(false);
	});
});

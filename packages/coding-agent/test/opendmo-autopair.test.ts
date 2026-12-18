import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import spawn from "cross-spawn";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { initClient, initHub } from "../src/opendmo/cli.ts";
import { loadMe } from "../src/opendmo/config.ts";
import { officeV2Dir } from "./opendmo-fixtures.ts";

// A fresh join with exactly one computed agent should land ready to work
// (paired), not "not paired". Two or more agents stay a deliberate switch.
// The office-v2 fixture gives both: khalid has one agent, sara has two.

const root = mkdtempSync(join(tmpdir(), "opendmo-autopair-"));
const hubPath = join(root, "hub.git");

function git(args: string[], cwd: string): void {
	const r = spawn.sync("git", args, { cwd, encoding: "utf8" });
	if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
}

beforeAll(() => {
	// Scaffold a valid hub, then replace its office with the fixture office.
	initHub(hubPath);
	const seed = join(root, "seed");
	git(["clone", hubPath, seed], root);
	for (const sub of ["departments", "knowledge-base", "system"]) {
		rmSync(join(seed, sub), { recursive: true, force: true });
		cpSync(join(officeV2Dir(), sub), join(seed, sub), { recursive: true });
	}
	git(["add", "-A"], seed);
	git(["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-m", "fixture office"], seed);
	git(["push"], seed);
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

describe("employee join auto-pairs a single-agent seat", () => {
	it("a seat with exactly one computed agent lands paired", () => {
		const dir = join(root, "khalid", ".open-dmo");
		initClient({ remote: hubPath, me: { name: "Khalid", employee_id: "khalid", language: "English" }, dir });
		expect(loadMe(dir).me.active_agent_id).toBe("khalid.data-sharing-collection.data-sharing-specialist");
	});

	it("a seat with more than one agent stays unpaired for a deliberate switch", () => {
		const dir = join(root, "sara", ".open-dmo");
		initClient({ remote: hubPath, me: { name: "Sara", employee_id: "sara", language: "English" }, dir });
		expect(loadMe(dir).me.active_agent_id).toBeUndefined();
	});

	it("an unknown seat (no computed agents) stays unpaired", () => {
		const dir = join(root, "nobody", ".open-dmo");
		initClient({ remote: hubPath, me: { name: "Nobody", employee_id: "nobody", language: "English" }, dir });
		expect(loadMe(dir).me.active_agent_id).toBeUndefined();
	});
});

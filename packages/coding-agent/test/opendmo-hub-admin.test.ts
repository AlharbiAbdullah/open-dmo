import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import spawn from "cross-spawn";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { handleOpendmoCommand, joinOffice, requireHubAdmin, syncRepo } from "../src/opendmo/cli.ts";
import { loadMe, writeMe } from "../src/opendmo/config.ts";
import { createHub, hubPresence } from "../src/opendmo/hub.ts";
import { loadOffice } from "../src/opendmo/office.ts";

const root = mkdtempSync(join(tmpdir(), "opendmo-hub-admin-"));

// Same fixture office as the hub-create suite (the shipped office LLM shape).
const OFFICE = {
	entity: "DMO Office",
	endpoint: "http://llm.internal:11434/v1",
	model: "glm-5.2:cloud",
	host: "10.0.0.5",
};

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

async function runCli(args: string[]): Promise<{ handled: boolean; output: string; failed: boolean }> {
	const lines: string[] = [];
	const logSpy = vi.spyOn(console, "log").mockImplementation((m?: unknown) => void lines.push(String(m)));
	const errSpy = vi.spyOn(console, "error").mockImplementation((m?: unknown) => void lines.push(String(m)));
	try {
		const handled = await handleOpendmoCommand(args);
		return { handled, output: lines.join("\n"), failed: process.exitCode === 1 };
	} finally {
		logSpy.mockRestore();
		errSpy.mockRestore();
		process.exitCode = 0;
	}
}

describe("hub presence (the admin gate)", () => {
	it("no hub folder → undefined; a plain folder without the office repo → undefined", () => {
		expect(hubPresence(join(root, "nowhere"))).toBeUndefined();
		const empty = join(root, "empty-hub");
		mkdirSync(join(empty, "office"), { recursive: true });
		expect(hubPresence(empty)).toBeUndefined();
	});

	it("a created hub is detected with its repo and join file paths", () => {
		const dir = join(root, "detect-hub");
		createHub({ ...OFFICE, dir, sshDir: join(root, "detect-ssh") });
		const hub = hubPresence(dir);
		expect(hub).toBeDefined();
		expect(hub?.repoDir).toBe(join(dir, "office"));
		expect(hub?.joinFile).toBe(join(dir, "system", "office-join.yaml"));
	});
});

describe("the hub admin verbs", () => {
	const dir = join(root, "verbs-hub");
	// Seeded once; every verb below reads the same hub. The pack's shipped
	// 13-department office is replaced with a single filled strategy
	// department (the office cast) so counts and roots stay fixture-sized.
	createHub({ ...OFFICE, apiKey: "sk-office-internal", dir, sshDir: join(root, "verbs-ssh"), sharedKey: true });
	const departments = join(dir, "office", "departments");
	rmSync(departments, { recursive: true, force: true });
	const strategy = join(departments, "strategy");
	mkdirSync(strategy, { recursive: true });
	writeFileSync(
		join(strategy, "department.yaml"),
		"id: strategy\nname: Strategy\npurpose: Own DMO strategy and executive reporting.\nwip_limit: 7\n",
	);
	writeFileSync(
		join(strategy, "employees.yaml"),
		[
			"employees:",
			"  - id: sara",
			"    name: Sara Alharbi",
			"    title: Chief Data Officer",
			"    authority: manager",
			"    reports_to: []",
			"    status: active",
			"  - id: salem",
			"    name: Salem Alqahtani",
			"    title: DMO Manager",
			"    authority: lead",
			"    reports_to: [sara]",
			"    status: active",
			"",
		].join("\n"),
	);
	writeFileSync(
		join(strategy, "agents.yaml"),
		[
			"agents:",
			"  - id: sara.strategy.cdo",
			"    employee_id: sara",
			"    capability_id: cdo",
			"    capacity: 5",
			"    status: available",
			"",
		].join("\n"),
	);
	writeFileSync(join(strategy, "assets.yaml"), "assets: []\n");
	// The self-join below refuses a dirty hub tree (the layer clones committed
	// main) — commit the fixture office like a real admin would.
	spawn.sync("git", ["add", "-A"], { cwd: join(dir, "office") });
	spawn.sync("git", ["-c", "user.name=hub", "-c", "user.email=hub@test", "commit", "-m", "office: strategy"], {
		cwd: join(dir, "office"),
	});

	it("hub show renders entity, join file, office counts, and a doctor summary", async () => {
		const { handled, output, failed } = await runCli(["hub", "show", dir]);
		expect(handled).toBe(true);
		expect(failed).toBe(false);
		// Explicit dir = ungated inspection — the page must not claim the org role.
		expect(output).toContain("hub inspection");
		expect(output).not.toContain("office admin");
		expect(output).toContain(OFFICE.entity);
		expect(output).toContain(join(dir, "system", "office-join.yaml"));
		expect(output).toContain("embeds the shared office key");
		expect(output).toMatch(/office\s+\d+ employees · \d+ agents · \d+ departments · \d+ assets/);
		expect(output).toMatch(/doctor\s+\d+ ok · \d+ warnings? · \d+ failed/);
		expect(output).toContain("Work as an admin");
	});

	it("hub employees lists the roster with authority, home department, and agent counts", async () => {
		const { handled, output } = await runCli(["hub", "employees", dir]);
		expect(handled).toBe(true);
		expect(output).toContain("Employees (2)");
		expect(output).toMatch(/sara\s+Sara Alharbi\s+Chief Data Officer\s+manager\s+strategy\s+1 agent/);
		expect(output).toMatch(/salem\s+Salem Alqahtani\s+DMO Manager\s+lead\s+strategy\s+0 agents/);
	});

	it("hub show on a FRESH hub renders the shipped 91-seat office, entity files still TODO", async () => {
		const fresh = join(root, "fresh-hub");
		createHub({ ...OFFICE, dir: fresh, sshDir: join(root, "fresh-ssh") });
		const { handled, output, failed } = await runCli(["hub", "show", fresh]);
		expect(handled).toBe(true);
		expect(failed).toBe(false);
		// The pack ships the office FILLED — day one is a working org (13
		// working departments + the empty opendmo-administration).
		expect(output).toContain("91 employees · 91 agents · 14 departments");
		expect(output).not.toContain("not composed yet");
		// entity.md/contacts/domains/policy stay the admin's FILL-ME TODO.
		expect(output).toMatch(/doctor\s+\d+ ok · [1-9]\d* warnings? · 0 failed/);
	});

	it("hub board renders the task surface off the hub tree", async () => {
		const { handled, output, failed } = await runCli(["hub", "board", dir]);
		expect(handled).toBe(true);
		expect(failed).toBe(false);
		// The seeded office ships with or without tasks — either render is the surface working.
		expect(output.length).toBeGreaterThan(0);
	});

	it("hub join-file summarizes the credential without printing the key", async () => {
		const { handled, output } = await runCli(["hub", "join-file", dir]);
		expect(handled).toBe(true);
		expect(output).toContain(join(dir, "system", "office-join.yaml"));
		expect(output).toContain("api key     embedded");
		expect(output).toContain("office key  embedded · shared, git-only");
		expect(output).not.toContain("PRIVATE KEY");
		expect(output).not.toContain("sk-office-internal");
	});

	it("hub join-file renders an env-ref api key as a reference, not 'embedded'", async () => {
		const envHub = join(root, "env-ref-hub");
		createHub({ ...OFFICE, apiKey: "env://OFFICE_LLM_KEY", dir: envHub, sshDir: join(root, "env-ref-ssh") });
		const { output } = await runCli(["hub", "join-file", envHub]);
		expect(output).toContain("env://OFFICE_LLM_KEY");
		expect(output).toContain("resolved from each machine's environment");
		expect(output).not.toContain("api key     embedded");
	});

	it("every read verb teaches `hub create` when there is no hub", async () => {
		for (const verb of ["show", "board", "employees", "join-file"]) {
			const { handled, output, failed } = await runCli(["hub", verb, join(root, "nowhere")]);
			expect(handled).toBe(true);
			expect(failed).toBe(true);
			expect(output).toContain("no hub at");
			expect(output).toContain("opendmo hub create");
		}
	});

	it("self-join over the local path: no key, filesystem remote, and a working sync", async () => {
		const hub = hubPresence(dir);
		expect(hub).toBeDefined();
		if (!hub) return;
		const layer = join(root, "verbs-layer");
		// This office has no opendmo-administration people — self-join stays
		// bootstrap-open, and identity still comes from the roster.
		const joined = await joinOffice(hub.joinFile, {
			employee: "sara",
			dir: layer,
			localHub: hub,
		});
		expect(joined.dir).toBe(layer);
		expect(joined.name).toBe("Sara Alharbi");
		// Local join: the shared office key must NOT land on disk even though
		// this join file embeds one, and the remote is the filesystem path.
		expect(existsSync(join(layer, "office_key"))).toBe(false);
		const remote = spawn.sync("git", ["remote", "get-url", "origin"], { cwd: layer, encoding: "utf8" });
		expect((remote.stdout ?? "").toString().trim()).toBe(hub.repoDir);
		expect(loadMe(layer).me.employee_id).toBe("sara");
		// The joined layer composes with the validated roster — the layer clones
		// committed main, so what validation accepted must be what landed.
		expect(loadOffice(layer).employees.has("sara")).toBe(true);
		// And the layer can push into the checked-out hub tree (updateInstead).
		const result = syncRepo(layer);
		expect(result.conflict).toBeUndefined();
		expect(result.pulled).toBe(true);
	});

	it("self-join validates the employee id against the composed roster", async () => {
		const hub = hubPresence(dir);
		if (!hub) return;
		await expect(
			joinOffice(hub.joinFile, {
				employee: "not-in-roster",
				dir: join(root, "verbs-layer-typo"),
				localHub: hub,
			}),
		).rejects.toThrow(/not in this office's roster/);
	});

	it("self-join refuses a dirty hub tree before touching the layer", async () => {
		const hub = hubPresence(dir);
		if (!hub) return;
		const scratch = join(hub.repoDir, "uncommitted-edit.md");
		writeFileSync(scratch, "mid-edit\n");
		try {
			await expect(
				joinOffice(hub.joinFile, {
					employee: "sara",
					dir: join(root, "verbs-layer-dirty"),
					localHub: hub,
				}),
			).rejects.toThrow(/uncommitted edits/);
			// Nothing was written — validation ran before any layer mutation.
			expect(existsSync(join(root, "verbs-layer-dirty", "me.md"))).toBe(false);
		} finally {
			rmSync(scratch, { force: true });
		}
	});

	it("a failed self-join does not strip a previously joined layer's key", async () => {
		const hub = hubPresence(dir);
		if (!hub) return;
		const layer = join(root, "verbs-layer-keyed");
		mkdirSync(layer, { recursive: true });
		const keyPath = join(layer, "office_key");
		writeFileSync(keyPath, "OLD KEY MATERIAL\n", { mode: 0o600 });
		await expect(
			joinOffice(hub.joinFile, {
				employee: "not-in-roster",
				dir: layer,
				localHub: hub,
			}),
		).rejects.toThrow(/not in this office's roster/);
		expect(existsSync(keyPath)).toBe(true);
	});
});

describe("the opendmo-administration admin gate (level 3)", () => {
	// A fake $HOME so the machine's OWN hub (~/opendmo-hub) and joined layer
	// (~/.open-dmo) are both fixtures — the gate only fires for the no-dir
	// verb forms, which resolve through homedir() (USERPROFILE on Windows).
	const home = join(root, "gate-home");
	const realHome = process.env.HOME;
	const realUserProfile = process.env.USERPROFILE;
	const adminRoster = () =>
		join(home, "opendmo-hub", "office", "departments", "opendmo-administration", "employees.yaml");
	beforeAll(() => {
		mkdirSync(home, { recursive: true });
		process.env.HOME = home;
		process.env.USERPROFILE = home;
		const dir = join(home, "opendmo-hub");
		createHub({ ...OFFICE, dir, sshDir: join(home, ".ssh") });
		const departments = join(dir, "office", "departments");
		rmSync(departments, { recursive: true, force: true });
		// sara is the org ROOT (the CDO); dana is the hub admin — the gate is
		// admin-department membership, not org rank.
		for (const [id, manager, reportsTo] of [
			["strategy", "sara", "[]"],
			["data-management", "majed", "[sara]"],
			["opendmo-administration", "dana", "[sara]"],
		] as const) {
			const department = join(departments, id);
			mkdirSync(department, { recursive: true });
			writeFileSync(
				join(department, "department.yaml"),
				`id: ${id}\nname: ${id}\npurpose: ${id} work.\nwip_limit: 5\n`,
			);
			writeFileSync(
				join(department, "employees.yaml"),
				`employees:\n  - id: ${manager}\n    name: ${manager}\n    authority: manager\n    reports_to: ${reportsTo}\n    status: active\n`,
			);
			writeFileSync(join(department, "agents.yaml"), "agents: []\n");
			writeFileSync(join(department, "assets.yaml"), "assets: []\n");
		}
		// Self-join clones committed main — commit the fixture office.
		spawn.sync("git", ["add", "-A"], { cwd: join(dir, "office") });
		spawn.sync("git", ["-c", "user.name=hub", "-c", "user.email=hub@test", "commit", "-m", "office: gate cast"], {
			cwd: join(dir, "office"),
		});
	}, 60_000);
	afterAll(() => {
		if (realHome === undefined) delete process.env.HOME;
		else process.env.HOME = realHome;
		if (realUserProfile === undefined) delete process.env.USERPROFILE;
		else process.env.USERPROFILE = realUserProfile;
	});

	function joinAs(employeeId: string, origin?: string): void {
		const layer = join(home, ".open-dmo");
		rmSync(layer, { recursive: true, force: true });
		writeMe(layer, { name: employeeId, employee_id: employeeId });
		// The gate verifies the layer belongs to THIS hub via its git origin.
		spawn.sync("git", ["init", "-q", "--initial-branch=main", layer]);
		spawn.sync("git", ["remote", "add", "origin", origin ?? join(home, "opendmo-hub", "office")], { cwd: layer });
	}

	it("unjoined hub account keeps bootstrap admin", async () => {
		rmSync(join(home, ".open-dmo"), { recursive: true, force: true });
		const { failed, output } = await runCli(["hub", "show"]);
		expect(failed).toBe(false);
		expect(output).toContain("this account is the office admin");
	});

	it("an opendmo-administration member passes the gate", async () => {
		joinAs("dana");
		const { failed, output } = await runCli(["hub", "show"]);
		expect(failed).toBe(false);
		expect(output).toContain("this account is the office admin");
	});

	it("even the org root (the CDO) is refused — admin is department membership, not rank", async () => {
		joinAs("sara");
		const { failed, output } = await runCli(["hub", "show"]);
		expect(failed).toBe(true);
		expect(output).toContain("opendmo-administration department");
		expect(output).toContain('"sara"');
	});

	it("a non-admin employee is refused with the admin department named", async () => {
		joinAs("majed");
		const { failed, output } = await runCli(["hub", "employees"]);
		expect(failed).toBe(true);
		expect(output).toContain("opendmo-administration department");
		expect(output).toContain('"majed"');
	});

	it("an explicit dir stays an ungated inspection tool", async () => {
		joinAs("majed");
		const { failed, output } = await runCli(["hub", "employees", join(home, "opendmo-hub")]);
		expect(failed).toBe(false);
		expect(output).toContain("Employees (3)");
	});

	it("no-dir hub doctor is gated like the other own-hub verbs", async () => {
		joinAs("majed");
		const { failed, output } = await runCli(["hub", "doctor"]);
		expect(failed).toBe(true);
		expect(output).toContain("opendmo-administration department");
	});

	it("hub create RERUN over an existing hub is gated (bootstrap creation stays open)", async () => {
		joinAs("majed");
		const { failed, output } = await runCli(["hub", "create"]);
		expect(failed).toBe(true);
		if (process.platform === "win32") {
			// cli.ts refuses native `hub create` on Windows before the admin check;
			// Windows hubs use scripts/setup-hub.ps1.
			expect(output).toContain("not available on Windows yet");
			expect(output).toContain("scripts/setup-hub.ps1");
		} else {
			expect(output).toContain("opendmo-administration department");
		}
	});

	it("a layer joined to a DIFFERENT office is refused, even on an id collision", async () => {
		// "dana" is the local hub's admin, but this layer's origin points
		// elsewhere — same-string ids are unrelated people.
		joinAs("dana", "/somewhere/else/office");
		const { failed, output } = await runCli(["hub", "show"]);
		expect(failed).toBe(true);
		expect(output).toContain("different office");
	});

	it("self-join on the hub box is admins-only when admins exist", async () => {
		const hub = hubPresence(join(home, "opendmo-hub"));
		expect(hub).toBeDefined();
		if (!hub) return;
		await expect(
			joinOffice(hub.joinFile, { employee: "majed", dir: join(home, "majed-layer"), localHub: hub }),
		).rejects.toThrow(/only opendmo-administration members work on the hub machine/);
		const joined = await joinOffice(hub.joinFile, {
			employee: "dana",
			dir: join(home, "dana-layer"),
			localHub: hub,
		});
		expect(joined.name).toBe("dana");
		expect(joined.homeDepartment).toBe("opendmo-administration");
	});

	it("the TUI work surface re-checks admin membership: non-admins refused, other-office layers pass", () => {
		const hub = hubPresence(join(home, "opendmo-hub"));
		expect(hub).toBeDefined();
		if (!hub) return;
		// A bootstrap-era (or gate-bypassing) join must not outlive the seeding
		// of real admins — main.ts re-runs this on every hub-machine startup.
		joinAs("majed");
		expect(() => requireHubAdmin(hub, "work")).toThrow(/only opendmo-administration members work/);
		joinAs("dana");
		expect(() => requireHubAdmin(hub, "work")).not.toThrow();
		// A layer joined to a DIFFERENT office may still work on this box
		// (documented --join behavior); it gets no admin verbs, nothing more.
		joinAs("dana", "/somewhere/else/office");
		expect(() => requireHubAdmin(hub, "work")).not.toThrow();
		expect(() => requireHubAdmin(hub)).toThrow(/different office/);
	});

	it("an EMPTY admin department keeps the gate bootstrap-open", async () => {
		const roster = adminRoster();
		const original = readFileSync(roster, "utf8");
		writeFileSync(roster, "employees: []\n");
		try {
			joinAs("majed");
			const { failed, output } = await runCli(["hub", "show"]);
			expect(failed).toBe(false);
			expect(output).toContain("this account is the office admin");
		} finally {
			writeFileSync(roster, original);
		}
	});
});

import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	renameSync,
	rmdirSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, win32 } from "node:path";
import spawn from "cross-spawn";
import { afterAll, describe, expect, it } from "vitest";
import { loadJoinFile } from "../src/opendmo/config.ts";
import { createHub, formatHubPath, seedHubAdmins } from "../src/opendmo/hub.ts";
import { ADMIN_DEPARTMENT, loadOffice } from "../src/opendmo/office.ts";

const root = mkdtempSync(join(tmpdir(), "opendmo-hub-create-"));

function withControlledHome<T>(homeDir: string, fn: () => T): T {
	mkdirSync(homeDir, { recursive: true });
	const prevHome = process.env.HOME;
	const prevUserProfile = process.env.USERPROFILE;
	process.env.HOME = homeDir;
	process.env.USERPROFILE = homeDir;
	try {
		return fn();
	} finally {
		if (prevHome === undefined) delete process.env.HOME;
		else process.env.HOME = prevHome;
		if (prevUserProfile === undefined) delete process.env.USERPROFILE;
		else process.env.USERPROFILE = prevUserProfile;
	}
}

// The office LLM every fixture office points at (same shape the shipped
// office uses — see test-env hub-installation).
const OFFICE = {
	entity: "DMO Office",
	endpoint: "http://llm.internal:11434/v1",
	model: "glm-5.2:cloud",
	host: "10.0.0.5",
};

function gitIn(dir: string, ...args: string[]): string {
	const result = spawn.sync("git", args, { cwd: dir, encoding: "utf8" });
	return (result.stdout ?? "").toString().trim();
}

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

describe("opendmo hub create", () => {
	it("creates a seeded working-tree hub with a keyless join file", () => {
		const dir = join(root, "keyless-hub");
		const result = withControlledHome(join(root, "keyless-home"), () =>
			createHub({ ...OFFICE, dir, sshDir: join(root, "keyless-ssh") }),
		);

		expect(gitIn(result.repoDir, "config", "core.bare")).toBe("false");
		expect(gitIn(result.repoDir, "config", "receive.denyCurrentBranch")).toBe("updateInstead");
		// Seeded from the bundled packs — the pushed main updated the checked-out tree.
		expect(result.seeded).toBe(true);
		expect(existsSync(join(result.repoDir, "system", "entity.md"))).toBe(true);
		expect(existsSync(join(result.repoDir, "knowledge-base", "capabilities"))).toBe(true);

		const joinFile = loadJoinFile(result.joinFile);
		expect(joinFile.hub_url).toBe(result.hubUrl);
		// Outside controlled $HOME/$USERPROFILE → literal absolute path (POSIX slashes on Windows).
		const expectedAbsolutePath =
			process.platform === "win32" ? join(dir, "office").replace(/\\/g, "/") : join(dir, "office");
		expect(joinFile.hub_url.endsWith(`:${expectedAbsolutePath}`)).toBe(true);
		expect(joinFile.hub_url).not.toContain("\\");
		expect(joinFile.entity).toBe(OFFICE.entity);
		expect(joinFile.llm?.endpoint).toBe(OFFICE.endpoint);
		expect(joinFile.llm?.model).toBe(OFFICE.model);
		expect(joinFile.llm?.api_key).toBeUndefined();
		expect(joinFile.ssh_key).toBeUndefined();
		// No key was generated or authorized.
		expect(existsSync(join(dir, "system", "office-key"))).toBe(false);
		expect(existsSync(join(root, "keyless-ssh", "authorized_keys"))).toBe(false);
	});

	it("writes a home-relative hub_url inside HOME and formats Windows cross-drive paths as absolute POSIX paths", () => {
		const controlledHome = join(root, "inside-home");
		const dir = join(controlledHome, "opendmo-hub");
		const result = withControlledHome(controlledHome, () =>
			createHub({ ...OFFICE, dir, sshDir: join(controlledHome, ".ssh"), seed: false }),
		);

		const joinFile = loadJoinFile(result.joinFile);
		expect(joinFile.hub_url).toBe(result.hubUrl);
		expect(joinFile.hub_url.endsWith(":opendmo-hub/office")).toBe(true);
		expect(joinFile.hub_url).not.toContain("\\");

		// Independent Win32 path semantics (cross-drive, descendant, outside-home, equal-to-home).
		expect(formatHubPath("C:\\Users\\admin", "D:\\hubs\\opendmo-hub\\office", win32)).toBe(
			"D:/hubs/opendmo-hub/office",
		);
		expect(formatHubPath("C:\\Users\\admin", "C:\\Users\\admin\\opendmo-hub\\office", win32)).toBe(
			"opendmo-hub/office",
		);
		expect(formatHubPath("C:\\Users\\admin", "C:\\ProgramData\\opendmo-hub\\office", win32)).toBe(
			"C:/ProgramData/opendmo-hub/office",
		);
		expect(formatHubPath("C:\\Users\\admin", "C:\\Users\\admin", win32)).toBe("C:/Users/admin");
	});

	it("--shared-key generates a git-only key, embeds it, and stays idempotent", () => {
		const dir = join(root, "shared-hub");
		const sshDir = join(root, "shared-ssh");
		const first = createHub({ ...OFFICE, apiKey: "sk-office-internal", dir, sshDir, sharedKey: true });
		expect(first.keyGenerated).toBe(true);

		const joinFile = loadJoinFile(first.joinFile);
		expect(joinFile.llm?.api_key).toBe("sk-office-internal");
		expect(joinFile.ssh_key).toContain("OPENSSH PRIVATE KEY");
		expect(joinFile.ssh_key).toBe(readFileSync(join(dir, "system", "office-key"), "utf8"));

		const pubKey = readFileSync(join(dir, "system", "office-key.pub"), "utf8").trim();
		const authorized = readFileSync(join(sshDir, "authorized_keys"), "utf8");
		const lines = authorized.split("\n").filter((line) => line.trim() !== "");
		expect(lines).toHaveLength(1);
		expect(lines[0]).toContain(`command="${join(dir, "system", "office-git")}"`);
		expect(lines[0]).toContain("no-pty");
		expect(lines[0]).toContain(pubKey);
		// The forced command is the receive-serializing wrapper, executable,
		// still git-only (it execs git-shell for everything).
		const wrapper = readFileSync(join(dir, "system", "office-git"), "utf8");
		expect(wrapper).toContain("git-shell -c");
		expect(wrapper).toContain("git-receive-pack ");
		if (process.platform !== "win32") {
			expect(statSync(join(dir, "system", "office-git")).mode & 0o111).not.toBe(0);
		}

		// Rerun: same key (no regeneration), still exactly one authorized line.
		const second = createHub({ ...OFFICE, apiKey: "sk-office-internal", dir, sshDir, sharedKey: true });
		expect(second.keyGenerated).toBe(false);
		expect(readFileSync(join(dir, "system", "office-key.pub"), "utf8").trim()).toBe(pubKey);
		const rerunLines = readFileSync(join(sshDir, "authorized_keys"), "utf8")
			.split("\n")
			.filter((line) => line.trim() !== "");
		expect(rerunLines).toHaveLength(1);
	});

	it("replaces an unrestricted pre-existing entry for the same key (first match wins in sshd)", () => {
		const dir = join(root, "replace-hub");
		const sshDir = join(root, "replace-ssh");
		createHub({ ...OFFICE, dir, sshDir, sharedKey: true });
		const pubKey = readFileSync(join(dir, "system", "office-key.pub"), "utf8").trim();

		// Simulate an admin having pasted the bare key in earlier, next to an
		// unrelated key that must survive the rewrite.
		const bare = pubKey.split(/\s+/).slice(0, 2).join(" ");
		const unrelated = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFakeUnrelatedKeyForTheCdoWorkstation cdo@dmo-office";
		const authorizedKeys = join(sshDir, "authorized_keys");
		writeFileSync(authorizedKeys, `${unrelated}\n${bare}\n`);
		createHub({ ...OFFICE, dir, sshDir, sharedKey: true });
		const lines = readFileSync(authorizedKeys, "utf8")
			.split("\n")
			.filter((line) => line.trim() !== "");
		const officeKeyLines = lines.filter((line) => line.includes(bare));
		expect(officeKeyLines).toHaveLength(1);
		expect(officeKeyLines[0].startsWith('command="')).toBe(true);
		expect(officeKeyLines[0]).toContain("office-git");
		expect(lines).toContain(unrelated);
	});

	it("join-file values with YAML-hostile characters round-trip, and the file is owner-only", () => {
		const dir = join(root, "yaml-hub");
		const result = createHub({
			...OFFICE,
			entity: "DMO Office: Data & AI #1",
			apiKey: "sk-office #not-a-comment: really",
			dir,
			sshDir: join(root, "yaml-ssh"),
			sharedKey: true,
			seed: false,
		});
		const joinFile = loadJoinFile(result.joinFile);
		expect(joinFile.entity).toBe("DMO Office: Data & AI #1");
		expect(joinFile.llm?.api_key).toBe("sk-office #not-a-comment: really");
		expect(joinFile.ssh_key).toBe(readFileSync(join(dir, "system", "office-key"), "utf8"));
		if (process.platform !== "win32") {
			expect(statSync(result.joinFile).mode & 0o777).toBe(0o600);
		}
	});

	it("a rerun WITHOUT --shared-key revokes the previously authorized key", () => {
		const dir = join(root, "downgrade-hub");
		const sshDir = join(root, "downgrade-ssh");
		createHub({ ...OFFICE, dir, sshDir, sharedKey: true });
		const pubBlob = readFileSync(join(dir, "system", "office-key.pub"), "utf8")
			.trim()
			.split(/\s+/)
			.slice(0, 2)
			.join(" ");

		const result = createHub({ ...OFFICE, dir, sshDir });
		expect(result.keyRevoked).toBe(true);
		const authorized = readFileSync(join(sshDir, "authorized_keys"), "utf8");
		expect(authorized.includes(pubBlob)).toBe(false);
		// The regenerated join file carries no credential anymore.
		expect(loadJoinFile(result.joinFile).ssh_key).toBeUndefined();
	});

	it("writes system/llm.yaml (committed); a rerun with a new key updates it, unchanged reruns skip", () => {
		const dir = join(root, "llm-hub");
		const sshDir = join(root, "llm-ssh");
		const first = createHub({ ...OFFICE, apiKey: "env://OFFICE_KEY", dir, sshDir });
		expect(first.llmConfigured).toBe(true);
		const llmPath = join(first.repoDir, "system", "llm.yaml");
		expect(readFileSync(llmPath, "utf8")).toContain("env://OFFICE_KEY");
		// Committed — employees' syncs pick it up; the tree stays clean.
		expect(gitIn(first.repoDir, "status", "--porcelain")).toBe("");
		// Key rotation = rerun; the change lands in the tree, not in a resend.
		const second = createHub({ ...OFFICE, apiKey: "env://ROTATED_KEY", dir, sshDir });
		expect(second.llmConfigured).toBe(true);
		expect(readFileSync(llmPath, "utf8")).toContain("env://ROTATED_KEY");
		// Identical rerun: nothing to write, nothing to commit.
		const third = createHub({ ...OFFICE, apiKey: "env://ROTATED_KEY", dir, sshDir });
		expect(third.llmConfigured).toBe(false);
	});

	it("a rerun preserves a hand-annotated llm.yaml with matching values, and refuses an uncommitted one", () => {
		const dir = join(root, "llm-edit-hub");
		const sshDir = join(root, "llm-edit-ssh");
		const options = { ...OFFICE, apiKey: "env://OFFICE_KEY", dir, sshDir };
		const first = createHub(options);
		const llmPath = join(first.repoDir, "system", "llm.yaml");
		// Hand-annotate (same values), committed — the manual surface is real.
		writeFileSync(llmPath, `# our office notes\n${readFileSync(llmPath, "utf8")}`);
		gitIn(first.repoDir, "add", "-A");
		gitIn(first.repoDir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-m", "annotate");
		const second = createHub(options);
		expect(second.llmConfigured).toBe(false);
		expect(readFileSync(llmPath, "utf8")).toContain("# our office notes");
		// An UNCOMMITTED matching file (a failed earlier commit's leftover)
		// must not silently read as configured — refuse, teach the commit.
		writeFileSync(llmPath, `# leftover\n${readFileSync(llmPath, "utf8")}`);
		expect(() => createHub(options)).toThrow(/uncommitted edits/);
	});

	it("refuses to write an invalid env reference into the office tree", () => {
		const dir = join(root, "bad-ref-hub");
		expect(() => createHub({ ...OFFICE, apiKey: "env://BAD-NAME", dir, sshDir: join(root, "bad-ref-ssh") })).toThrow(
			/not a valid env reference/,
		);
	});

	it("the private files live in system/ (a sibling of office/), never in the synced repo", () => {
		const dir = join(root, "layout-hub");
		const result = createHub({ ...OFFICE, dir, sshDir: join(root, "layout-ssh"), sharedKey: true });
		// Private credentials sit in system/, outside the git tree.
		expect(existsSync(join(dir, "system", "office-join.yaml"))).toBe(true);
		expect(existsSync(join(dir, "system", "office-key"))).toBe(true);
		expect(existsSync(join(dir, "system", "office-key.pub"))).toBe(true);
		// NOT loose at the hub root, and NOT inside the synced office repo.
		expect(existsSync(join(dir, "office-key"))).toBe(false);
		expect(existsSync(join(result.repoDir, "office-key"))).toBe(false);
		expect(result.joinFile).toBe(join(dir, "system", "office-join.yaml"));
	});

	it("a rerun over a pre-system hub migrates the loose root files into system/ (no key regen)", () => {
		const dir = join(root, "migrate-hub");
		const sshDir = join(root, "migrate-ssh");
		createHub({ ...OFFICE, dir, sshDir, sharedKey: true });
		// Simulate the old layout: move the three files back to the hub root.
		// A pre-system hub has no office-git wrapper either — it is
		// hub-create-owned and regenerated, not migrated.
		for (const name of ["office-key", "office-key.pub", "office-join.yaml"]) {
			renameSync(join(dir, "system", name), join(dir, name));
		}
		rmSync(join(dir, "system", "office-git"), { force: true });
		rmdirSync(join(dir, "system"));
		const before = readFileSync(join(dir, "office-key"), "utf8");
		const second = createHub({ ...OFFICE, dir, sshDir, sharedKey: true });
		// The key was moved, not regenerated.
		expect(second.keyGenerated).toBe(false);
		expect(readFileSync(join(dir, "system", "office-key"), "utf8")).toBe(before);
		expect(existsSync(join(dir, "office-key"))).toBe(false);
	});

	it("--no-seed leaves the office repo unborn for the first joiner to seed", () => {
		const dir = join(root, "unseeded-hub");
		const result = createHub({ ...OFFICE, dir, sshDir: join(root, "unseeded-ssh"), seed: false });
		expect(result.seeded).toBe(false);
		expect(gitIn(result.repoDir, "config", "receive.denyCurrentBranch")).toBe("updateInstead");
		const probe = spawn.sync("git", ["rev-parse", "--verify", "main"], { cwd: result.repoDir, encoding: "utf8" });
		expect(probe.status).not.toBe(0);
	});
});

describe("seedHubAdmins", () => {
	const dir = join(root, "admins-hub");
	const result = createHub({ ...OFFICE, dir, sshDir: join(root, "admins-ssh") });

	it("writes the admin roster: first = manager under the org root, rest report to the first", () => {
		seedHubAdmins(result.repoDir, [
			{ id: "9001", name: "Abdullah Alharbi" },
			{ id: "9002", name: "Reema Alsudairi" },
		]);
		const office = loadOffice(result.repoDir);
		const first = office.employees.get("9001");
		const second = office.employees.get("9002");
		expect(first?.authority).toBe("manager");
		expect(office.homeDepartment("9001")).toBe(ADMIN_DEPARTMENT);
		// Under the CDO: the admin manager reports to the shipped office's root
		// manager, so the org stays one connected tree with the CDO on top.
		expect(first?.reports_to).toEqual(["4101"]);
		expect(second?.authority).toBe("member");
		expect(second?.reports_to).toEqual(["9001"]);
		expect(office.rootDepartments()).toEqual(["cdo-office-data-strategy-performance"]);
		// Committed — the hub tree is clean, so self-joins are not blocked.
		expect(gitIn(result.repoDir, "status", "--porcelain")).toBe("");
	});

	it("refuses an id the office already uses and refuses a second seeding", () => {
		const other = join(root, "admins-hub-2");
		const created = createHub({ ...OFFICE, dir: other, sshDir: join(root, "admins-ssh-2") });
		expect(() => seedHubAdmins(created.repoDir, [{ id: "4101", name: "Impostor" }])).toThrow(/already/);
		seedHubAdmins(created.repoDir, [{ id: "9001", name: "Abdullah Alharbi" }]);
		expect(() => seedHubAdmins(created.repoDir, [{ id: "9009", name: "Late Admin" }])).toThrow(/already has people/);
	});

	it("refuses whitespace-only admins and a dirty office tree", () => {
		const other = join(root, "admins-hub-3");
		const created = createHub({ ...OFFICE, dir: other, sshDir: join(root, "admins-ssh-3") });
		// A whitespace id or name must never reach the roster file.
		expect(() => seedHubAdmins(created.repoDir, [{ id: "  ", name: "Ghost" }])).toThrow(/non-empty/);
		expect(() => seedHubAdmins(created.repoDir, [{ id: "9001", name: " " }])).toThrow(/non-empty/);
		// Admin rows derive from the roster and commit by pathspec — a dirty
		// tree could commit a reports_to whose rename was never committed.
		writeFileSync(join(created.repoDir, "mid-edit.md"), "uncommitted\n");
		expect(() => seedHubAdmins(created.repoDir, [{ id: "9001", name: "Abdullah Alharbi" }])).toThrow(
			/uncommitted edits/,
		);
		rmSync(join(created.repoDir, "mid-edit.md"));
		seedHubAdmins(created.repoDir, [{ id: " 9001 ", name: " Abdullah Alharbi " }]);
		// Values are trimmed on the way in.
		expect(loadOffice(created.repoDir).employees.get("9001")?.name).toBe("Abdullah Alharbi");
	});
});

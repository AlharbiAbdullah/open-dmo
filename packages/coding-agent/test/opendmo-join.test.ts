import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import spawn from "cross-spawn";
import { afterAll, describe, expect, it } from "vitest";
import { initClient, initHub, joinOffice, syncRepo } from "../src/opendmo/cli.ts";
import { loadJoinFile, renderProviderConfig, writeConfig } from "../src/opendmo/config.ts";

const root = mkdtempSync(join(tmpdir(), "opendmo-join-"));
const hubPath = join(root, "office.git");
const joinFilePath = join(root, "office-join.yaml");
const saraDir = join(root, "sara-home", ".open-dmo");
const salemDir = join(root, "salem-home", ".open-dmo");

// A syntactically real (throwaway) ed25519 key shape — the local-path remote
// never uses ssh, the file just has to exist and be non-empty.
const FAKE_KEY = "-----BEGIN OPENSSH PRIVATE KEY-----\nZm9yLXRlc3RzLW9ubHk=\n-----END OPENSSH PRIVATE KEY-----";

function gitIn(dir: string, ...args: string[]): string {
	const result = spawn.sync("git", args, { cwd: dir, encoding: "utf8" });
	return (result.stdout ?? "").toString().trim();
}

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

describe("office-join.yaml loading", () => {
	it("parses a well-formed join file", () => {
		writeFileSync(
			joinFilePath,
			[
				`hub_url: ${hubPath}`,
				"entity: Test Ministry",
				"llm:",
				"  endpoint: http://10.0.0.5:11434/v1",
				"  model: glm-5.2:cloud",
				"ssh_key: |",
				...FAKE_KEY.split("\n").map((line) => `  ${line}`),
				"",
			].join("\n"),
		);
		const joinFile = loadJoinFile(joinFilePath);
		expect(joinFile.hub_url).toBe(hubPath);
		expect(joinFile.llm?.endpoint).toBe("http://10.0.0.5:11434/v1");
		expect(joinFile.ssh_key).toContain("BEGIN OPENSSH PRIVATE KEY");
	});

	it("rejects a join file with a missing field, naming it", () => {
		const badPath = join(root, "bad-join.yaml");
		writeFileSync(badPath, "entity: No Hub Here\nllm:\n  endpoint: http://x\n  model: m\nssh_key: k\n");
		expect(() => loadJoinFile(badPath)).toThrow(/hub_url/);
	});

	it("accepts a keyless join file (ambient git auth) but still requires llm.endpoint", () => {
		const keylessPath = join(root, "keyless-join.yaml");
		writeFileSync(keylessPath, `hub_url: ${hubPath}\nllm:\n  endpoint: http://x/v1\n  model: m\n`);
		expect(loadJoinFile(keylessPath).ssh_key).toBeUndefined();

		const noEndpointPath = join(root, "no-endpoint-join.yaml");
		writeFileSync(noEndpointPath, `hub_url: ${hubPath}\nllm:\n  model: m\n`);
		expect(() => loadJoinFile(noEndpointPath)).toThrow(/endpoint/);
	});

	it("rejects a missing file with a clear error", () => {
		expect(() => loadJoinFile(join(root, "nope.yaml"))).toThrow(/not found/);
	});
});

describe("opendmo init --join (joinOffice)", () => {
	it("first join seeds an empty hub and writes the personal layer from the roster", async () => {
		gitIn(root, "init", "--bare", "--initial-branch=main", hubPath);
		// Identity is id-only: the name comes from the seat ("4103" is Sara
		// Al-Otaibi in the shipped office), never from a prompt.
		const joined = await joinOffice(joinFilePath, {
			employee: "4103",
			dir: saraDir,
		});
		expect(joined.dir).toBe(saraDir);
		expect(joined.name).toBe("Sara Al-Otaibi");
		expect(joined.homeDepartment).toBe("cdo-office-data-strategy-performance");
		// hub got seeded from the bundled seed
		expect(gitIn(root, "ls-remote", hubPath, "main")).not.toBe("");
		// shared + personal layers landed
		expect(existsSync(join(saraDir, "system", "entity.md"))).toBe(true);
		expect(existsSync(join(saraDir, "me.md"))).toBe(true);
		expect(readFileSync(join(saraDir, "me.md"), "utf8")).toContain("Sara Al-Otaibi");
	});

	it("a remote join rejects an id that is not in the roster", async () => {
		await expect(
			joinOffice(joinFilePath, { employee: "not-in-roster", dir: join(root, "typo-home") }),
		).rejects.toThrow(/not in this office's roster/);
		// No personal layer was written for the rejected id.
		expect(existsSync(join(root, "typo-home", "me.md"))).toBe(false);
	});

	// POSIX modes are meaningless on Windows — there restrictKeyToOwner sets
	// an owner-only ACL via icacls instead (asserted by ssh itself in use).
	it.runIf(process.platform !== "win32")("office key is written 0600", () => {
		const mode = statSync(join(saraDir, "office_key")).mode & 0o777;
		expect(mode).toBe(0o600);
	});

	it("core.sshCommand points every layer git op at the office key, quoted", () => {
		const sshCommand = gitIn(saraDir, "config", "core.sshCommand");
		// Quoted + forward-slashed: git feeds this string to a POSIX shell on
		// every platform, so backslashes or bare spaces would break it.
		expect(sshCommand).toContain(`-i "${join(saraDir, "office_key").replaceAll("\\", "/")}"`);
		expect(sshCommand).toContain("StrictHostKeyChecking=accept-new");
		expect(sshCommand).toContain("ConnectTimeout=10");
	});

	it("join-file LLM values land in config.yaml and agent/models.json", () => {
		const config = readFileSync(join(saraDir, "config.yaml"), "utf8");
		expect(config).toContain("http://10.0.0.5:11434/v1");
		expect(config).toContain("glm-5.2:cloud");
		const providers = JSON.parse(readFileSync(join(saraDir, "agent", "models.json"), "utf8"));
		expect(providers.providers.ollama.baseUrl).toBe("http://10.0.0.5:11434/v1");
		expect(providers.providers.ollama.models[0].id).toBe("glm-5.2:cloud");
	});

	it("an env:// api_key becomes the engine's env template — the secret never lands in models.json", async () => {
		const envJoin = join(root, "env-key-join.yaml");
		writeFileSync(
			envJoin,
			`hub_url: ${hubPath}\nllm:\n  endpoint: https://openrouter.ai/api/v1\n  model: z-ai/glm-5.2\n  api_key: env://OPENDMO_TEST_KEY\n`,
		);
		const dir = join(root, "env-key-home", ".open-dmo");
		await joinOffice(envJoin, { employee: "4105", dir });
		// config.yaml carries the REFERENCE (personal, gitignored) …
		expect(readFileSync(join(dir, "config.yaml"), "utf8")).toContain("env://OPENDMO_TEST_KEY");
		// … and models.json carries the engine template, resolved at call time.
		const providers = JSON.parse(readFileSync(join(dir, "agent", "models.json"), "utf8"));
		expect(providers.providers.ollama.apiKey).toBe(`\${OPENDMO_TEST_KEY}`);
	});

	it("literal keys are escaped so the engine's template parser cannot reinterpret them", () => {
		const dir = join(root, "literal-key-layer");
		const base = { version: 1 as const, sync: { remote: hubPath, branch: "main" } };
		// `$` in a key must not become an env substitution at call time …
		writeConfig(dir, { ...base, llm: { endpoint: "https://x/v1", model: "m", api_key: `sk-a$b\${c}` } });
		renderProviderConfig(dir);
		let providers = JSON.parse(readFileSync(join(dir, "agent", "models.json"), "utf8"));
		expect(providers.providers.ollama.apiKey).toBe(`sk-a$$b$$\{c}`);
		// … and a leading `!` must not become command execution.
		writeConfig(dir, { ...base, llm: { endpoint: "https://x/v1", model: "m", api_key: "!not-a-command" } });
		renderProviderConfig(dir);
		providers = JSON.parse(readFileSync(join(dir, "agent", "models.json"), "utf8"));
		expect(providers.providers.ollama.apiKey).toBe("$!not-a-command");
	});

	it("an env:// reference with an invalid variable name is refused, never written as a broken template", () => {
		const dir = join(root, "bad-env-layer");
		writeConfig(dir, {
			version: 1,
			sync: { remote: hubPath, branch: "main" },
			llm: { endpoint: "https://x/v1", model: "m", api_key: "env://BAD-NAME" },
		});
		expect(() => renderProviderConfig(dir)).toThrow(/variable name is invalid/);
	});

	it("second join does not re-seed and sees the office", async () => {
		const seededHead = gitIn(root, "ls-remote", hubPath, "main");
		await joinOffice(joinFilePath, { employee: "4102", dir: salemDir });
		// same commit — no second seeding happened
		expect(gitIn(root, "ls-remote", hubPath, "main")).toBe(seededHead);
		expect(existsSync(join(salemDir, "system", "entity.md"))).toBe(true);
	});

	it("unreachable hub fails with the hub named", async () => {
		const badJoin = join(root, "unreachable-join.yaml");
		writeFileSync(
			badJoin,
			[
				`hub_url: ${join(root, "missing.git")}`,
				"llm:",
				"  endpoint: http://10.0.0.5:11434/v1",
				"  model: glm-5.2:cloud",
				"ssh_key: |",
				...FAKE_KEY.split("\n").map((line) => `  ${line}`),
				"",
			].join("\n"),
		);
		await expect(joinOffice(badJoin, { employee: "x", dir: join(root, "x-home") })).rejects.toThrow(
			/cannot reach the hub/,
		);
	});
});

describe("keyless join (ambient git auth)", () => {
	const ambientHub = join(root, "ambient-office.git");
	const ambientJoin = join(root, "ambient-join.yaml");
	const nouraDir = join(root, "noura-home", ".open-dmo");

	it("joins over the machine's own git access: no office_key, no core.sshCommand", async () => {
		gitIn(root, "init", "--bare", "--initial-branch=main", ambientHub);
		writeFileSync(
			ambientJoin,
			`hub_url: ${ambientHub}\nentity: Test Ministry\nllm:\n  endpoint: http://10.0.0.5:11434/v1\n  model: glm-5.2:cloud\n`,
		);
		// A typed name is bootstrap-only — the roster's name always wins.
		const joined = await joinOffice(ambientJoin, { name: "Wrong Name", employee: "4106", dir: nouraDir });
		expect(joined.dir).toBe(nouraDir);
		expect(joined.name).toBe("Noura Al-Zahrani");
		expect(readFileSync(join(nouraDir, "me.md"), "utf8")).toContain("Noura Al-Zahrani");
		expect(existsSync(join(nouraDir, "system", "entity.md"))).toBe(true);
		expect(existsSync(join(nouraDir, "office_key"))).toBe(false);
		expect(gitIn(nouraDir, "config", "core.sshCommand")).toBe("");
	});

	it("keyless rejoin over a with-key layer removes the stale key and unsets core.sshCommand", async () => {
		// sara joined WITH the office key earlier; rejoining her layer keyless
		// must not keep silently using the old shared key.
		expect(existsSync(join(saraDir, "office_key"))).toBe(true);
		const saraAmbient = join(root, "sara-ambient-join.yaml");
		writeFileSync(
			saraAmbient,
			`hub_url: ${hubPath}\nllm:\n  endpoint: http://10.0.0.5:11434/v1\n  model: glm-5.2:cloud\n`,
		);
		await joinOffice(saraAmbient, { employee: "4103", dir: saraDir });
		expect(existsSync(join(saraDir, "office_key"))).toBe(false);
		expect(gitIn(saraDir, "config", "core.sshCommand")).toBe("");
	});

	it("unreachable hub without a key hints at ambient access", async () => {
		const badJoin = join(root, "ambient-bad-join.yaml");
		writeFileSync(badJoin, `hub_url: ${join(root, "missing-too.git")}\nllm:\n  endpoint: http://x/v1\n  model: m\n`);
		await expect(joinOffice(badJoin, { employee: "x", dir: join(root, "y-home") })).rejects.toThrow(
			/embeds no office key/,
		);
	});

	it("a rejoin with a DIFFERENT id is refused before the layer is touched", async () => {
		// sara's layer is joined as 4103; claiming 4102 would welcome one person
		// while the layer keeps acting as another (me.md is never overwritten).
		const before = readFileSync(join(saraDir, "me.md"), "utf8");
		await expect(joinOffice(ambientJoin, { employee: "4102", dir: saraDir })).rejects.toThrow(
			/already joined as "4103"/,
		);
		expect(readFileSync(join(saraDir, "me.md"), "utf8")).toBe(before);
	});
});

describe("initHub against an existing repo", () => {
	it("seeds a pre-created non-bare hub without re-initing it (setup-hub working tree)", () => {
		const hubDir = join(root, "worktree-hub");
		gitIn(root, "init", "--initial-branch=main", hubDir);
		gitIn(hubDir, "config", "receive.denyCurrentBranch", "updateInstead");
		initHub(hubDir);
		expect(gitIn(hubDir, "config", "core.bare")).toBe("false");
		// the push updated the checked-out tree, not just refs
		expect(existsSync(join(hubDir, "system", "entity.md"))).toBe(true);
		expect(existsSync(join(hubDir, "knowledge-base", "capabilities"))).toBe(true);
	});

	it("a fresh path still becomes a bare repo (standalone init --hub)", () => {
		const bareDir = join(root, "fresh-hub");
		initHub(bareDir);
		expect(gitIn(bareDir, "rev-parse", "--is-bare-repository")).toBe("true");
	});
});

describe("system/llm.yaml — the office LLM config", () => {
	const slimJoin = join(root, "slim-join.yaml");
	const adminDir = join(root, "llm-admin-home", ".open-dmo");
	const workerDir = join(root, "llm-worker-home", ".open-dmo");

	it("a slim join file (no llm block) joins; defaults apply while llm.yaml is a skeleton", async () => {
		writeFileSync(slimJoin, `hub_url: ${hubPath}\n`);
		await joinOffice(slimJoin, { employee: "4107", dir: adminDir });
		await joinOffice(slimJoin, { employee: "4108", dir: workerDir });
		// No llm block lands in the personal config — the office governs.
		expect(readFileSync(join(adminDir, "config.yaml"), "utf8")).not.toContain("llm:");
		const providers = JSON.parse(readFileSync(join(adminDir, "agent", "models.json"), "utf8"));
		expect(providers.providers.ollama.baseUrl).toBe("http://localhost:11434/v1");
	});

	it("filling system/llm.yaml on the hub propagates to every layer on sync — no rejoin", () => {
		writeFileSync(
			join(adminDir, "system", "llm.yaml"),
			"llm:\n  endpoint: https://office.example/v1\n  model: office-model\n  api_key: env://OFFICE_LLM_KEY\n",
		);
		expect(syncRepo(adminDir, { shared: true }).pushed).toBe(true);
		expect(syncRepo(workerDir).pulled).toBe(true);
		// main.ts re-renders at every session start; office sync does too.
		const resolved = renderProviderConfig(workerDir);
		expect(resolved.source).toBe("office");
		const providers = JSON.parse(readFileSync(join(workerDir, "agent", "models.json"), "utf8"));
		expect(providers.providers.ollama.baseUrl).toBe("https://office.example/v1");
		expect(providers.providers.ollama.models[0].id).toBe("office-model");
		expect(providers.providers.ollama.apiKey).toBe(`\${OFFICE_LLM_KEY}`);
	});

	it("a model-only override rides the office endpoint; an endpoint override brings its own key", () => {
		const base = { version: 1 as const, sync: { remote: hubPath, branch: "main" } };
		// Model-only: office endpoint + office key stay.
		writeConfig(workerDir, { ...base, llm: { model: "personal-model" } });
		let resolved = renderProviderConfig(workerDir);
		expect(resolved.endpoint).toBe("https://office.example/v1");
		expect(resolved.model).toBe("personal-model");
		expect(resolved.api_key).toBe("env://OFFICE_LLM_KEY");
		// Endpoint override: the office credential must NOT ride to a
		// personally chosen origin.
		writeConfig(workerDir, { ...base, llm: { endpoint: "https://byok.example/v1", model: "personal-model" } });
		resolved = renderProviderConfig(workerDir);
		expect(resolved.endpoint).toBe("https://byok.example/v1");
		expect(resolved.api_key).toBeUndefined();
		expect(resolved.source).toBe("personal");
	});

	it("a key-only personal override (BYOK, same origin) uses the PERSONAL key on the office endpoint", () => {
		const base = { version: 1 as const, sync: { remote: hubPath, branch: "main" } };
		writeConfig(workerDir, { ...base, llm: { api_key: "sk-personal-key" } });
		const resolved = renderProviderConfig(workerDir);
		expect(resolved.endpoint).toBe("https://office.example/v1");
		expect(resolved.model).toBe("office-model");
		expect(resolved.api_key).toBe("sk-personal-key");
		expect(resolved.source).toBe("personal");
	});

	it("a join-file bootstrap block never shadows a filled office file", async () => {
		// joinFilePath still carries the 10.0.0.5 llm block; this office's
		// system/llm.yaml is filled by now. The block lands as bootstrap_llm
		// (lowest priority), so the OFFICE governs from the very first render.
		const lateDir = join(root, "late-joiner-home", ".open-dmo");
		await joinOffice(joinFilePath, { employee: "4109", dir: lateDir });
		expect(readFileSync(join(lateDir, "config.yaml"), "utf8")).toContain("bootstrap_llm:");
		const providers = JSON.parse(readFileSync(join(lateDir, "agent", "models.json"), "utf8"));
		expect(providers.providers.ollama.baseUrl).toBe("https://office.example/v1");
	});

	it("a broken office file: complete personal overrides still resolve; partial ones fail naming the file", () => {
		writeFileSync(join(workerDir, "system", "llm.yaml"), "llm:\n  endpoint: 42\n");
		const base = { version: 1 as const, sync: { remote: hubPath, branch: "main" } };
		// A complete personal block never touches the office file.
		writeConfig(workerDir, { ...base, llm: { endpoint: "https://byok.example/v1", model: "personal-model" } });
		expect(renderProviderConfig(workerDir).source).toBe("personal");
		// A model-only override needs the office file — loud, named failure.
		writeConfig(workerDir, { ...base, llm: { model: "personal-model" } });
		expect(() => renderProviderConfig(workerDir)).toThrow(/system\/llm.yaml is invalid/);
	});
});

describe("initClient sshCommand plumbing", () => {
	it("writes core.sshCommand when given, before any fetch", () => {
		const dir = join(root, "maha-home", ".open-dmo");
		initClient({
			remote: hubPath,
			me: { name: "Maha Alotaibi", employee_id: "maha" },
			dir,
			sshCommand: "ssh -i /tmp/some-key",
		});
		expect(gitIn(dir, "config", "core.sshCommand")).toBe("ssh -i /tmp/some-key");
	});
});

describe("rejoin safety (unpublished commits and key rotation)", () => {
	it("refuses to rejoin when local commits are ahead of origin/main instead of discarding offline work", async () => {
		const offlineHub = join(root, "offline-rejoin-hub.git");
		const offlineJoin = join(root, "offline-rejoin.yaml");
		const empDir = join(root, "offline-rejoin-home", ".open-dmo");
		gitIn(root, "init", "--bare", "--initial-branch=main", offlineHub);
		writeFileSync(
			offlineJoin,
			`hub_url: ${offlineHub}\nentity: Offline Test\nllm:\n  endpoint: http://10.0.0.5:11434/v1\n  model: glm-5.2:cloud\n`,
		);
		await joinOffice(offlineJoin, { employee: "4103", dir: empDir });

		// Simulate offline work committed locally via syncRepo against an unreachable remote.
		gitIn(empDir, "remote", "set-url", "origin", join(root, "temporarily-offline.git"));
		writeFileSync(
			join(empDir, "system", "activity", "2026-12-18-4103.jsonl"),
			'{"ts":"2026-12-18T10:00:00Z","actor":"4103","action":"offline_draft"}\n',
		);
		const offlineSync = syncRepo(empDir);
		expect(offlineSync.offline).toBe(true);
		expect(offlineSync.committed).toBe(true);
		const unpublishedHead = gitIn(empDir, "rev-parse", "HEAD");
		expect(gitIn(empDir, "rev-list", "--count", "origin/main..HEAD")).toBe("1");

		// Rejoining before publishing must refuse and keep the local commit intact.
		await expect(joinOffice(offlineJoin, { employee: "4103", dir: empDir })).rejects.toThrow(
			/unpublished local commit/i,
		);
		expect(gitIn(empDir, "rev-parse", "HEAD")).toBe(unpublishedHead);
		expect(existsSync(join(empDir, "system", "activity", "2026-12-18-4103.jsonl"))).toBe(true);
	});

	it("preserves existing office_key and core.sshCommand when a keyed rejoin fails connectivity or seat validation", async () => {
		const keyHub = join(root, "key-preserve-hub.git");
		const goodJoin = join(root, "key-preserve-good.yaml");
		const badHostJoin = join(root, "key-preserve-bad-host.yaml");
		const wrongSeatJoin = join(root, "key-preserve-wrong-seat.yaml");
		const empDir = join(root, "key-preserve-home", ".open-dmo");
		const ORIGINAL_KEY = "-----BEGIN OPENSSH PRIVATE KEY-----\nT1JJR0lOQUwtS0VZ\n-----END OPENSSH PRIVATE KEY-----";
		const REPLACEMENT_KEY =
			"-----BEGIN OPENSSH PRIVATE KEY-----\nUkVQTEFDRU1FTlQtS0VZ\n-----END OPENSSH PRIVATE KEY-----";

		gitIn(root, "init", "--bare", "--initial-branch=main", keyHub);
		writeFileSync(
			goodJoin,
			[`hub_url: ${keyHub}`, "ssh_key: |", ...ORIGINAL_KEY.split("\n").map((line) => `  ${line}`), ""].join("\n"),
		);
		await joinOffice(goodJoin, { employee: "4103", dir: empDir });
		const originalKeyOnDisk = readFileSync(join(empDir, "office_key"), "utf8");
		const originalSshCommand = gitIn(empDir, "config", "core.sshCommand");
		expect(originalKeyOnDisk).toContain("T1JJR0lOQUwtS0VZ");

		// 1) Failed connectivity probe must not overwrite office_key.
		writeFileSync(
			badHostJoin,
			[
				`hub_url: ${join(root, "missing-key-hub.git")}`,
				"ssh_key: |",
				...REPLACEMENT_KEY.split("\n").map((line) => `  ${line}`),
				"",
			].join("\n"),
		);
		await expect(joinOffice(badHostJoin, { employee: "4103", dir: empDir })).rejects.toThrow(/cannot reach the hub/);
		expect(readFileSync(join(empDir, "office_key"), "utf8")).toBe(originalKeyOnDisk);
		expect(gitIn(empDir, "config", "core.sshCommand")).toBe(originalSshCommand);

		// 2) Wrong employee seat on rejoin must not overwrite office_key.
		writeFileSync(
			wrongSeatJoin,
			[`hub_url: ${keyHub}`, "ssh_key: |", ...REPLACEMENT_KEY.split("\n").map((line) => `  ${line}`), ""].join("\n"),
		);
		await expect(joinOffice(wrongSeatJoin, { employee: "4102", dir: empDir })).rejects.toThrow(
			/already joined as "4103"/,
		);
		expect(readFileSync(join(empDir, "office_key"), "utf8")).toBe(originalKeyOnDisk);
		expect(gitIn(empDir, "config", "core.sshCommand")).toBe(originalSshCommand);
	});

	it("restores origin and core.sshCommand when syncSharedLayer fails checkout on conflicting local edits", async () => {
		const hubA = join(root, "checkout-fail-hub-a.git");
		const hubB = join(root, "checkout-fail-hub-b.git");
		const joinA = join(root, "checkout-fail-a.yaml");
		const joinB = join(root, "checkout-fail-b.yaml");
		const empDir = join(root, "checkout-fail-home", ".open-dmo");
		const peerDir = join(root, "checkout-fail-peer", ".open-dmo");

		gitIn(root, "init", "--bare", "--initial-branch=main", hubA);
		writeFileSync(joinA, [`hub_url: ${hubA}`, "ssh_key: dummy-key-a-for-tests-only", ""].join("\n"));
		await joinOffice(joinA, { employee: "4103", dir: empDir });
		const originalKeyOnDisk = readFileSync(join(empDir, "office_key"), "utf8");
		const originalSshCommand = gitIn(empDir, "config", "core.sshCommand");
		const originalOrigin = gitIn(empDir, "remote", "get-url", "origin");

		// Clone hubA to hubB and push a change to system/entity.md on hubB.
		gitIn(root, "clone", "--bare", hubA, hubB);
		writeFileSync(joinB, [`hub_url: ${hubB}`, "ssh_key: dummy-key-b-for-tests-only", ""].join("\n"));
		await joinOffice(joinB, { employee: "4102", dir: peerDir });
		writeFileSync(join(peerDir, "system", "entity.md"), "# Updated On Hub B\n");
		gitIn(peerDir, "add", "system/entity.md");
		gitIn(peerDir, "-c", "user.name=Peer", "-c", "user.email=peer@dmo.gov.sa", "commit", "-m", "hub b update");
		gitIn(peerDir, "push", "origin", "main");

		// Local uncommitted edit on the same file makes `git checkout -B main origin/main` fail.
		writeFileSync(join(empDir, "system", "entity.md"), "# Conflicting Uncommitted Local Edit\n");

		await expect(joinOffice(joinB, { employee: "4103", dir: empDir })).rejects.toThrow(/checkout/);
		expect(readFileSync(join(empDir, "office_key"), "utf8")).toBe(originalKeyOnDisk);
		expect(gitIn(empDir, "remote", "get-url", "origin")).toBe(originalOrigin);
		expect(gitIn(empDir, "config", "core.sshCommand")).toBe(originalSshCommand);
		expect(readFileSync(join(empDir, "system", "entity.md"), "utf8")).toBe("# Conflicting Uncommitted Local Edit\n");
	});
});

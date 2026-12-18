import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import spawn from "cross-spawn";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ENV_AGENT_DIR, ENV_SESSION_DIR } from "../src/config.ts";
import { initClient, initHub, syncRepo } from "../src/opendmo/cli.ts";
import { applyPackUpdate, composePacks, discoverPacks, loadHubManifest, planPackUpdate } from "../src/opendmo/packs.ts";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const repoPacksDir = join(repoRoot, "packs");
const codingAgentDir = join(repoRoot, "packages", "coding-agent");

let root: string;
const readOnlyDirs: string[] = [];

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "opendmo-pack-packaging-"));
	readOnlyDirs.length = 0;
});

afterEach(() => {
	for (const dir of readOnlyDirs) {
		if (existsSync(dir)) {
			chmodSync(dir, 0o700);
		}
	}
	rmSync(root, { recursive: true, force: true });
});

function gitStdout(cwd: string, ...args: string[]): string {
	const result = spawn.sync("git", args, { cwd, encoding: "utf8" });
	if (result.status !== 0) {
		throw new Error(`git ${args.join(" ")} failed:\n${result.stderr || result.stdout}`);
	}
	return (result.stdout ?? "").toString().trim();
}

function writeDummyPrivateFiles(clientDir: string, extra: Record<string, string> = {}): string[] {
	const files: Record<string, string> = {
		"me.md": "---\nemployee_id: sara\nname: Sara Alharbi\n---\n\nPrivate notes\n",
		"config.yaml": "version: 1\nllm:\n  api_key: dummy-personal-key\n",
		office_key: "dummy-ssh-private-key-fixture\n",
		"office_key.pub": "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDummyKey dummy@local\n",
		"office-join.yaml": "hub_url: /tmp/hub.git\nssh_key: dummy-join-ssh-key-fixture\n",
		"scratch/note.md": "personal draft\n",
		"agent/auth.json": '{"token":"dummy-auth-token"}\n',
		"agent/models.json": '{"providers":{"ollama":{"apiKey":"dummy-key"}}}\n',
		"agent/sessions/session-1.jsonl": '{"type":"session","id":"s1"}\n',
		"sessions/default-session.jsonl": '{"type":"session","id":"s-default"}\n',
		"logs/runtime.log": "local engine log\n",
		"system/activity/index.yaml": "generated: true\n",
		...extra,
	};
	for (const [rel, content] of Object.entries(files)) {
		const path = join(clientDir, rel);
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, content);
	}
	return Object.keys(files);
}

function withEnv<T>(overrides: Record<string, string | undefined>, fn: () => T): T {
	const saved = new Map<string, string | undefined>();
	for (const [key, value] of Object.entries(overrides)) {
		saved.set(key, process.env[key]);
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
	try {
		return fn();
	} finally {
		for (const [key, value] of saved.entries()) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
	}
}

describe("packs/base gitignore packaging safety", () => {
	it("ships gitignore.template in packs/base (excluding office-join.yaml and sessions/) and composes it to .gitignore", () => {
		const templatePath = join(repoPacksDir, "base", "gitignore.template");
		expect(existsSync(templatePath)).toBe(true);
		expect(existsSync(join(repoPacksDir, "base", ".gitignore"))).toBe(false);

		const template = readFileSync(templatePath, "utf8");
		expect(template).toMatch(/^office-join\.yaml$/m);
		expect(template).toMatch(/^office_key$/m);
		expect(template).toMatch(/^office_key\.pub$/m);
		expect(template).toMatch(/^sessions\/$/m);

		const dest = join(root, "composed-hub");
		mkdirSync(dest, { recursive: true });
		const manifest = composePacks(discoverPacks(repoPacksDir), dest);

		expect(existsSync(join(dest, "gitignore.template"))).toBe(false);
		expect(existsSync(join(dest, ".gitignore"))).toBe(true);
		expect(readFileSync(join(dest, ".gitignore"), "utf8")).toBe(template);
		expect(manifest.packs.base.files[".gitignore"]).toBeDefined();
		expect(manifest.packs.base.files["gitignore.template"]).toBeUndefined();
	});

	it("updates .gitignore from gitignore.template via planPackUpdate and applyPackUpdate", () => {
		const packsV1 = join(root, "packs-v1");
		const packsV2 = join(root, "packs-v2");
		mkdirSync(join(packsV1, "base"), { recursive: true });
		mkdirSync(join(packsV2, "base"), { recursive: true });
		writeFileSync(join(packsV1, "base", "pack.yaml"), "name: base\nversion: 1.0.0\n");
		writeFileSync(join(packsV1, "base", "gitignore.template"), "me.md\noffice_key\n");
		writeFileSync(join(packsV2, "base", "pack.yaml"), "name: base\nversion: 2.0.0\n");
		writeFileSync(join(packsV2, "base", "gitignore.template"), "me.md\noffice_key\nlogs/\n");

		const hubDir = join(root, "hub-update");
		mkdirSync(hubDir, { recursive: true });
		composePacks(discoverPacks(packsV1), hubDir);
		expect(readFileSync(join(hubDir, ".gitignore"), "utf8")).toBe("me.md\noffice_key\n");

		const packs = discoverPacks(packsV2);
		const plan = planPackUpdate(hubDir, packs);
		expect(plan.apply).toEqual([".gitignore"]);
		applyPackUpdate(hubDir, packs, plan);

		expect(readFileSync(join(hubDir, ".gitignore"), "utf8")).toBe("me.md\noffice_key\nlogs/\n");
		expect(loadHubManifest(hubDir)?.packs.base.files[".gitignore"]).toBeDefined();
	});

	it("rejects a pack that ships both .gitignore and gitignore.template", () => {
		const packsDir = join(root, "packs-dup");
		mkdirSync(join(packsDir, "broken"), { recursive: true });
		writeFileSync(join(packsDir, "broken", "pack.yaml"), "name: broken\nversion: 1.0.0\n");
		writeFileSync(join(packsDir, "broken", ".gitignore"), "me.md\n");
		writeFileSync(join(packsDir, "broken", "gitignore.template"), "me.md\n");

		const dest = join(root, "dup-dest");
		mkdirSync(dest, { recursive: true });
		expect(() => composePacks(discoverPacks(packsDir), dest)).toThrow(/gitignore\.template/);
	});

	it("syncRepo uses explicit shared scopes and dynamically excludes join files, custom agent/session dirs, and arbitrary local files even without .gitignore", () => {
		const hubPath = join(root, "hub-no-ignore.git");
		const clientDir = join(root, "client-no-ignore");
		initHub(hubPath, { packsDir: repoPacksDir });
		initClient({
			remote: hubPath,
			me: { name: "Sara Alharbi", employee_id: "sara", language: "English" },
			dir: clientDir,
		});

		// Simulate a hub whose .gitignore was removed or never shipped.
		rmSync(join(clientDir, ".gitignore"), { force: true });

		const customEnvSessionDir = join(clientDir, "custom-env-sessions");
		const customSettingsSessionDir = join(clientDir, "settings-sessions");
		const customAgentDir = join(clientDir, "custom-agent");
		const privatePaths = writeDummyPrivateFiles(clientDir, {
			"agent/settings.json": JSON.stringify({ sessionDir: customSettingsSessionDir }),
			"custom-env-sessions/s-env.jsonl": '{"type":"session","id":"env"}\n',
			"settings-sessions/s-settings.jsonl": '{"type":"session","id":"settings"}\n',
			"custom-agent/auth.json": '{"token":"custom-agent-secret"}\n',
			"custom-agent/sessions/s-agent.jsonl": '{"type":"session","id":"agent"}\n',
			"nested/office-join.yaml": "hub_url: /tmp/hub.git\nssh_key: dummy\n",
			"personal-notes.txt": "private ad-hoc file outside shared office roots\n",
		});

		writeFileSync(join(clientDir, "system", "entity.md"), "# Shared Entity\n");
		writeFileSync(
			join(clientDir, "system", "activity", "2026-12-18-sara.jsonl"),
			`${JSON.stringify({ ts: "2026-12-18T10:00Z", actor: "sara", action: "shared_edit" })}\n`,
		);

		const sharedResult = withEnv(
			{
				[ENV_AGENT_DIR]: customAgentDir,
				[ENV_SESSION_DIR]: customEnvSessionDir,
			},
			() => syncRepo(clientDir, { shared: true }),
		);
		expect(sharedResult.pushed).toBe(true);

		const clientTracked = gitStdout(clientDir, "ls-files").split("\n").filter(Boolean);
		const hubTracked = gitStdout(hubPath, "ls-tree", "-r", "--name-only", "HEAD").split("\n").filter(Boolean);

		expect(clientTracked).toContain("system/entity.md");
		expect(hubTracked).toContain("system/entity.md");
		expect(hubTracked).toContain("system/activity/2026-12-18-sara.jsonl");
		for (const privatePath of privatePaths) {
			expect(clientTracked, `client must not track ${privatePath}`).not.toContain(privatePath);
			expect(hubTracked, `hub must not track ${privatePath}`).not.toContain(privatePath);
		}

		// Non-shared sync must also keep system/activity/index.yaml out even without .gitignore.
		writeFileSync(join(clientDir, "system", "activity", "index.yaml"), "derived-again: true\n");
		writeFileSync(
			join(clientDir, "system", "activity", "2026-12-18-sara-2.jsonl"),
			`${JSON.stringify({ ts: "2026-12-18T10:05Z", actor: "sara", action: "regular_sync" })}\n`,
		);
		const regularResult = syncRepo(clientDir);
		expect(regularResult.pushed).toBe(true);
		const hubTrackedAfter = gitStdout(hubPath, "ls-tree", "-r", "--name-only", "HEAD").split("\n").filter(Boolean);
		expect(hubTrackedAfter).toContain("system/activity/2026-12-18-sara-2.jsonl");
		expect(hubTrackedAfter).not.toContain("system/activity/index.yaml");
	});

	it("syncRepo refuses pre-staged credentials, previously committed sessions, and deleted secrets in outgoing history while preserving local files", () => {
		const hubPath = join(root, "hub-reject-leaks.git");
		initHub(hubPath, { packsDir: repoPacksDir });

		// 1) Pre-staged credential in the git index (e.g. staged by an older unprotected package).
		const stagedClient = join(root, "client-pre-staged");
		initClient({
			remote: hubPath,
			me: { name: "Sara Alharbi", employee_id: "sara", language: "English" },
			dir: stagedClient,
		});
		const hubHeadBeforeStaged = gitStdout(hubPath, "rev-parse", "HEAD");
		writeFileSync(join(stagedClient, "office_key"), "pre-staged-dummy-ssh-key-fixture\n");
		gitStdout(stagedClient, "add", "-f", "office_key");

		expect(() => syncRepo(stagedClient)).toThrow(/office_key[\s\S]*reset/i);
		expect(() => syncRepo(stagedClient, { shared: true })).toThrow(/office_key[\s\S]*reset/i);
		expect(existsSync(join(stagedClient, "office_key"))).toBe(true);
		expect(gitStdout(hubPath, "rev-parse", "HEAD")).toBe(hubHeadBeforeStaged);

		// 2) Previously committed session file in local outgoing commits (including custom session dir).
		const committedClient = join(root, "client-committed-session");
		initClient({
			remote: hubPath,
			me: { name: "Sara Alharbi", employee_id: "sara", language: "English" },
			dir: committedClient,
		});
		const customSessionDir = join(committedClient, "my-custom-sessions");
		mkdirSync(customSessionDir, { recursive: true });
		writeFileSync(join(customSessionDir, "transcript.jsonl"), '{"type":"session","secret":"dummy"}\n');
		gitStdout(committedClient, "add", "-f", "my-custom-sessions/transcript.jsonl");
		gitStdout(committedClient, "commit", "-m", "accidental local session commit");

		expect(() => withEnv({ [ENV_SESSION_DIR]: customSessionDir }, () => syncRepo(committedClient))).toThrow(
			/my-custom-sessions\/transcript\.jsonl[\s\S]*reset/i,
		);
		expect(existsSync(join(customSessionDir, "transcript.jsonl"))).toBe(true);
		expect(gitStdout(hubPath, "rev-parse", "HEAD")).toBe(hubHeadBeforeStaged);

		// 3) Secret committed earlier and deleted in the latest commit (still present in outgoing history).
		const deletedHistoryClient = join(root, "client-deleted-history");
		initClient({
			remote: hubPath,
			me: { name: "Sara Alharbi", employee_id: "sara", language: "English" },
			dir: deletedHistoryClient,
		});
		writeFileSync(join(deletedHistoryClient, "office-join.yaml"), "hub_url: /tmp/hub\nssh_key: DUMMY\n");
		gitStdout(deletedHistoryClient, "add", "-f", "office-join.yaml");
		gitStdout(deletedHistoryClient, "commit", "-m", "accidentally committed join file");
		gitStdout(deletedHistoryClient, "rm", "--cached", "office-join.yaml");
		gitStdout(deletedHistoryClient, "commit", "-m", "removed join file from latest tree");

		expect(() => syncRepo(deletedHistoryClient)).toThrow(/office-join\.yaml[\s\S]*reset/i);
		expect(existsSync(join(deletedHistoryClient, "office-join.yaml"))).toBe(true);
		expect(gitStdout(hubPath, "rev-parse", "HEAD")).toBe(hubHeadBeforeStaged);
	});

	it.runIf(process.platform !== "win32")(
		"installed npm tarballs execute the real CLI (Node-backed payload) in an isolated scratch home without touching caller home or leaking private files to the hub",
		() => {
			const stageRepo = join(root, "stage-repo");
			const payloadDir = join(stageRepo, "packages", "coding-agent", "binaries", "linux-x64");
			const npmHome = join(root, "npm-home");
			const npmCache = join(root, "npm-cache");
			mkdirSync(join(stageRepo, "scripts"), { recursive: true });
			mkdirSync(payloadDir, { recursive: true });
			mkdirSync(npmHome, { recursive: true });
			mkdirSync(npmCache, { recursive: true });

			cpSync(
				join(repoRoot, "scripts", "build-npm-packages.mjs"),
				join(stageRepo, "scripts", "build-npm-packages.mjs"),
			);
			cpSync(join(repoRoot, "scripts", "install.sh"), join(stageRepo, "scripts", "install.sh"));
			cpSync(join(repoRoot, "LICENSE"), join(stageRepo, "LICENSE"));
			cpSync(join(repoRoot, "THIRD-PARTY-NOTICES.md"), join(stageRepo, "THIRD-PARTY-NOTICES.md"));
			cpSync(join(codingAgentDir, "package.json"), join(payloadDir, "package.json"));
			cpSync(repoPacksDir, join(payloadDir, "packs"), { recursive: true });

			// Pack a real Node-backed launcher pointing at the built dist/cli.js (when present)
			// or tsx + src/cli.ts, with OPENDMO_PACKAGE_DIR locked to the installed package dir
			// so resolvePacksDir() loads packs/ from node_modules/opendmo-linux-x64/packs/.
			// Note: this verifies the installed npm launcher/platform tarballs and real CLI code
			// under Node, not a Bun-compiled standalone binary.
			const distCli = join(codingAgentDir, "dist", "cli.js");
			const srcCli = join(codingAgentDir, "src", "cli.ts");
			const tsxCli = join(repoRoot, "node_modules", "tsx", "dist", "cli.mjs");
			const rootTsconfig = join(repoRoot, "tsconfig.json");
			const runnerScript = existsSync(distCli)
				? `#!/usr/bin/env bash
set -euo pipefail
PKG_DIR="$(cd "$(dirname "$0")" && pwd)"
export OPENDMO_PACKAGE_DIR="$PKG_DIR"
exec ${JSON.stringify(process.execPath)} ${JSON.stringify(distCli)} "$@"
`
				: `#!/usr/bin/env bash
set -euo pipefail
PKG_DIR="$(cd "$(dirname "$0")" && pwd)"
export OPENDMO_PACKAGE_DIR="$PKG_DIR"
exec ${JSON.stringify(process.execPath)} ${JSON.stringify(tsxCli)} --tsconfig ${JSON.stringify(rootTsconfig)} ${JSON.stringify(srcCli)} "$@"
`;
			writeFileSync(join(payloadDir, "opendmo"), runnerScript);
			chmodSync(join(payloadDir, "opendmo"), 0o755);

			const clipBase = join(payloadDir, "node_modules", "@mariozechner", "clipboard");
			const clipNative = join(payloadDir, "node_modules", "@mariozechner", "clipboard-linux-x64-gnu");
			mkdirSync(clipBase, { recursive: true });
			mkdirSync(clipNative, { recursive: true });
			writeFileSync(join(clipBase, "package.json"), '{"name":"@mariozechner/clipboard","version":"0.0.1"}\n');
			writeFileSync(
				join(clipNative, "package.json"),
				'{"name":"@mariozechner/clipboard-linux-x64-gnu","version":"0.0.1"}\n',
			);

			const nodeBinDir = dirname(process.execPath);
			const effectivePath = existsSync(join(nodeBinDir, "npm"))
				? `${nodeBinDir}${delimiter}${process.env.PATH ?? ""}`
				: (process.env.PATH ?? "");

			const npmEnv = {
				...process.env,
				PATH: effectivePath,
				HOME: npmHome,
				USERPROFILE: npmHome,
				XDG_CONFIG_HOME: join(npmHome, ".config"),
				XDG_DATA_HOME: join(npmHome, ".local", "share"),
				XDG_STATE_HOME: join(npmHome, ".local", "state"),
				XDG_CACHE_HOME: join(npmHome, ".cache"),
				npm_config_cache: npmCache,
				npm_config_update_notifier: "false",
			};

			const packRun = spawn.sync(
				process.execPath,
				[join(stageRepo, "scripts", "build-npm-packages.mjs"), "--platform", "linux-x64"],
				{ cwd: stageRepo, env: npmEnv, encoding: "utf8" },
			);
			expect(packRun.status, packRun.stderr || packRun.stdout).toBe(0);

			const pkg = JSON.parse(readFileSync(join(payloadDir, "package.json"), "utf8")) as { version: string };
			const npmOutDir = join(stageRepo, "packages", "coding-agent", "binaries", "npm");
			const platformTgz = join(npmOutDir, `opendmo-linux-x64-${pkg.version}.tgz`);
			const launcherTgz = join(npmOutDir, `opendmo-${pkg.version}.tgz`);
			expect(existsSync(platformTgz)).toBe(true);
			expect(existsSync(launcherTgz)).toBe(true);

			const consumerDir = join(root, "consumer");
			mkdirSync(consumerDir, { recursive: true });
			writeFileSync(join(consumerDir, "package.json"), '{"name":"tarball-smoke","private":true}\n');
			const installRun = spawn.sync(
				"npm",
				[
					"install",
					"--ignore-scripts",
					"--offline",
					"--force",
					"--no-audit",
					"--no-fund",
					platformTgz,
					launcherTgz,
				],
				{ cwd: consumerDir, env: npmEnv, encoding: "utf8" },
			);
			expect(installRun.status, installRun.stderr || installRun.stdout).toBe(0);

			const installedPacks = join(consumerDir, "node_modules", "opendmo-linux-x64", "packs");
			expect(existsSync(join(installedPacks, "base", "gitignore.template"))).toBe(true);
			expect(existsSync(join(installedPacks, "base", ".gitignore"))).toBe(false);

			// Create a read-only caller home containing legacy oauth.json files to prove
			// running the installed CLI in an isolated smoke-test home never touches caller files.
			const callerHome = join(root, "caller-home");
			const callerPiAgent = join(callerHome, ".pi", "agent");
			const callerOpendmoAgent = join(callerHome, ".open-dmo", "agent");
			mkdirSync(callerPiAgent, { recursive: true });
			mkdirSync(callerOpendmoAgent, { recursive: true });
			writeFileSync(join(callerPiAgent, "oauth.json"), '{"dummy":"pi-legacy"}\n');
			writeFileSync(join(callerOpendmoAgent, "oauth.json"), '{"dummy":"opendmo-legacy"}\n');
			chmodSync(callerPiAgent, 0o555);
			chmodSync(callerOpendmoAgent, 0o555);
			readOnlyDirs.push(callerPiAgent, callerOpendmoAgent);

			const smokeHome = join(root, "smoke-home");
			const clientDir = join(smokeHome, ".open-dmo");
			const customEnvSessions = join(clientDir, "custom-sessions");
			const customSettingsSessions = join(clientDir, "settings-sessions");
			const customAgentDir = join(clientDir, "custom-agent");
			mkdirSync(join(smokeHome, ".config"), { recursive: true });
			mkdirSync(join(smokeHome, ".local", "share"), { recursive: true });
			mkdirSync(join(smokeHome, ".local", "state"), { recursive: true });
			mkdirSync(join(smokeHome, ".cache"), { recursive: true });
			mkdirSync(join(smokeHome, ".pi", "agent"), { recursive: true });

			const installedBin = join(consumerDir, "node_modules", ".bin", "opendmo");
			const smokeEnv = {
				...process.env,
				PATH: effectivePath,
				HOME: smokeHome,
				USERPROFILE: smokeHome,
				XDG_CONFIG_HOME: join(smokeHome, ".config"),
				XDG_DATA_HOME: join(smokeHome, ".local", "share"),
				XDG_STATE_HOME: join(smokeHome, ".local", "state"),
				XDG_CACHE_HOME: join(smokeHome, ".cache"),
				npm_config_cache: npmCache,
				OPENDMO_CODING_AGENT_DIR: customAgentDir,
				OPENDMO_CODING_AGENT_SESSION_DIR: customEnvSessions,
				PI_CODING_AGENT_DIR: join(smokeHome, ".pi", "agent"),
				PI_CODING_AGENT_SESSION_DIR: join(smokeHome, ".pi", "agent", "sessions"),
			};

			// 1) --version and --list-models run cleanly through the installed launcher without touching caller home.
			const versionRun = spawn.sync(installedBin, ["--version"], {
				cwd: consumerDir,
				env: smokeEnv,
				encoding: "utf8",
			});
			expect(versionRun.status, versionRun.stderr || versionRun.stdout).toBe(0);
			expect(versionRun.stdout.trim()).toBe(pkg.version);

			const modelsRun = spawn.sync(installedBin, ["--list-models"], {
				cwd: consumerDir,
				env: smokeEnv,
				encoding: "utf8",
			});
			expect(modelsRun.status, modelsRun.stderr || modelsRun.stdout).toBe(0);
			expect(existsSync(join(callerPiAgent, "oauth.json"))).toBe(true);
			expect(existsSync(join(callerOpendmoAgent, "oauth.json"))).toBe(true);

			// 2) Seed an empty bare hub and join using the INSTALLED CLI binary.
			const hubPath = join(root, "installed-cli-hub.git");
			gitStdout(root, "init", "--bare", "--initial-branch=main", hubPath);
			const joinFile = join(root, "office-join.yaml");
			writeFileSync(
				joinFile,
				`hub_url: ${hubPath}\nentity: Installed CLI Smoke\nllm:\n  endpoint: http://127.0.0.1:11434/v1\n  model: smoke-model\n`,
			);

			const joinRun = spawn.sync(installedBin, ["employee", "create", "--join", joinFile, "--employee", "4103"], {
				cwd: consumerDir,
				env: smokeEnv,
				encoding: "utf8",
			});
			expect(joinRun.status, joinRun.stderr || joinRun.stdout).toBe(0);
			expect(existsSync(join(clientDir, ".gitignore"))).toBe(true);

			// 3) Drop dummy private files in every supported location and run `opendmo office sync --shared`.
			const privatePaths = writeDummyPrivateFiles(clientDir, {
				"agent/settings.json": JSON.stringify({ sessionDir: customSettingsSessions }),
				"custom-sessions/s-env.jsonl": '{"type":"session","id":"env"}\n',
				"settings-sessions/s-settings.jsonl": '{"type":"session","id":"settings"}\n',
				"custom-agent/auth.json": '{"token":"dummy-custom-agent"}\n',
				"custom-agent/sessions/s-custom.jsonl": '{"type":"session","id":"custom"}\n',
				"personal-notes.txt": "private ad-hoc file\n",
			});
			writeFileSync(join(clientDir, "system", "entity.md"), "# Entity From Installed CLI\n");

			const syncRun = spawn.sync(installedBin, ["office", "sync", "--shared"], {
				cwd: consumerDir,
				env: smokeEnv,
				encoding: "utf8",
			});
			expect(syncRun.status, syncRun.stderr || syncRun.stdout).toBe(0);

			const hubTracked = gitStdout(hubPath, "ls-tree", "-r", "--name-only", "HEAD").split("\n").filter(Boolean);
			expect(hubTracked).toContain(".gitignore");
			expect(hubTracked).toContain("system/entity.md");
			for (const privatePath of privatePaths) {
				expect(hubTracked, `installed CLI hub must not track ${privatePath}`).not.toContain(privatePath);
			}

			// 4) Even if .gitignore is removed, installed CLI office sync --shared must not leak private files.
			rmSync(join(clientDir, ".gitignore"), { force: true });
			writeFileSync(join(clientDir, "system", "entity.md"), "# Entity Without Gitignore\n");
			const syncNoIgnore = spawn.sync(installedBin, ["office", "sync", "--shared"], {
				cwd: consumerDir,
				env: smokeEnv,
				encoding: "utf8",
			});
			expect(syncNoIgnore.status, syncNoIgnore.stderr || syncNoIgnore.stdout).toBe(0);
			const hubTrackedNoIgnore = gitStdout(hubPath, "ls-tree", "-r", "--name-only", "HEAD")
				.split("\n")
				.filter(Boolean);
			for (const privatePath of privatePaths) {
				expect(hubTrackedNoIgnore, `hub without .gitignore must not track ${privatePath}`).not.toContain(
					privatePath,
				);
			}

			// 5) Pre-staged private key must make the installed CLI reject sync before committing or pushing.
			const hubHeadBefore = gitStdout(hubPath, "rev-parse", "HEAD");
			gitStdout(clientDir, "add", "-f", "office_key");
			const blockedSync = spawn.sync(installedBin, ["office", "sync", "--shared"], {
				cwd: consumerDir,
				env: smokeEnv,
				encoding: "utf8",
			});
			expect(blockedSync.status).not.toBe(0);
			expect(`${blockedSync.stderr}\n${blockedSync.stdout}`).toMatch(/office_key[\s\S]*reset/i);
			expect(existsSync(join(clientDir, "office_key"))).toBe(true);
			expect(gitStdout(hubPath, "rev-parse", "HEAD")).toBe(hubHeadBefore);
		},
		120_000,
	);
});

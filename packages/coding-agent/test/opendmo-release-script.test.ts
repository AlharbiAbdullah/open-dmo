import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import spawn from "cross-spawn";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const releaseScript = join(repoRoot, "scripts", "release.mjs");

let root: string;

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "opendmo-release-script-"));
});

afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

function gitStdout(cwd: string, ...args: string[]): string {
	const result = spawn.sync("git", args, { cwd, encoding: "utf8" });
	if (result.status !== 0) {
		throw new Error(`git ${args.join(" ")} failed:\n${result.stderr || result.stdout}`);
	}
	return (result.stdout ?? "").toString().trim();
}

function setupFakeReleaseRepo(): { workDir: string; originDir: string; fakeBin: string; npmLog: string } {
	const originDir = join(root, "origin.git");
	const workDir = join(root, "repo");
	const fakeBin = join(root, "bin");
	const npmLog = join(root, "npm-calls.log");

	mkdirSync(originDir, { recursive: true });
	mkdirSync(join(workDir, "scripts"), { recursive: true });
	mkdirSync(join(workDir, "packages", "ai"), { recursive: true });
	mkdirSync(fakeBin, { recursive: true });

	gitStdout(originDir, "init", "--bare", "--initial-branch=main", ".");

	cpSync(releaseScript, join(workDir, "scripts", "release.mjs"));
	writeFileSync(join(workDir, "packages", "ai", "package.json"), '{\n\t"name": "ai",\n\t"version": "0.3.1"\n}\n');
	writeFileSync(
		join(workDir, "packages", "ai", "CHANGELOG.md"),
		"# Changelog\n\n## [Unreleased]\n\n### Fixed\n\n- Example fix.\n",
	);

	gitStdout(workDir, "init", "--initial-branch=main", ".");
	gitStdout(workDir, "config", "user.name", "Test Maintainer");
	gitStdout(workDir, "config", "user.email", "maintainer@example.com");
	gitStdout(workDir, "remote", "add", "origin", originDir);
	gitStdout(workDir, "add", ".");
	gitStdout(workDir, "commit", "-m", "initial");
	gitStdout(workDir, "push", "-u", "origin", "main");

	const fakeNpm = join(fakeBin, "npm");
	writeFileSync(
		fakeNpm,
		`#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> ${JSON.stringify(npmLog)}
if [[ "$*" == "run version:patch" ]]; then
	"${process.execPath}" -e '
const fs = require("node:fs");
const p = "packages/ai/package.json";
const pkg = JSON.parse(fs.readFileSync(p, "utf8"));
pkg.version = "0.3.2";
fs.writeFileSync(p, JSON.stringify(pkg, null, "\\t") + "\\n");
'
fi
`,
	);
	chmodSync(fakeNpm, 0o755);

	return { workDir, originDir, fakeBin, npmLog };
}

describe.runIf(process.platform !== "win32")("scripts/release.mjs separation of preparation and publishing", () => {
	it("prepares version, changelog, artifacts, and checks without committing, tagging, or pushing", () => {
		const { workDir, originDir, fakeBin, npmLog } = setupFakeReleaseRepo();
		const headBefore = gitStdout(workDir, "rev-parse", "HEAD");
		const originHeadBefore = gitStdout(originDir, "rev-parse", "refs/heads/main");

		const run = spawn.sync(process.execPath, [join(workDir, "scripts", "release.mjs"), "patch"], {
			cwd: workDir,
			encoding: "utf8",
			env: {
				...process.env,
				PATH: `${fakeBin}:${process.env.PATH ?? ""}`,
			},
		});

		expect(run.status, run.stderr || run.stdout).toBe(0);

		const pkgAfter = JSON.parse(readFileSync(join(workDir, "packages", "ai", "package.json"), "utf8")) as {
			version: string;
		};
		expect(pkgAfter.version).toBe("0.3.2");

		const changelogAfter = readFileSync(join(workDir, "packages", "ai", "CHANGELOG.md"), "utf8");
		expect(changelogAfter).toContain("## [0.3.2] - ");
		expect(changelogAfter).not.toContain("## [Unreleased]");

		const npmCalls = readFileSync(npmLog, "utf8").trim().split("\n");
		expect(npmCalls).toEqual([
			"run version:patch",
			"--prefix packages/ai run generate-models",
			"--prefix packages/ai run generate-image-models",
			"run shrinkwrap:coding-agent",
			"run check",
		]);

		// Separation invariant: no commit, no tag, no push.
		expect(gitStdout(workDir, "rev-parse", "HEAD")).toBe(headBefore);
		expect(gitStdout(workDir, "tag", "--list")).toBe("");
		expect(gitStdout(originDir, "rev-parse", "refs/heads/main")).toBe(originHeadBefore);
		expect(gitStdout(originDir, "tag", "--list")).toBe("");
		expect(gitStdout(workDir, "status", "--porcelain")).not.toBe("");
	});

	it("next-cycle restores [Unreleased] sections in the working tree without committing, tagging, or pushing", () => {
		const { workDir, originDir, fakeBin } = setupFakeReleaseRepo();
		writeFileSync(
			join(workDir, "packages", "ai", "CHANGELOG.md"),
			"# Changelog\n\n## [0.3.2] - 2026-12-18\n\n### Fixed\n\n- Example fix.\n",
		);
		gitStdout(workDir, "add", "packages/ai/CHANGELOG.md");
		gitStdout(workDir, "commit", "-m", "Release v0.3.2");
		gitStdout(workDir, "push", "origin", "main");

		const headBefore = gitStdout(workDir, "rev-parse", "HEAD");
		const originHeadBefore = gitStdout(originDir, "rev-parse", "refs/heads/main");

		const run = spawn.sync(process.execPath, [join(workDir, "scripts", "release.mjs"), "next-cycle"], {
			cwd: workDir,
			encoding: "utf8",
			env: {
				...process.env,
				PATH: `${fakeBin}:${process.env.PATH ?? ""}`,
			},
		});

		expect(run.status, run.stderr || run.stdout).toBe(0);
		const changelogAfter = readFileSync(join(workDir, "packages", "ai", "CHANGELOG.md"), "utf8");
		expect(changelogAfter).toContain("# Changelog\n\n## [Unreleased]\n\n## [0.3.2] - 2026-12-18");
		expect(gitStdout(workDir, "rev-parse", "HEAD")).toBe(headBefore);
		expect(gitStdout(workDir, "tag", "--list")).toBe("");
		expect(gitStdout(originDir, "rev-parse", "refs/heads/main")).toBe(originHeadBefore);
	});

	it("release instructions bind tagging to the PR merge commit SHA and isolate smoke tests in a scratch HOME", () => {
		const agentsMd = readFileSync(join(repoRoot, "AGENTS.md"), "utf8");
		const installMd = readFileSync(join(repoRoot, "docs", "install.md"), "utf8");

		// Neither guide may blindly tag origin/main without resolving the merged PR commit SHA.
		expect(agentsMd).not.toContain("git tag v<version> origin/main");
		expect(agentsMd).not.toContain("git rev-parse origin/main");
		expect(agentsMd).toContain("mergeCommit");
		expect(agentsMd).toContain('git tag v<version> "$MERGED_SHA"');

		expect(installMd).not.toContain("git tag vX.Y.Z origin/main");
		expect(installMd).not.toContain("git rev-parse origin/main");
		expect(installMd).toContain("mergeCommit");

		// Consumer smoke test must isolate HOME, XDG, npm cache, agent dir, and session dir.
		expect(agentsMd).toContain("OPENDMO_CODING_AGENT_DIR=");
		expect(agentsMd).toContain("OPENDMO_CODING_AGENT_SESSION_DIR=");
		expect(agentsMd).toContain("PI_CODING_AGENT_DIR=");
		expect(agentsMd).toContain("XDG_CONFIG_HOME=");
		expect(agentsMd).toContain("npm_config_cache=");
	});
});

// build-binaries.sh is GNU-only (find -printf, sha256sum), so Linux alone.
describe.runIf(process.platform === "linux")("scripts/build-binaries.sh README images in the payload", () => {
	const readmeImages = [
		"assets/brand/open-dmo-logo-dark.svg",
		"assets/brand/open-dmo-logo-light.svg",
		"docs/diagrams/architecture.excalidraw.svg",
		"docs/diagrams/tech-stack.excalidraw.svg",
	];
	const bundledIcon = join("packages", "coding-agent", "dist", "modes", "interactive", "assets", "clankolas.png");

	// The real script over a repo of stand-ins: a fake bun, and a fake curl so
	// the optional fd/rg download never reaches the network.
	function buildPayload(images: string[]) {
		const repo = join(root, "repo");
		const fakeBin = join(root, "bin");
		const files: Record<string, string | Buffer> = {
			"README.md": "# open-dmo\n",
			LICENSE: "license\n",
			"THIRD-PARTY-NOTICES.md": "notices\n",
			"packs/base/pack.yaml": "name: base\n",
			"node_modules/@silvia-odwyer/photon-node/photon_rs_bg.wasm": "wasm\n",
			"node_modules/@mariozechner/clipboard/package.json": "{}\n",
			"node_modules/@mariozechner/clipboard-linux-x64-gnu/package.json": "{}\n",
			"packages/coding-agent/package.json": "{}\n",
			"packages/coding-agent/CHANGELOG.md": "# Changelog\n",
			"packages/coding-agent/dist/modes/interactive/theme/dark.json": "{}\n",
			"packages/coding-agent/dist/core/export-html/template.html": "<html></html>\n",
			[bundledIcon]: "bundled icon\n",
			...Object.fromEntries(images.map((path) => [path, readFileSync(join(repoRoot, path))])),
		};
		for (const [path, content] of Object.entries(files)) {
			mkdirSync(dirname(join(repo, path)), { recursive: true });
			writeFileSync(join(repo, path), content);
		}
		mkdirSync(join(repo, "scripts"), { recursive: true });
		cpSync(join(repoRoot, "scripts", "build-binaries.sh"), join(repo, "scripts", "build-binaries.sh"));
		mkdirSync(fakeBin, { recursive: true });
		writeFileSync(join(fakeBin, "bun"), '#!/usr/bin/env bash\nfor out; do :; done\necho binary > "$out"\n', {
			mode: 0o755,
		});
		writeFileSync(join(fakeBin, "curl"), "#!/usr/bin/env bash\nexit 1\n", { mode: 0o755 });

		const run = spawn.sync(
			"bash",
			[join(repo, "scripts", "build-binaries.sh"), "--skip-install", "--skip-deps", "--skip-build"],
			{ encoding: "utf8", env: { ...process.env, PATH: `${fakeBin}:${process.env.PATH ?? ""}` } },
		);
		return { run, output: join(repo, "packages", "coding-agent", "binaries") };
	}

	it("ships the four listed images at the same paths, beside the bundled assets", () => {
		const { run, output } = buildPayload(readmeImages);

		expect(run.status, run.stderr || run.stdout).toBe(0);
		for (const path of readmeImages) {
			const shipped = readFileSync(join(output, "linux-x64", path));
			expect(shipped.equals(readFileSync(join(repoRoot, path))), path).toBe(true);
		}
		expect(readFileSync(join(output, "linux-x64", "assets", "clankolas.png"), "utf8")).toBe("bundled icon\n");
	});

	it("fails and names a listed image the repo does not have, before any archive", () => {
		const [missing, ...present] = readmeImages;
		const { run, output } = buildPayload(present);

		expect(run.status).not.toBe(0);
		expect(run.stderr).toContain(missing);
		expect(existsSync(join(output, "opendmo-linux-x64.tar.gz"))).toBe(false);
	});
});

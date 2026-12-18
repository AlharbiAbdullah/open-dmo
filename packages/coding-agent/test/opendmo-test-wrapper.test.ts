import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import spawn from "cross-spawn";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const testScript = join(repoRoot, "scripts", "test.sh");

let root: string;

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "opendmo-test-wrapper-"));
});

afterEach(() => {
	// Restore write bits before cleanup in case a test locked a fake HOME subdir.
	const fakePiAgent = join(root, "fake-home", ".pi", "agent");
	const fakeOpendmoAgent = join(root, "fake-home", ".open-dmo", "agent");
	for (const dir of [fakePiAgent, fakeOpendmoAgent]) {
		if (existsSync(dir)) {
			chmodSync(dir, 0o700);
		}
	}
	rmSync(root, { recursive: true, force: true });
});

describe.runIf(process.platform !== "win32")("scripts/test.sh scratch home isolation", () => {
	it("never renames caller auth.json files and isolates HOME, agent dirs, and API keys", () => {
		const fakeHome = join(root, "fake-home");
		const scratchTmp = join(root, "tmp");
		const fakeBin = join(root, "bin");
		const reportFile = join(root, "probe.json");

		const piAuth = join(fakeHome, ".pi", "agent", "auth.json");
		const opendmoAuth = join(fakeHome, ".open-dmo", "agent", "auth.json");
		mkdirSync(dirname(piAuth), { recursive: true });
		mkdirSync(dirname(opendmoAuth), { recursive: true });
		mkdirSync(scratchTmp, { recursive: true });
		mkdirSync(fakeBin, { recursive: true });

		writeFileSync(piAuth, '{"provider":"dummy-pi"}\n');
		writeFileSync(opendmoAuth, '{"provider":"dummy-opendmo"}\n');
		// Make caller agent dirs read-only: any attempt to mv auth.json to .bak fails immediately.
		chmodSync(dirname(piAuth), 0o555);
		chmodSync(dirname(opendmoAuth), 0o555);

		const fakeNpm = join(fakeBin, "npm");
		writeFileSync(
			fakeNpm,
			`#!/usr/bin/env bash
set -euo pipefail
"${process.execPath}" -e '
const fs = require("node:fs");
const data = {
  args: process.argv.slice(1),
  home: process.env.HOME,
  userprofile: process.env.USERPROFILE,
  xdgConfig: process.env.XDG_CONFIG_HOME,
  xdgData: process.env.XDG_DATA_HOME,
  xdgState: process.env.XDG_STATE_HOME,
  xdgCache: process.env.XDG_CACHE_HOME,
  opendmoAgentDir: process.env.OPENDMO_CODING_AGENT_DIR,
  opendmoSessionDir: process.env.OPENDMO_CODING_AGENT_SESSION_DIR,
  piAgentDir: process.env.PI_CODING_AGENT_DIR,
  piSessionDir: process.env.PI_CODING_AGENT_SESSION_DIR,
  piNoLocalLlm: process.env.PI_NO_LOCAL_LLM,
  openaiApiKey: process.env.OPENAI_API_KEY ?? null,
  callerPiExists: fs.existsSync(${JSON.stringify(piAuth)}),
  callerPiBakExists: fs.existsSync(${JSON.stringify(`${piAuth}.bak`)}),
  callerOpendmoExists: fs.existsSync(${JSON.stringify(opendmoAuth)}),
  callerOpendmoBakExists: fs.existsSync(${JSON.stringify(`${opendmoAuth}.bak`)}),
};
fs.writeFileSync(${JSON.stringify(reportFile)}, JSON.stringify(data));
' "$@"
`,
		);
		chmodSync(fakeNpm, 0o755);

		const run = spawn.sync("bash", [testScript], {
			cwd: repoRoot,
			encoding: "utf8",
			env: {
				...process.env,
				HOME: fakeHome,
				TMPDIR: scratchTmp,
				PATH: `${fakeBin}:${process.env.PATH ?? ""}`,
				OPENAI_API_KEY: "dummy-key-must-be-unset",
				OPENDMO_CODING_AGENT_SESSION_DIR: join(fakeHome, ".open-dmo", "custom-sessions"),
				PI_CODING_AGENT_SESSION_DIR: join(fakeHome, ".pi", "custom-sessions"),
			},
		});

		expect(run.status, run.stderr || run.stdout).toBe(0);
		expect(existsSync(reportFile)).toBe(true);

		const probe = JSON.parse(readFileSync(reportFile, "utf8")) as {
			args: string[];
			home: string;
			userprofile: string;
			xdgConfig: string;
			xdgData: string;
			xdgState: string;
			xdgCache: string;
			opendmoAgentDir: string;
			opendmoSessionDir: string;
			piAgentDir: string;
			piSessionDir: string;
			piNoLocalLlm: string;
			openaiApiKey: string | null;
			callerPiExists: boolean;
			callerPiBakExists: boolean;
			callerOpendmoExists: boolean;
			callerOpendmoBakExists: boolean;
		};

		expect(probe.args).toEqual(["test"]);
		expect(probe.callerPiExists).toBe(true);
		expect(probe.callerPiBakExists).toBe(false);
		expect(probe.callerOpendmoExists).toBe(true);
		expect(probe.callerOpendmoBakExists).toBe(false);
		expect(probe.home).not.toBe(fakeHome);
		expect(probe.home.startsWith(scratchTmp)).toBe(true);
		expect(probe.userprofile).toBe(probe.home);
		expect(probe.xdgConfig.startsWith(probe.home)).toBe(true);
		expect(probe.xdgData.startsWith(probe.home)).toBe(true);
		expect(probe.xdgState.startsWith(probe.home)).toBe(true);
		expect(probe.xdgCache.startsWith(probe.home)).toBe(true);
		expect(probe.opendmoAgentDir.startsWith(probe.home)).toBe(true);
		expect(probe.opendmoSessionDir.startsWith(probe.home)).toBe(true);
		expect(probe.piAgentDir.startsWith(probe.home)).toBe(true);
		expect(probe.piSessionDir.startsWith(probe.home)).toBe(true);
		expect(probe.piNoLocalLlm).toBe("1");
		expect(probe.openaiApiKey).toBeNull();

		// Scratch home is cleaned up on exit; caller files stay intact.
		expect(existsSync(probe.home)).toBe(false);
		expect(readFileSync(piAuth, "utf8")).toBe('{"provider":"dummy-pi"}\n');
		expect(readFileSync(opendmoAuth, "utf8")).toBe('{"provider":"dummy-opendmo"}\n');
	});
});

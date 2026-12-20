import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SandboxManager } from "@anthropic-ai/sandbox-runtime";
import { afterEach, describe, expect, it } from "vitest";
import { CONFIG_DIR_NAME, ENV_AGENT_DIR } from "../src/config.ts";
import { AuthStorage } from "../src/core/auth-storage.ts";
import { executeBashWithOperations } from "../src/core/bash-executor.ts";
import { loadExtensions } from "../src/core/extensions/loader.ts";
import { ExtensionRunner } from "../src/core/extensions/runner.ts";
import type { ExtensionUIContext, UserBashEventResult } from "../src/core/extensions/types.ts";
import { ModelRegistry } from "../src/core/model-registry.ts";
import { SessionManager } from "../src/core/session-manager.ts";

const sandboxExtensionPath = resolve(
	fileURLToPath(new URL("../examples/extensions/sandbox/index.ts", import.meta.url)),
);

interface HarnessOptions {
	sandboxConfig?: Record<string, unknown>;
	noSandboxFlag?: boolean;
	emptyPathForInit?: boolean;
}

interface SandboxTestHarness {
	projectDir: string;
	secretFile: string;
	protectedFile: string;
	allowedFile: string;
	notifications: Array<{ message: string; type: string | undefined }>;
	statuses: Array<{ key: string; text: string | undefined }>;
	runnerErrors: Array<{ event: string; error: string }>;
	runBashTool: (command: string) => Promise<{ text: string }>;
	runUserBash: (command: string) => Promise<{
		eventResult: UserBashEventResult | undefined;
		executedUnsandboxed: boolean;
		blocked: boolean;
		output: string;
		exitCode: number | undefined;
	}>;
	runSandboxCommand: () => Promise<void>;
	cleanup: () => Promise<void>;
}

async function createSandboxHarness(options: HarnessOptions = {}): Promise<SandboxTestHarness> {
	const originalCwd = process.cwd();
	const originalAgentDir = process.env[ENV_AGENT_DIR];
	const originalPath = process.env.PATH;

	const rootDir = mkdtempSync(join(tmpdir(), "pi-sandbox-ext-test-"));
	const projectDir = join(rootDir, "project");
	const writableDir = join(projectDir, "writable");
	const agentDir = join(rootDir, "agent");
	const emptyBinDir = join(rootDir, "empty-bin");
	mkdirSync(writableDir, { recursive: true });
	mkdirSync(agentDir, { recursive: true });
	mkdirSync(emptyBinDir, { recursive: true });

	const secretFile = join(projectDir, "secret.txt");
	const protectedFile = join(writableDir, "protected.txt");
	const allowedFile = join(writableDir, "allowed.txt");
	writeFileSync(secretFile, "SYNTHETIC_SECRET_TOKEN\n");
	writeFileSync(protectedFile, "ORIGINAL_PROTECTED_VALUE\n");

	if (options.sandboxConfig !== undefined) {
		const configDir = join(projectDir, CONFIG_DIR_NAME);
		mkdirSync(configDir, { recursive: true });
		writeFileSync(join(configDir, "sandbox.json"), JSON.stringify(options.sandboxConfig, null, 2));
	}

	process.env[ENV_AGENT_DIR] = agentDir;
	process.chdir(projectDir);

	const notifications: Array<{ message: string; type: string | undefined }> = [];
	const statuses: Array<{ key: string; text: string | undefined }> = [];
	const runnerErrors: Array<{ event: string; error: string }> = [];

	let runner: ExtensionRunner | undefined;

	const cleanup = async () => {
		try {
			if (runner) {
				await runner.emit({ type: "session_shutdown", reason: "quit" });
			}
		} catch {
			// Ignore shutdown errors in test cleanup
		}
		try {
			await SandboxManager.reset();
		} catch {
			// Ignore reset errors in test cleanup
		}
		process.chdir(originalCwd);
		if (originalAgentDir === undefined) {
			delete process.env[ENV_AGENT_DIR];
		} else {
			process.env[ENV_AGENT_DIR] = originalAgentDir;
		}
		if (originalPath === undefined) {
			delete process.env.PATH;
		} else {
			process.env.PATH = originalPath;
		}
		rmSync(rootDir, { recursive: true, force: true });
	};

	try {
		const loaded = await loadExtensions([sandboxExtensionPath], projectDir);
		if (loaded.errors.length > 0) {
			throw new Error(`Failed to load sandbox extension: ${loaded.errors.map((e) => e.error).join("; ")}`);
		}

		const sessionManager = SessionManager.inMemory(projectDir);
		const modelRegistry = ModelRegistry.create(AuthStorage.create(join(rootDir, "auth.json")));
		runner = new ExtensionRunner(loaded.extensions, loaded.runtime, projectDir, sessionManager, modelRegistry);
		runner.onError((err) => {
			runnerErrors.push({ event: err.event, error: err.error });
		});

		const uiContext = {
			notify: (message: string, type?: string) => {
				notifications.push({ message, type });
			},
			setStatus: (key: string, text: string | undefined) => {
				statuses.push({ key, text });
			},
			theme: {
				fg: (_color: string, text: string) => text,
			},
		} as unknown as ExtensionUIContext;
		runner.setUIContext(uiContext, "tui");

		if (options.noSandboxFlag) {
			runner.setFlagValue("no-sandbox", true);
		}

		if (options.emptyPathForInit) {
			process.env.PATH = emptyBinDir;
		}
		try {
			await runner.emit({ type: "session_start", reason: "startup" });
		} finally {
			if (options.emptyPathForInit) {
				if (originalPath === undefined) {
					delete process.env.PATH;
				} else {
					process.env.PATH = originalPath;
				}
			}
		}
	} catch (err) {
		await cleanup();
		throw err;
	}

	const activeRunner = runner;
	const registeredBash = activeRunner.getAllRegisteredTools().find((t) => t.definition.name === "bash");
	if (!registeredBash) {
		await cleanup();
		throw new Error("Sandbox extension did not register bash tool");
	}

	const runBashTool = async (command: string): Promise<{ text: string }> => {
		const ctx = activeRunner.createContext();
		const res = await registeredBash.definition.execute("call-1", { command, timeout: 5 }, undefined, undefined, ctx);
		const text = res.content
			.filter((c): c is { type: "text"; text: string } => c.type === "text")
			.map((c) => c.text)
			.join("\n");
		return { text };
	};

	const runUserBash = async (command: string) => {
		const eventResult = await activeRunner.emitUserBash({
			type: "user_bash",
			command,
			excludeFromContext: false,
			cwd: projectDir,
		});

		// Mirror interactive-mode.ts handleBashCommand consumer logic:
		// 1. If eventResult?.result exists, InteractiveMode uses it directly and never spawns local bash.
		if (eventResult?.result) {
			return {
				eventResult,
				executedUnsandboxed: false,
				blocked: eventResult.result.exitCode !== 0,
				output: eventResult.result.output,
				exitCode: eventResult.result.exitCode,
			};
		}

		// 2. If eventResult?.operations exists, AgentSession runs executeBashWithOperations(cmd, cwd, operations).
		if (eventResult?.operations) {
			try {
				const bashRes = await executeBashWithOperations(command, projectDir, eventResult.operations);
				return {
					eventResult,
					executedUnsandboxed: false,
					blocked: bashRes.exitCode !== 0,
					output: bashRes.output,
					exitCode: bashRes.exitCode,
				};
			} catch (err) {
				return {
					eventResult,
					executedUnsandboxed: false,
					blocked: true,
					output: err instanceof Error ? err.message : String(err),
					exitCode: undefined,
				};
			}
		}

		// 3. Otherwise InteractiveMode falls through to unsandboxed local bash!
		return {
			eventResult,
			executedUnsandboxed: true,
			blocked: false,
			output: "",
			exitCode: 0,
		};
	};

	const runSandboxCommand = async () => {
		const cmd = activeRunner.getCommand("sandbox");
		if (!cmd) throw new Error("Missing /sandbox command");
		await cmd.handler("", activeRunner.createCommandContext());
	};

	return {
		projectDir,
		secretFile,
		protectedFile,
		allowedFile,
		notifications,
		statuses,
		runnerErrors,
		runBashTool,
		runUserBash,
		runSandboxCommand,
		cleanup,
	};
}

const isLinux = process.platform === "linux";

describe.skipIf(!isLinux)("sandbox example extension", () => {
	const activeCleanups: Array<() => Promise<void>> = [];

	afterEach(async () => {
		while (activeCleanups.length > 0) {
			const fn = activeCleanups.pop();
			if (fn) await fn();
		}
	});

	it("enforces filesystem and network restrictions for valid config across bash tool and user_bash", async () => {
		const server = http.createServer((_req, res) => {
			res.writeHead(200, { "content-type": "text/plain" });
			res.end("LOCAL_PROXY_OK");
		});
		await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
		activeCleanups.push(
			() =>
				new Promise<void>((resolveClose) => {
					server.close(() => resolveClose());
				}),
		);
		const addr = server.address();
		const port = typeof addr === "object" && addr ? addr.port : 0;

		const harness = await createSandboxHarness({
			sandboxConfig: {
				enabled: true,
				network: {
					allowedDomains: ["localhost"],
					deniedDomains: [],
				},
				filesystem: {
					denyRead: ["secret.txt"],
					allowWrite: ["writable"],
					denyWrite: ["writable/protected.txt"],
				},
			},
		});
		activeCleanups.push(harness.cleanup);

		expect(harness.notifications).toContainEqual({ message: "Sandbox initialized", type: "info" });
		expect(harness.statuses.some((s) => s.key === "sandbox" && s.text?.includes("Sandbox:"))).toBe(true);

		// Registered bash tool enforces denyRead, allowWrite, denyWrite
		await expect(harness.runBashTool("cat secret.txt")).rejects.toThrow(/Permission denied/i);
		await harness.runBashTool("echo allowed-ok > writable/allowed.txt");
		expect(readFileSync(harness.allowedFile, "utf-8").trim()).toBe("allowed-ok");
		await expect(harness.runBashTool("echo tampered > writable/protected.txt")).rejects.toThrow();
		expect(readFileSync(harness.protectedFile, "utf-8").trim()).toBe("ORIGINAL_PROTECTED_VALUE");

		// Network proxy allows localhost and blocks non-allowlisted host (127.0.0.1) with bounded timeout
		const allowedNet = await harness.runBashTool(
			`env -u NO_PROXY -u no_proxy curl -sS --max-time 3 http://localhost:${port}/`,
		);
		expect(allowedNet.text.trim()).toBe("LOCAL_PROXY_OK");
		const deniedNet = await harness.runBashTool(
			`env -u NO_PROXY -u no_proxy curl -sS --max-time 3 -o /dev/null -w '%{http_code}' http://127.0.0.1:${port}/ || true`,
		);
		expect(deniedNet.text.trim()).toBe("403");

		// user_bash uses sandboxed operations and enforces the same restrictions
		const userRead = await harness.runUserBash("cat secret.txt");
		expect(userRead.executedUnsandboxed).toBe(false);
		expect(userRead.exitCode).not.toBe(0);
		expect(userRead.output).not.toContain("SYNTHETIC_SECRET_TOKEN");

		const userWriteDenied = await harness.runUserBash("echo tampered-user > writable/protected.txt");
		expect(userWriteDenied.executedUnsandboxed).toBe(false);
		expect(userWriteDenied.exitCode).not.toBe(0);
		expect(readFileSync(harness.protectedFile, "utf-8").trim()).toBe("ORIGINAL_PROTECTED_VALUE");
	});

	it("preserves previously supported single-label deniedDomains like intranet without dropping restrictions", async () => {
		const harness = await createSandboxHarness({
			sandboxConfig: {
				enabled: true,
				network: {
					allowedDomains: ["localhost", "intranet"],
					deniedDomains: ["intranet"],
				},
				filesystem: {
					denyRead: ["secret.txt"],
					allowWrite: ["writable"],
					denyWrite: ["writable/protected.txt"],
				},
			},
		});
		activeCleanups.push(harness.cleanup);

		expect(harness.notifications).toContainEqual({ message: "Sandbox initialized", type: "info" });
		expect(harness.notifications.some((n) => n.type === "error")).toBe(false);

		// Confirm proxy actually rejects Host: intranet with 403 even though intranet is also in allowedDomains
		// (proves deniedDomains: ["intranet"] was preserved, not silently dropped)
		const proxyRes = await harness.runBashTool(
			"env -u NO_PROXY -u no_proxy curl -sS --max-time 3 -o /dev/null -w '%{http_code}' http://intranet/ || true",
		);
		expect(proxyRes.text.trim()).toBe("403");

		// Confirm filesystem restrictions remain enforced on both bash tool and user_bash
		await expect(harness.runBashTool("cat secret.txt")).rejects.toThrow(/Permission denied/i);
		await expect(harness.runBashTool("echo tampered > writable/protected.txt")).rejects.toThrow();
		expect(readFileSync(harness.protectedFile, "utf-8").trim()).toBe("ORIGINAL_PROTECTED_VALUE");

		const userRead = await harness.runUserBash("cat secret.txt");
		expect(userRead.executedUnsandboxed).toBe(false);
		expect(userRead.exitCode).not.toBe(0);
		expect(userRead.output).not.toContain("SYNTHETIC_SECRET_TOKEN");
	});

	it("fails closed in both bash tool and user_bash when enabled config fails schema validation", async () => {
		const harness = await createSandboxHarness({
			sandboxConfig: {
				enabled: true,
				network: {
					allowedDomains: ["*.com"],
					deniedDomains: [],
				},
				filesystem: {
					denyRead: ["secret.txt"],
					allowWrite: ["writable"],
					denyWrite: ["writable/protected.txt"],
				},
			},
		});
		activeCleanups.push(harness.cleanup);

		// Registered bash tool must fail closed without reading secret or overwriting protected file
		await expect(harness.runBashTool("cat secret.txt")).rejects.toThrow(/sandbox/i);
		await expect(harness.runBashTool("echo pwned > writable/protected.txt")).rejects.toThrow(/sandbox/i);
		expect(readFileSync(harness.protectedFile, "utf-8").trim()).toBe("ORIGINAL_PROTECTED_VALUE");

		// user_bash must NOT fall through to unsandboxed execution and ExtensionRunner must not swallow an exception
		const userRead = await harness.runUserBash("cat secret.txt");
		expect(harness.runnerErrors).toEqual([]);
		expect(userRead.executedUnsandboxed).toBe(false);
		expect(userRead.blocked).toBe(true);
		expect(userRead.output).not.toContain("SYNTHETIC_SECRET_TOKEN");

		const markerFile = join(harness.projectDir, "writable", "user-bash-ran.txt");
		const userWrite = await harness.runUserBash(`echo ran > ${markerFile}`);
		expect(harness.runnerErrors).toEqual([]);
		expect(userWrite.executedUnsandboxed).toBe(false);
		expect(userWrite.blocked).toBe(true);
		expect(existsSync(markerFile)).toBe(false);

		expect(harness.notifications.some((n) => n.type === "error")).toBe(true);
		expect(
			harness.statuses.some(
				(s) => s.key === "sandbox" && s.text !== undefined && /unavailable|blocked|failed/i.test(s.text),
			),
		).toBe(true);

		// /sandbox command communicates unavailable protection instead of claiming disabled
		const beforeCount = harness.notifications.length;
		await harness.runSandboxCommand();
		const cmdNotices = harness.notifications.slice(beforeCount);
		expect(cmdNotices.some((n) => n.type === "error" && /unavailable|blocked|failed/i.test(n.message))).toBe(true);
	});

	it("fails closed in both bash tool and user_bash when SandboxManager.initialize fails", async () => {
		const harness = await createSandboxHarness({
			sandboxConfig: {
				enabled: true,
				network: {
					allowedDomains: [],
					deniedDomains: [],
				},
				filesystem: {
					denyRead: ["secret.txt"],
					allowWrite: ["writable"],
					denyWrite: ["writable/protected.txt"],
				},
			},
			emptyPathForInit: true,
		});
		activeCleanups.push(harness.cleanup);

		await expect(harness.runBashTool("cat secret.txt")).rejects.toThrow(/sandbox/i);
		await expect(harness.runBashTool("echo pwned > writable/protected.txt")).rejects.toThrow(/sandbox/i);
		expect(readFileSync(harness.protectedFile, "utf-8").trim()).toBe("ORIGINAL_PROTECTED_VALUE");

		const markerFile = join(harness.projectDir, "writable", "init-fail-user-bash.txt");
		const userRes = await harness.runUserBash(`echo ran > ${markerFile}`);
		expect(harness.runnerErrors).toEqual([]);
		expect(userRes.executedUnsandboxed).toBe(false);
		expect(userRes.blocked).toBe(true);
		expect(existsSync(markerFile)).toBe(false);

		expect(harness.notifications.some((n) => n.type === "error")).toBe(true);
		expect(
			harness.statuses.some(
				(s) => s.key === "sandbox" && s.text !== undefined && /unavailable|blocked|failed/i.test(s.text),
			),
		).toBe(true);
	});

	it("preserves explicit disable behavior via --no-sandbox flag and config enabled: false", async () => {
		const flagHarness = await createSandboxHarness({
			sandboxConfig: {
				enabled: true,
				network: { allowedDomains: [], deniedDomains: [] },
				filesystem: { denyRead: ["secret.txt"], allowWrite: ["."], denyWrite: ["protected.txt"] },
			},
			noSandboxFlag: true,
		});
		activeCleanups.push(flagHarness.cleanup);

		expect(flagHarness.notifications).toContainEqual({
			message: "Sandbox disabled via --no-sandbox",
			type: "warning",
		});
		const flagRead = await flagHarness.runBashTool("cat secret.txt");
		expect(flagRead.text.trim()).toBe("SYNTHETIC_SECRET_TOKEN");
		const flagUserBash = await flagHarness.runUserBash("cat secret.txt");
		expect(flagUserBash.eventResult).toBeUndefined();
		expect(flagUserBash.executedUnsandboxed).toBe(true);

		await flagHarness.cleanup();
		activeCleanups.pop();

		const configHarness = await createSandboxHarness({
			sandboxConfig: {
				enabled: false,
				network: { allowedDomains: [], deniedDomains: [] },
				filesystem: { denyRead: ["secret.txt"], allowWrite: ["."], denyWrite: ["protected.txt"] },
			},
		});
		activeCleanups.push(configHarness.cleanup);

		expect(configHarness.notifications).toContainEqual({
			message: "Sandbox disabled via config",
			type: "info",
		});
		const configRead = await configHarness.runBashTool("cat secret.txt");
		expect(configRead.text.trim()).toBe("SYNTHETIC_SECRET_TOKEN");
		const configUserBash = await configHarness.runUserBash("cat secret.txt");
		expect(configUserBash.eventResult).toBeUndefined();
		expect(configUserBash.executedUnsandboxed).toBe(true);

		const beforeCount = configHarness.notifications.length;
		await configHarness.runSandboxCommand();
		expect(configHarness.notifications.slice(beforeCount)).toContainEqual({
			message: "Sandbox is disabled",
			type: "info",
		});
	});
});

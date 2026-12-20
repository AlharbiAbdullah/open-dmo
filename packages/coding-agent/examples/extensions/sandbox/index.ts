/**
 * Sandbox Extension - OS-level sandboxing for bash commands
 *
 * Uses @anthropic-ai/sandbox-runtime to enforce filesystem and network
 * restrictions on bash commands at the OS level (sandbox-exec on macOS,
 * bubblewrap on Linux).
 *
 * Note: this example intentionally overrides the built-in `bash` tool to show
 * how built-in tools can be replaced. Alternatively, you could sandbox `bash`
 * via `tool_call` input mutation without replacing the tool.
 *
 * Config files (merged, project takes precedence):
 * - ~/.pi/agent/extensions/sandbox.json (global)
 * - <cwd>/.pi/sandbox.json (project-local)
 *
 * Example .pi/sandbox.json:
 * ```json
 * {
 *   "enabled": true,
 *   "network": {
 *     "allowedDomains": ["github.com", "*.github.com"],
 *     "deniedDomains": []
 *   },
 *   "filesystem": {
 *     "denyRead": ["~/.ssh", "~/.aws"],
 *     "allowWrite": [".", "/tmp"],
 *     "denyWrite": [".env"]
 *   }
 * }
 * ```
 *
 * Usage:
 * - `pi -e ./sandbox` - sandbox enabled with default/config settings
 * - `pi -e ./sandbox --no-sandbox` - disable sandboxing
 * - `/sandbox` - show current sandbox configuration
 *
 * Setup:
 * 1. Copy sandbox/ directory to ~/.pi/agent/extensions/
 * 2. Run `npm install` in ~/.pi/agent/extensions/sandbox/
 *
 * Linux also requires: bubblewrap, socat, ripgrep
 */

import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SandboxManager, SandboxRuntimeConfigSchema } from "@anthropic-ai/sandbox-runtime";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { type BashOperations, CONFIG_DIR_NAME, createBashTool, getAgentDir } from "@earendil-works/pi-coding-agent";

// Scoped local config contract for the fields this example merges and forwards
// to SandboxManager.initialize (upstream @anthropic-ai/sandbox-runtime@0.0.26
// declares zod ^3.24.1, so its inferred SandboxRuntimeConfig type degrades under
// zod v4 >=4.6.7; unused optional fields such as ripgrep, mandatoryDenySearchDepth,
// allowPty, and seccomp are intentionally omitted here). Runtime enforcement
// runs through SandboxRuntimeConfigSchema.parse() at the initialize boundary.
interface SandboxNetworkConfig {
	allowedDomains: string[];
	deniedDomains: string[];
	allowUnixSockets?: string[];
	allowAllUnixSockets?: boolean;
	allowLocalBinding?: boolean;
	httpProxyPort?: number;
	socksProxyPort?: number;
}

interface SandboxFilesystemConfig {
	denyRead: string[];
	allowWrite: string[];
	denyWrite: string[];
	allowGitConfig?: boolean;
}

interface SandboxConfig {
	enabled?: boolean;
	network: SandboxNetworkConfig;
	filesystem: SandboxFilesystemConfig;
	ignoreViolations?: Record<string, string[]>;
	enableWeakerNestedSandbox?: boolean;
}

type SandboxState =
	| { status: "uninitialized" }
	| { status: "disabled"; reason: string }
	| { status: "active"; config: SandboxConfig }
	| { status: "failed"; reason: string };

const SINGLE_LABEL_HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSingleLabelHostname(value: unknown): value is string {
	return typeof value === "string" && SINGLE_LABEL_HOSTNAME_RE.test(value);
}

function replaceSingleLabelHostnamesForSchema(domains: unknown): unknown {
	if (!Array.isArray(domains)) return domains;
	return domains.map((entry) => (isSingleLabelHostname(entry) ? "localhost" : entry));
}

function validateRuntimeConfig(config: SandboxConfig) {
	if (config.enabled !== undefined && typeof config.enabled !== "boolean") {
		throw new Error("Invalid sandbox config: enabled must be a boolean");
	}

	// Upstream domainPatternSchema rejects single-label hostnames other than
	// "localhost", even though SandboxManager's runtime matcher accepts them
	// (e.g. deniedDomains: ["intranet"]). Substitute only RFC-1123 single-label
	// hostnames during Zod schema validation, then restore the original values
	// so invalid patterns ("*", "*.com", URLs, ports, non-strings) still fail.
	const schemaNetwork = isPlainObject(config.network)
		? {
				...config.network,
				allowedDomains: replaceSingleLabelHostnamesForSchema(config.network.allowedDomains),
				deniedDomains: replaceSingleLabelHostnamesForSchema(config.network.deniedDomains),
			}
		: config.network;

	const parsed = SandboxRuntimeConfigSchema.parse({
		network: schemaNetwork,
		filesystem: config.filesystem,
		...(config.ignoreViolations !== undefined ? { ignoreViolations: config.ignoreViolations } : {}),
		...(config.enableWeakerNestedSandbox !== undefined
			? { enableWeakerNestedSandbox: config.enableWeakerNestedSandbox }
			: {}),
	});

	return {
		...parsed,
		network: {
			...parsed.network,
			allowedDomains: [...config.network.allowedDomains],
			deniedDomains: [...config.network.deniedDomains],
		},
	};
}

function formatBlockedMessage(state: SandboxState): string {
	if (state.status === "failed") {
		return `Sandbox unavailable (bash blocked): ${state.reason}`;
	}
	return "Sandbox not initialized (bash blocked)";
}

const DEFAULT_CONFIG: SandboxConfig = {
	enabled: true,
	network: {
		allowedDomains: [
			"npmjs.org",
			"*.npmjs.org",
			"registry.npmjs.org",
			"registry.yarnpkg.com",
			"pypi.org",
			"*.pypi.org",
			"github.com",
			"*.github.com",
			"api.github.com",
			"raw.githubusercontent.com",
		],
		deniedDomains: [],
	},
	filesystem: {
		denyRead: ["~/.ssh", "~/.aws", "~/.gnupg"],
		allowWrite: [".", "/tmp"],
		denyWrite: [".env", ".env.*", "*.pem", "*.key"],
	},
};

function parseConfigFile(configPath: string): Partial<SandboxConfig> {
	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(configPath, "utf-8"));
	} catch (e) {
		throw new Error(`Could not parse ${configPath}: ${e instanceof Error ? e.message : String(e)}`);
	}
	if (!isPlainObject(parsed)) {
		throw new Error(`Invalid sandbox config in ${configPath}: expected a JSON object`);
	}
	return parsed as Partial<SandboxConfig>;
}

function loadConfig(cwd: string): SandboxConfig {
	const projectConfigPath = join(cwd, CONFIG_DIR_NAME, "sandbox.json");
	const globalConfigPath = join(getAgentDir(), "extensions", "sandbox.json");

	const globalConfig = existsSync(globalConfigPath) ? parseConfigFile(globalConfigPath) : {};
	const projectConfig = existsSync(projectConfigPath) ? parseConfigFile(projectConfigPath) : {};

	return deepMerge(deepMerge(DEFAULT_CONFIG, globalConfig), projectConfig);
}

function deepMerge(base: SandboxConfig, overrides: Partial<SandboxConfig>): SandboxConfig {
	const result: SandboxConfig = { ...base };

	if (overrides.enabled !== undefined) result.enabled = overrides.enabled;
	if (overrides.network !== undefined) {
		result.network = isPlainObject(overrides.network)
			? { ...base.network, ...overrides.network }
			: (overrides.network as SandboxNetworkConfig);
	}
	if (overrides.filesystem !== undefined) {
		result.filesystem = isPlainObject(overrides.filesystem)
			? { ...base.filesystem, ...overrides.filesystem }
			: (overrides.filesystem as SandboxFilesystemConfig);
	}

	const extOverrides = overrides as {
		ignoreViolations?: Record<string, string[]>;
		enableWeakerNestedSandbox?: boolean;
	};
	const extResult = result as { ignoreViolations?: Record<string, string[]>; enableWeakerNestedSandbox?: boolean };

	if (extOverrides.ignoreViolations !== undefined) {
		extResult.ignoreViolations = extOverrides.ignoreViolations;
	}
	if (extOverrides.enableWeakerNestedSandbox !== undefined) {
		extResult.enableWeakerNestedSandbox = extOverrides.enableWeakerNestedSandbox;
	}

	return result;
}

function createSandboxedBashOps(): BashOperations {
	return {
		async exec(command, cwd, { onData, signal, timeout }) {
			if (!existsSync(cwd)) {
				throw new Error(`Working directory does not exist: ${cwd}`);
			}

			const wrappedCommand = await SandboxManager.wrapWithSandbox(command);

			return new Promise((resolve, reject) => {
				const child = spawn("bash", ["-c", wrappedCommand], {
					cwd,
					detached: true,
					stdio: ["ignore", "pipe", "pipe"],
				});

				let timedOut = false;
				let timeoutHandle: NodeJS.Timeout | undefined;

				if (timeout !== undefined && timeout > 0) {
					timeoutHandle = setTimeout(() => {
						timedOut = true;
						if (child.pid) {
							try {
								process.kill(-child.pid, "SIGKILL");
							} catch {
								child.kill("SIGKILL");
							}
						}
					}, timeout * 1000);
				}

				child.stdout?.on("data", onData);
				child.stderr?.on("data", onData);

				child.on("error", (err) => {
					if (timeoutHandle) clearTimeout(timeoutHandle);
					reject(err);
				});

				const onAbort = () => {
					if (child.pid) {
						try {
							process.kill(-child.pid, "SIGKILL");
						} catch {
							child.kill("SIGKILL");
						}
					}
				};

				signal?.addEventListener("abort", onAbort, { once: true });

				child.on("close", (code) => {
					if (timeoutHandle) clearTimeout(timeoutHandle);
					signal?.removeEventListener("abort", onAbort);

					if (signal?.aborted) {
						reject(new Error("aborted"));
					} else if (timedOut) {
						reject(new Error(`timeout:${timeout}`));
					} else {
						resolve({ exitCode: code });
					}
				});
			});
		},
	};
}

export default function (pi: ExtensionAPI) {
	pi.registerFlag("no-sandbox", {
		description: "Disable OS-level sandboxing for bash commands",
		type: "boolean",
		default: false,
	});

	const localCwd = process.cwd();
	const localBash = createBashTool(localCwd);

	let sandboxState: SandboxState = { status: "uninitialized" };

	pi.registerTool({
		...localBash,
		label: "bash (sandboxed)",
		async execute(id, params, signal, onUpdate, _ctx) {
			if (sandboxState.status === "disabled") {
				return localBash.execute(id, params, signal, onUpdate);
			}

			if (sandboxState.status !== "active") {
				throw new Error(formatBlockedMessage(sandboxState));
			}

			const sandboxedBash = createBashTool(localCwd, {
				operations: createSandboxedBashOps(),
			});
			return sandboxedBash.execute(id, params, signal, onUpdate);
		},
	});

	pi.on("user_bash", () => {
		if (sandboxState.status === "disabled") return;
		if (sandboxState.status !== "active") {
			// Return a terminal result rather than throwing or returning undefined:
			// ExtensionRunner swallows user_bash exceptions into undefined, which
			// causes InteractiveMode to fall through to unsandboxed local bash.
			return {
				result: {
					output: formatBlockedMessage(sandboxState),
					exitCode: 1,
					cancelled: false,
					truncated: false,
				},
			};
		}
		return { operations: createSandboxedBashOps() };
	});

	pi.on("session_start", async (_event, ctx) => {
		const noSandbox = pi.getFlag("no-sandbox") as boolean;

		if (noSandbox) {
			sandboxState = { status: "disabled", reason: "Sandbox disabled via --no-sandbox" };
			ctx.ui.notify("Sandbox disabled via --no-sandbox", "warning");
			return;
		}

		try {
			const config = loadConfig(ctx.cwd);

			if (config.enabled === false) {
				sandboxState = { status: "disabled", reason: "Sandbox disabled via config" };
				ctx.ui.notify("Sandbox disabled via config", "info");
				return;
			}

			const platform = process.platform;
			if (platform !== "darwin" && platform !== "linux") {
				sandboxState = { status: "disabled", reason: `Sandbox not supported on ${platform}` };
				ctx.ui.notify(`Sandbox not supported on ${platform}`, "warning");
				return;
			}

			// SandboxManager.initialize stores the config without validating it;
			// validate at this boundary so malformed JSON fails explicitly even
			// though upstream SandboxRuntimeConfig types degrade under zod v4.
			const runtimeConfig = validateRuntimeConfig(config);

			await SandboxManager.initialize(runtimeConfig);

			sandboxState = { status: "active", config: runtimeConfig };

			const networkCount = runtimeConfig.network.allowedDomains.length;
			const writeCount = runtimeConfig.filesystem.allowWrite.length;
			ctx.ui.setStatus(
				"sandbox",
				ctx.ui.theme.fg("accent", `🔒 Sandbox: ${networkCount} domains, ${writeCount} write paths`),
			);
			ctx.ui.notify("Sandbox initialized", "info");
		} catch (err) {
			const reason = err instanceof Error ? err.message : String(err);
			sandboxState = { status: "failed", reason };
			ctx.ui.setStatus("sandbox", ctx.ui.theme.fg("error", "🔒 Sandbox unavailable (bash blocked)"));
			ctx.ui.notify(`Sandbox initialization failed (bash blocked): ${reason}`, "error");
		}
	});

	pi.on("session_shutdown", async () => {
		if (sandboxState.status === "active") {
			try {
				await SandboxManager.reset();
			} catch {
				// Ignore cleanup errors
			}
			sandboxState = { status: "uninitialized" };
		}
	});

	pi.registerCommand("sandbox", {
		description: "Show sandbox configuration",
		handler: async (_args, ctx) => {
			if (sandboxState.status === "disabled") {
				ctx.ui.notify("Sandbox is disabled", "info");
				return;
			}

			if (sandboxState.status !== "active") {
				ctx.ui.notify(formatBlockedMessage(sandboxState), "error");
				return;
			}

			const config = sandboxState.config;
			const lines = [
				"Sandbox Configuration:",
				"",
				"Network:",
				`  Allowed: ${config.network?.allowedDomains?.join(", ") || "(none)"}`,
				`  Denied: ${config.network?.deniedDomains?.join(", ") || "(none)"}`,
				"",
				"Filesystem:",
				`  Deny Read: ${config.filesystem?.denyRead?.join(", ") || "(none)"}`,
				`  Allow Write: ${config.filesystem?.allowWrite?.join(", ") || "(none)"}`,
				`  Deny Write: ${config.filesystem?.denyWrite?.join(", ") || "(none)"}`,
			];
			ctx.ui.notify(lines.join("\n"), "info");
		},
	});
}

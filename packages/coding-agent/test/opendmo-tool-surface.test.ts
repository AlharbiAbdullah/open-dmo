import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { DefaultResourceLoader } from "../src/core/resource-loader.ts";
import { createAgentSession } from "../src/core/sdk.ts";
import { SessionManager } from "../src/core/session-manager.ts";
import { SettingsManager } from "../src/core/settings-manager.ts";
import { opendmoExtension } from "../src/opendmo/extension.ts";
import { createOpendmoTools, EXPECTED_TOOLS, STRIPPED_BUILTIN_TOOLS } from "../src/opendmo/tools/registry.ts";

const tempDir = mkdtempSync(join(tmpdir(), "opendmo-tools-"));
const agentDir = join(tempDir, "agent");
mkdirSync(agentDir, { recursive: true });

afterAll(() => {
	rmSync(tempDir, { recursive: true, force: true });
});

async function createOpendmoSession() {
	const settingsManager = SettingsManager.create(tempDir, agentDir);
	const resourceLoader = new DefaultResourceLoader({
		cwd: tempDir,
		agentDir,
		settingsManager,
		extensionFactories: [opendmoExtension],
	});
	await resourceLoader.reload();
	const { session } = await createAgentSession({
		cwd: tempDir,
		agentDir,
		settingsManager,
		sessionManager: SessionManager.inMemory(),
		resourceLoader,
		noTools: "builtin",
		excludeTools: [...STRIPPED_BUILTIN_TOOLS],
	});
	await session.bindExtensions({});
	return session;
}

describe("opendmo tool surface", () => {
	it("registry factory and EXPECTED_TOOLS agree", () => {
		expect(Object.keys(createOpendmoTools()).sort()).toEqual([...EXPECTED_TOOLS].sort());
	});

	it("session with the bundled extension exposes exactly EXPECTED_TOOLS", async () => {
		const session = await createOpendmoSession();
		expect(session.getActiveToolNames().sort()).toEqual([...EXPECTED_TOOLS].sort());
	});

	it("stripped coding tools are absent and cannot be re-enabled by name", async () => {
		const session = await createOpendmoSession();
		for (const name of STRIPPED_BUILTIN_TOOLS) {
			session.setActiveToolsByName([name, ...EXPECTED_TOOLS]);
			expect(session.getActiveToolNames()).not.toContain(name);
		}
	});
});

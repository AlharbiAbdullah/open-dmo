import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { initHub } from "../src/opendmo/hub.ts";
import { syncSharedLayer } from "../src/opendmo/layer-sync.ts";

// Git for Windows turns on core.autocrlf for the whole machine. The pack
// manifest compares file hashes, so a layer checked out with CRLF looks
// edited by the office and no pack update ever applies.
describe("shared layer line endings", () => {
	const root = mkdtempSync(join(tmpdir(), "opendmo-line-endings-"));
	const realGitConfig = process.env.GIT_CONFIG_GLOBAL;

	afterEach(() => {
		if (realGitConfig === undefined) delete process.env.GIT_CONFIG_GLOBAL;
		else process.env.GIT_CONFIG_GLOBAL = realGitConfig;
		rmSync(root, { recursive: true, force: true });
	});

	it("keeps the hub's bytes when the machine converts line endings", () => {
		const gitConfig = join(root, "gitconfig");
		writeFileSync(gitConfig, "[core]\n\tautocrlf = true\n");
		process.env.GIT_CONFIG_GLOBAL = gitConfig;

		const hub = join(root, "hub.git");
		initHub(hub);
		const layer = syncSharedLayer({ remote: hub, dir: join(root, "layer") });

		expect(readFileSync(join(layer, "system", "policy.yaml"), "utf8")).not.toContain("\r");
	});
});

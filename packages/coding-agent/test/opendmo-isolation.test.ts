import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CONFIG_DIR_NAME } from "../src/config.ts";

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("opendmo state isolation", () => {
	it("uses .open-dmo as its config dir name", () => {
		expect(CONFIG_DIR_NAME).toBe(".open-dmo");
	});

	it("never touches ~/.pi when the CLI runs", () => {
		const home = mkdtempSync(join(tmpdir(), "opendmo-home-"));
		try {
			const out = execFileSync(process.execPath, [join(pkgRoot, "dist", "cli.js"), "--version"], {
				env: { ...process.env, HOME: home, USERPROFILE: home },
				encoding: "utf8",
			});
			expect(out.trim()).not.toBe("");
			expect(existsSync(join(home, ".pi"))).toBe(false);
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	});
});

import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { getToolPath } from "../src/utils/tools-manager.ts";

// fd/rg ship in the payload's bin/ so first run needs no GitHub download (an
// air-gapped office cannot reach it). getPackageDir() is that install dir, and
// OPENDMO_PACKAGE_DIR overrides it, which lets us pin the bundle location here.

describe("getToolPath prefers a payload-bundled tool", () => {
	const cleanup: string[] = [];
	const prev = process.env.OPENDMO_PACKAGE_DIR;

	afterEach(() => {
		if (prev === undefined) delete process.env.OPENDMO_PACKAGE_DIR;
		else process.env.OPENDMO_PACKAGE_DIR = prev;
		for (const dir of cleanup) rmSync(dir, { recursive: true, force: true });
		cleanup.length = 0;
	});

	it("resolves fd from <install>/bin when the payload bundles it", () => {
		const pkg = mkdtempSync(join(tmpdir(), "opendmo-pkg-"));
		cleanup.push(pkg);
		mkdirSync(join(pkg, "bin"), { recursive: true });
		const fd = join(pkg, "bin", "fd");
		writeFileSync(fd, "#!/bin/sh\necho fd\n");
		chmodSync(fd, 0o755);
		process.env.OPENDMO_PACKAGE_DIR = pkg;
		expect(getToolPath("fd")).toBe(fd);
	});

	it("never returns the bundled path when the payload has no bin/", () => {
		const pkg = mkdtempSync(join(tmpdir(), "opendmo-pkg-empty-"));
		cleanup.push(pkg);
		process.env.OPENDMO_PACKAGE_DIR = pkg;
		// Falls through to the download cache / system PATH / null — but must not
		// claim the nonexistent bundled binary.
		expect(getToolPath("fd")).not.toBe(join(pkg, "bin", "fd"));
	});
});

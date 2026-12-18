import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { loadAdmin } from "../src/opendmo/admin.ts";
import { officeV2Dir } from "./opendmo-fixtures.ts";

const tempRoot = mkdtempSync(join(tmpdir(), "opendmo-admin-"));
let tempCount = 0;

afterAll(() => {
	rmSync(tempRoot, { recursive: true, force: true });
});

function tempDir(): string {
	const dir = join(tempRoot, `case-${++tempCount}`);
	mkdirSync(dir, { recursive: true });
	return dir;
}

describe("admin views + statuses", () => {
	it("loads the fixture defaults", () => {
		const admin = loadAdmin(officeV2Dir());
		expect(Object.keys(admin.views ?? {}).sort()).toEqual(["employee_default", "manager_default"]);
		expect(admin.views?.manager_default.show).toContain("downstream");
		expect(admin.views?.manager_default.colors.upstream).toBe("teal");
		expect(admin.statuses?.task_overlays).toContain("needs-approval");
		expect(admin.statuses?.agent_statuses).toEqual(["available", "out-of-office", "unavailable"]);
	});

	it("missing files leave fields undefined", () => {
		const admin = loadAdmin(tempDir());
		expect(admin.views).toBeUndefined();
		expect(admin.statuses).toBeUndefined();
	});

	it("a malformed file throws with its path", () => {
		const dir = tempDir();
		mkdirSync(join(dir, "system", "admin"), { recursive: true });
		writeFileSync(join(dir, "system", "admin", "statuses.yaml"), "task_overlays: nope\n");
		expect(() => loadAdmin(dir)).toThrow(/statuses\.yaml.*invalid/s);

		const dir2 = tempDir();
		mkdirSync(join(dir2, "system", "admin"), { recursive: true });
		writeFileSync(join(dir2, "system", "admin", "board-views.yaml"), "views:\n  broken:\n    colors: {}\n");
		expect(() => loadAdmin(dir2)).toThrow(/board-views\.yaml.*invalid/s);
	});
});

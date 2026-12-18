import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { loadMe, type Me, writeMe } from "../src/opendmo/config.ts";
import { writeMeV2 } from "./opendmo-fixtures.ts";

const tempRoot = mkdtempSync(join(tmpdir(), "opendmo-me-"));
let tempCount = 0;

afterAll(() => {
	rmSync(tempRoot, { recursive: true, force: true });
});

function tempDir(): string {
	const dir = join(tempRoot, `case-${++tempCount}`);
	mkdirSync(dir, { recursive: true });
	return dir;
}

describe("me.md v2", () => {
	it("loads a v2 me.md (employee_id + optional active_agent_id)", () => {
		const dir = tempDir();
		writeMeV2(dir, {
			employeeId: "nora",
			activeAgentId: "nora.bi-data-analytics.bi-manager",
			name: "Nora Almutairi",
		});
		const loaded = loadMe(dir);
		expect(loaded.me.employee_id).toBe("nora");
		expect(loaded.me.active_agent_id).toBe("nora.bi-data-analytics.bi-manager");
		expect(loaded.me.name).toBe("Nora Almutairi");
	});

	it("rejects a v1 me.md (roles:) loud — clean break", () => {
		const dir = tempDir();
		writeFileSync(join(dir, "me.md"), `---\nname: Nora Almutairi\nroles:\n  - governance\n---\n`);
		expect(() => loadMe(dir)).toThrow(/me\.md is invalid/);
	});

	it("rejects a me.md without employee_id", () => {
		const dir = tempDir();
		writeFileSync(join(dir, "me.md"), `---\nname: Nora Almutairi\n---\n`);
		expect(() => loadMe(dir)).toThrow(/me\.md is invalid/);
	});

	it("writeMe scaffolds a valid v2 file that loads back", () => {
		const dir = tempDir();
		const me: Me = { employee_id: "nora", name: "Nora Almutairi", language: "English" };
		writeMe(dir, me);
		const loaded = loadMe(dir);
		expect(loaded.me.employee_id).toBe("nora");
		expect(loaded.me.active_agent_id).toBeUndefined();
	});
});

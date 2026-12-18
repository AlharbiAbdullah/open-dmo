import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

// collectWelcomeData reads the layer through getOpendmoDir() — point it at
// this test's scratch layer (same pattern as opendmo-board.test.ts).
let layerDir = "";
vi.mock("../src/opendmo/config.ts", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../src/opendmo/config.ts")>();
	return { ...actual, getOpendmoDir: () => layerDir || actual.getOpendmoDir() };
});

import {
	collectWelcomeData,
	renderWelcomeBannerPlain,
	type WelcomeData,
} from "../src/modes/interactive/welcome-art.ts";
import { writeConfig, writeMe } from "../src/opendmo/config.ts";

const fullData: WelcomeData = {
	version: "0.1.0",
	name: "Yasser",
	title: "Data Engineer",
	entity: "Ministry of Culture",
	agent: "Data Analyst",
	model: "glm-5.2:cloud",
	modelSuffix: "localhost:11434",
	mode: "ask",
	hub: "synced 2m ago · main",
	board: { pending: 2, activeOwn: 3, capacity: 5, overdue: 1, blocked: 0, backlog: 4, backlogUrgent: 1 },
};

function lines(banner: string | undefined): string[] {
	expect(banner).toBeDefined();
	return (banner as string).split("\n");
}

describe("welcome banner", () => {
	it("renders the full layout on a wide terminal", () => {
		const out = lines(renderWelcomeBannerPlain(120, fullData));
		const text = out.join("\n");
		expect(text).toContain("Yasser"); // the employee, in the Human panel
		expect(text).toContain("Data Engineer"); // the job title, from employees.yaml
		expect(text).toContain("Ministry of Culture");
		expect(text).toContain("Data Analyst"); // the active agent's capability
		expect(text).toContain("glm-5.2:cloud");
		expect(text).toContain("localhost:11434");
		// the board digest: what needs me, my load, my flags, the unpicked backlog
		expect(text).toContain("2 need you");
		expect(text).toContain("3 active");
		expect(text).toContain("5 cap");
		expect(text).toContain("1 overdue");
		expect(text).toContain("4 unpicked");
		expect(text).toContain("1 urgent");
		// the masthead: wordmark + tagline, then the built by / version ledger
		expect(text).toContain("open-dmo");
		expect(text).toContain("Every task, paired.");
		expect(text).toContain("built by");
		expect(text).toContain("Abdullah Alharbi");
		expect(text).toContain("version");
		expect(text).toContain("0.1.0");
		// grouped panels, plus the tip box
		expect(text).toContain("Human");
		expect(text).toContain("Agent");
		expect(text).toContain("Board");
		expect(text).toContain("tip");
		for (const line of out) expect(line.length).toBeLessThan(120);
	});

	it("gives Human and Agent seats the same width and height", () => {
		const out = lines(renderWelcomeBannerPlain(120, fullData));
		const topIdx = out.findIndex((l) => l.includes(" Human ") && l.includes(" Agent "));
		expect(topIdx).toBeGreaterThan(-1);
		const top = out[topIdx];
		// Two equal panels: the row splits into left box + gutter + right box,
		// and both boxes span the same number of columns.
		const first = top.indexOf("┌");
		const mid = top.indexOf("┐");
		const second = top.indexOf("┌", mid);
		const last = top.lastIndexOf("┐");
		expect(mid - first).toBe(last - second);
		// Same height: both close on the same bottom-border row.
		const bottom = out.slice(topIdx + 1).find((l) => l.startsWith("└"));
		expect(bottom).toBeDefined();
		expect((bottom as string).indexOf("└")).toBe(first);
		expect((bottom as string).lastIndexOf("┘")).toBe(last);
	});

	it("spans one field: masthead rule, Board, and tip box share a width", () => {
		const out = lines(renderWelcomeBannerPlain(120, fullData));
		const rule = out.find((l) => /^─+$/.test(l));
		expect(rule).toBeDefined();
		const board = out.find((l) => l.includes(" Board "));
		const tipBox = out.find((l) => l.includes(" tip "));
		expect(board?.length).toBe(rule?.length);
		expect(tipBox?.length).toBe(rule?.length);
	});

	it("keeps the full-width Board panel rectangular", () => {
		const out = lines(renderWelcomeBannerPlain(120, fullData));
		// The Board panel spans the whole field alone on its rows, so its
		// top/bottom borders must be equal width and aligned.
		const topIdx = out.findIndex((l) => l.includes(" Board "));
		const leftCol = out[topIdx].indexOf("┌");
		const rightCol = out[topIdx].lastIndexOf("┐");
		expect(rightCol).toBeGreaterThan(leftCol);
		let closed = false;
		for (let j = topIdx + 1; j < out.length; j++) {
			if (out[j][leftCol] === "└") {
				expect(out[j].lastIndexOf("┘")).toBe(rightCol);
				closed = true;
				break;
			}
			expect(out[j][leftCol]).toBe("│");
			expect(out[j][rightCol]).toBe("│");
		}
		expect(closed).toBe(true);
	});

	it("clips a hub row longer than the field instead of breaking the Board border", () => {
		const lone: WelcomeData = {
			version: "0.1.0",
			mode: "ask",
			hub: `synced 8d ago · ${"a-very-long-branch-name-".repeat(8)}end`,
		};
		const out = lines(renderWelcomeBannerPlain(120, lone));
		const topIdx = out.findIndex((l) => l.includes(" Board "));
		const leftCol = out[topIdx].indexOf("┌");
		const rightCol = out[topIdx].lastIndexOf("┐");
		for (let j = topIdx + 1; j < out.length; j++) {
			if (out[j][leftCol] === "└") {
				expect(out[j].lastIndexOf("┘")).toBe(rightCol);
				return;
			}
			expect(out[j][leftCol]).toBe("│");
			expect(out[j][rightCol]).toBe("│");
		}
		throw new Error("Board panel never closed");
	});

	it("drops to the compact ledger on a narrow terminal", () => {
		const out = lines(renderWelcomeBannerPlain(50, fullData));
		const text = out.join("\n");
		expect(text).not.toContain("│"); // no panel boxes in compact
		expect(text).toContain(", Yasser.");
		expect(text).toContain("office");
		expect(text).toContain("glm-5.2:cloud");
		expect(text).toContain("2 need you");
		expect(text).toContain("4 unpicked");
		for (const line of out) expect(line.length).toBeLessThan(50);
	});

	it("returns undefined when even the compact ledger does not fit", () => {
		expect(renderWelcomeBannerPlain(30, fullData)).toBeUndefined();
	});

	it("keeps the empty seat visible before opendmo employee create", () => {
		const bare: WelcomeData = { version: "0.1.0", mode: "ask" };
		const text = lines(renderWelcomeBannerPlain(120, bare)).join("\n");
		expect(text).toContain("open-dmo"); // the masthead is always there
		// The pair is incomplete and the empty chair says so: the Human seat
		// stays, holding the join command instead of identity rows.
		expect(text).toContain("Human");
		expect(text).toContain("no one seated yet");
		expect(text).toContain("opendmo employee create");
		expect(text).toContain("not configured");
		expect(text).not.toContain("Employee"); // no identity rows yet
		// the tip is always there
		expect(text).toContain("tip");
	});

	it("shows act mode when the session is pinned to act", () => {
		const text = lines(renderWelcomeBannerPlain(120, { ...fullData, mode: "act" })).join("\n");
		expect(text).toContain("act · write tools on");
	});

	it("quiets the digest and hides Flagged when the board is clean", () => {
		const clean: WelcomeData = {
			...fullData,
			board: { pending: 0, activeOwn: 2, capacity: 5, overdue: 0, blocked: 0, backlog: 0, backlogUrgent: 0 },
		};
		const text = lines(renderWelcomeBannerPlain(120, clean)).join("\n");
		expect(text).not.toContain("Flagged"); // no overdue, no blocked
		expect(text).toContain("clear"); // pending: nothing needs me
		expect(text).toContain("none unpicked"); // empty backlog
	});

	it("omits the board digest before any tasks exist", () => {
		const noBoard: WelcomeData = { ...fullData, board: undefined };
		const text = lines(renderWelcomeBannerPlain(120, noBoard)).join("\n");
		expect(text).not.toContain("Backlog");
		expect(text).not.toContain("Pending");
		expect(text).toContain("synced 2m ago · main"); // the hub row still shows
	});
});

describe("collectWelcomeData: truthful office and model rows", () => {
	const root = mkdtempSync(join(tmpdir(), "opendmo-welcome-"));
	afterAll(() => {
		layerDir = "";
		rmSync(root, { recursive: true, force: true });
	});

	it("never shows a FILL-ME entity; the join-file name (config.entity) backs it up", () => {
		layerDir = join(root, "layer-entity");
		mkdirSync(join(layerDir, "system"), { recursive: true });
		writeMe(layerDir, { name: "yasser", employee_id: "1234", language: "English" });
		writeConfig(layerDir, { version: 1, entity: "example-dmo" });
		// The pack-seeded skeleton: entity.md exists but is still a template.
		writeFileSync(join(layerDir, "system", "entity.md"), "# Our entity\n\nName (EN): FILL-ME\n");
		const data = collectWelcomeData("0.2.7");
		expect(data.entity).toBe("example-dmo");
	});

	it("a filled entity.md wins over the config fallback", () => {
		layerDir = join(root, "layer-filled");
		mkdirSync(join(layerDir, "system"), { recursive: true });
		writeMe(layerDir, { name: "yasser", employee_id: "1234", language: "English" });
		writeConfig(layerDir, { version: 1, entity: "example-dmo" });
		writeFileSync(join(layerDir, "system", "entity.md"), "# Our entity\n\nName (EN): Example Authority\n");
		const data = collectWelcomeData("0.2.7");
		expect(data.entity).toBe("Example Authority");
	});

	it("the model row shows the RESOLVED office llm (system/llm.yaml), not the personal block alone", () => {
		layerDir = join(root, "layer-llm");
		mkdirSync(join(layerDir, "system"), { recursive: true });
		writeMe(layerDir, { name: "yasser", employee_id: "1234", language: "English" });
		writeConfig(layerDir, { version: 1 }); // no personal llm block
		writeFileSync(
			join(layerDir, "system", "llm.yaml"),
			"llm:\n  endpoint: https://openrouter.ai/api/v1\n  model: z-ai/glm-5.2\n",
		);
		const data = collectWelcomeData("0.2.7");
		expect(data.model).toBe("z-ai/glm-5.2");
		expect(data.modelSuffix).toBe("openrouter.ai");
	});

	it("kernel defaults are not configuration — the model row stays empty", () => {
		layerDir = join(root, "layer-none");
		mkdirSync(layerDir, { recursive: true });
		writeMe(layerDir, { name: "yasser", employee_id: "1234", language: "English" });
		writeConfig(layerDir, { version: 1 });
		const data = collectWelcomeData("0.2.7");
		expect(data.model).toBeUndefined();
	});
});

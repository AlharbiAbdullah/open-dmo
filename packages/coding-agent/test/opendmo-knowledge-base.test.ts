import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { expandCitation, kbSliceFor, loadKb, lookup } from "../src/opendmo/knowledge-base.ts";

// The shipped seed is the fixture.
const seedDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "packs", "base");
const kb = loadKb(seedDir);

const tempLayer = mkdtempSync(join(tmpdir(), "opendmo-kb-"));

afterAll(() => {
	rmSync(tempLayer, { recursive: true, force: true });
});

describe("KB loader over the shipped seed", () => {
	it("loads all 14 kb files + cross-map + rulings + contacts", () => {
		// 11 framework files + contacts + domains in the frameworks map
		// (cross-map and rulings held separately)
		expect(kb.frameworks.size).toBe(13);
		expect(kb.concepts.length).toBeGreaterThanOrEqual(12);
		expect(kb.rulings).toEqual([]);
		expect(kb.contacts).toBeTruthy();
	});

	it("citation expansion: canonical → every mapped framework ID", () => {
		const expanded = expandCitation(kb, "OPEN-DMO-GOV-004.1");
		expect(expanded?.title).toContain("Classification levels");
		const frameworks = expanded?.maps.map((m) => m.framework);
		expect(frameworks).toContain("NDMO");
		expect(frameworks).toContain("NCA-ECC");
	});

	it("concept-level expansion unions all spec maps", () => {
		const expanded = expandCitation(kb, "OPEN-DMO-GOV-004");
		expect(expanded?.maps.length).toBeGreaterThanOrEqual(4);
	});

	it("lookup finds framework controls by ID and by text", () => {
		expect(lookup(kb, "NDMO-DG.2.1")).toContain("governance policy");
		expect(lookup(kb, "breach", "pdpl")).toContain("Art. 20");
	});

	it("lookup answers contacts questions (the Sara story)", () => {
		const result = lookup(kb, "data protection officer");
		expect(result.toLowerCase()).toContain("legal");
	});

	it("lookup refuses to invent on a miss", () => {
		expect(lookup(kb, "quantum blockchain compliance")).toContain("Do not invent");
	});

	it("kbSliceFor lists only frameworks the agent declares AND the kb has", () => {
		const slice = kbSliceFor(kb, ["ndmo", "pdpl", "cross-map", "nonexistent"]);
		expect(slice).toContain("ndmo");
		expect(slice).not.toContain("nonexistent");
	});
});

describe("entity rulings overlay", () => {
	it("a ruling overrides the baseline in canonical lookups", () => {
		const layer = join(tempLayer, "with-ruling");
		mkdirSync(join(layer, "knowledge-base"), { recursive: true });
		writeFileSync(
			join(layer, "knowledge-base", "cross-map.yaml"),
			`concepts:
  - canonical: OPEN-DMO-GOV-004
    title: Data classification scheme exists
    specs:
      - canonical: OPEN-DMO-GOV-004.1
        title: Classification levels defined
        framework_maps:
          - framework: NDMO
            id: NDMO-DC.1.1
`,
		);
		writeFileSync(
			join(layer, "knowledge-base", "entity-rulings.yaml"),
			`rulings:
  - on: OPEN-DMO-GOV-004.1
    ruling: We adopt 5 levels, aligning to NCA over NDMO.
    decided_by: cdo
`,
		);
		const kbWithRuling = loadKb(layer);
		const result = lookup(kbWithRuling, "OPEN-DMO-GOV-004.1");
		expect(result).toContain("ENTITY RULING");
		expect(result).toContain("5 levels");
	});
});

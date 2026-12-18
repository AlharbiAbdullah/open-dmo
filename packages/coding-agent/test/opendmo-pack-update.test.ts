import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { initClient, initHub, runDoctor, syncRepo } from "../src/opendmo/cli.ts";
import {
	applyPackUpdate,
	discoverPacks,
	loadHubManifest,
	planPackUpdate,
	renderUpdatePlan,
} from "../src/opendmo/packs.ts";

const root = mkdtempSync(join(tmpdir(), "opendmo-pack-update-"));
const hubPath = join(root, "hub.git");
const officeDir = join(root, "home", ".open-dmo");
const packsV1 = join(root, "packs-v1");
const packsV2 = join(root, "packs-v2");

function writePackTree(packsRoot: string, version: string, files: Record<string, string>): void {
	const dir = join(packsRoot, "alpha");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, "pack.yaml"), `name: alpha\nversion: ${version}\n`);
	for (const [rel, content] of Object.entries(files)) {
		const path = join(dir, rel);
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, content);
	}
}

// v1: what the office originally installed.
writePackTree(packsV1, "1.0.0", {
	"knowledge-base/a.yaml": "a: v1\n",
	"knowledge-base/b.yaml": "b: v1\n",
	"knowledge-base/c.yaml": "c: v1\n",
	"entity.md": "# Our entity\n\nName: FILL-ME\n",
});
// v2: a changes, b changes (office edited it), c changes (office deleted it),
// new.yaml appears, entity.md stays identical.
writePackTree(packsV2, "2.0.0", {
	"knowledge-base/a.yaml": "a: v2\n",
	"knowledge-base/b.yaml": "b: v2\n",
	"knowledge-base/c.yaml": "c: v2\n",
	"knowledge-base/new.yaml": "brand: new\n",
	"entity.md": "# Our entity\n\nName: FILL-ME\n",
});

initHub(hubPath, { packsDir: packsV1 });
initClient({ remote: hubPath, me: { name: "Salem Alqahtani", employee_id: "salem" }, dir: officeDir });
// Office reality: b edited (the skeleton-fill case), c deleted.
writeFileSync(join(officeDir, "knowledge-base", "b.yaml"), "b: office-truth\n");
unlinkSync(join(officeDir, "knowledge-base", "c.yaml"));
syncRepo(officeDir, { shared: true });

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

describe("planPackUpdate", () => {
	const plan = planPackUpdate(officeDir, discoverPacks(packsV2));

	it("applies pack-changed office-untouched files only", () => {
		expect(plan.apply).toEqual(["knowledge-base/a.yaml"]);
	});

	it("adds new-in-pack files", () => {
		expect(plan.add).toEqual(["knowledge-base/new.yaml"]);
	});

	it("refuses office-edited AND office-deleted files (never resurrects)", () => {
		expect(plan.refuse).toEqual(["knowledge-base/b.yaml", "knowledge-base/c.yaml"]);
	});

	it("counts pack-unchanged files instead of listing them", () => {
		expect(plan.skipped).toBeGreaterThanOrEqual(1); // entity.md
	});

	it("renders versions and every list", () => {
		const rendered = renderUpdatePlan(plan);
		expect(rendered).toContain("alpha: 1.0.0 → 2.0.0");
		expect(rendered).toContain("knowledge-base/a.yaml");
		expect(rendered).toContain("refused");
	});

	it("a hub without a manifest is a provisioning error", () => {
		const bare = mkdtempSync(join(tmpdir(), "opendmo-nomanifest-"));
		expect(() => planPackUpdate(bare, discoverPacks(packsV2))).toThrow(/predates the pack layout/);
		rmSync(bare, { recursive: true, force: true });
	});
});

describe("doctor content check + applyPackUpdate", () => {
	it("doctor reports version skew before the update", async () => {
		const checks = await runDoctor(officeDir, { packsDir: packsV2 });
		const content = checks.find((c) => c.name === "content");
		expect(content?.ok).toBe(false);
		expect(content?.detail).toContain("update-packs");
	});

	it("apply writes exactly the plan, advances the manifest, preserves office reality", () => {
		const packs = discoverPacks(packsV2);
		const plan = planPackUpdate(officeDir, packs);
		applyPackUpdate(officeDir, packs, plan);

		expect(readFileSync(join(officeDir, "knowledge-base", "a.yaml"), "utf8")).toBe("a: v2\n");
		expect(readFileSync(join(officeDir, "knowledge-base", "new.yaml"), "utf8")).toBe("brand: new\n");
		expect(readFileSync(join(officeDir, "knowledge-base", "b.yaml"), "utf8")).toBe("b: office-truth\n");
		expect(existsSync(join(officeDir, "knowledge-base", "c.yaml"))).toBe(false);

		const manifest = loadHubManifest(officeDir);
		expect(manifest?.packs.alpha.version).toBe("2.0.0");
		// Refused files keep their OLD recorded sha: a later update still
		// distinguishes office edits from pack changes.
		const v1Plan = planPackUpdate(officeDir, discoverPacks(packsV2));
		expect(v1Plan.apply).toEqual([]);
		expect(v1Plan.refuse).toEqual(["knowledge-base/b.yaml", "knowledge-base/c.yaml"]);
	});

	it("doctor content check is clean after the update", async () => {
		const checks = await runDoctor(officeDir, { packsDir: packsV2 });
		expect(checks.find((c) => c.name === "content")?.ok).toBe(true);
	});

	it("the update survives sync --shared to the hub", () => {
		const result = syncRepo(officeDir, { shared: true });
		expect(result.pushed).toBe(true);
	});
});

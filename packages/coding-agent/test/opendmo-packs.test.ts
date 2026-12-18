import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import {
	composePacks,
	contentSha16,
	discoverPacks,
	HUB_MANIFEST_FILE,
	loadHubManifest,
	SKELETON_SENTINEL,
} from "../src/opendmo/packs.ts";

const repoPacksDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "packs");

let root: string;

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "opendmo-packs-"));
});

afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

function writePack(name: string, version: string, files: Record<string, string>): string {
	const dir = join(root, "packs", name);
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, "pack.yaml"), `name: ${name}\nversion: ${version}\n`);
	for (const [rel, content] of Object.entries(files)) {
		const path = join(dir, rel);
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, content);
	}
	return dir;
}

describe("discoverPacks", () => {
	it("finds the repo base pack with a valid manifest", () => {
		const packs = discoverPacks(repoPacksDir);
		const base = packs.find((p) => p.manifest.name === "base");
		expect(base).toBeDefined();
		expect(base?.manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
	});

	it("rejects duplicate pack names", () => {
		writePack("alpha", "1.0.0", { "knowledge-base/a.yaml": "a: 1\n" });
		const dir2 = join(root, "packs", "alpha-copy");
		mkdirSync(dir2, { recursive: true });
		writeFileSync(join(dir2, "pack.yaml"), "name: alpha\nversion: 2.0.0\n");
		expect(() => discoverPacks(join(root, "packs"))).toThrow(/Duplicate pack name "alpha"/);
	});

	it("rejects an invalid manifest naming the file", () => {
		const dir = join(root, "packs", "broken");
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "pack.yaml"), "version: 1.0.0\n");
		expect(() => discoverPacks(join(root, "packs"))).toThrow(/pack\.yaml: invalid pack manifest/);
	});

	it("rejects an empty packs root", () => {
		mkdirSync(join(root, "packs"), { recursive: true });
		expect(() => discoverPacks(join(root, "packs"))).toThrow(/contains no packs/);
	});

	it("orders by depends: an overlay lands after its base even when its name sorts first", () => {
		writePack("zbase", "1.0.0", { "knowledge-base/x.yaml": "from: zbase\n" });
		const overlay = join(root, "packs", "aaa-overlay");
		mkdirSync(overlay, { recursive: true });
		writeFileSync(join(overlay, "pack.yaml"), "name: aaa-overlay\nversion: 1.0.0\ndepends: [zbase]\n");
		writeFileSync(join(overlay, "kb-x.marker"), "x");
		const order = discoverPacks(join(root, "packs")).map((p) => p.manifest.name);
		expect(order.indexOf("zbase")).toBeLessThan(order.indexOf("aaa-overlay"));
	});

	it("rejects unknown dependencies and cycles", () => {
		writePack("solo", "1.0.0", { "knowledge-base/s.yaml": "s: 1\n" });
		const dir = join(root, "packs", "wants-ghost");
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "pack.yaml"), "name: wants-ghost\nversion: 1.0.0\ndepends: [ghost]\n");
		expect(() => discoverPacks(join(root, "packs"))).toThrow(/unknown pack "ghost"/);
		writeFileSync(join(dir, "pack.yaml"), "name: wants-ghost\nversion: 1.0.0\ndepends: [cyclic]\n");
		const dir2 = join(root, "packs", "cyclic");
		mkdirSync(dir2, { recursive: true });
		writeFileSync(join(dir2, "pack.yaml"), "name: cyclic\nversion: 1.0.0\ndepends: [wants-ghost]\n");
		expect(() => discoverPacks(join(root, "packs"))).toThrow(/dependency cycle/);
	});
});

describe("loadHubManifest validation", () => {
	it("a malformed manifest fails loudly naming the file", () => {
		const dest = join(root, "hub-bad");
		mkdirSync(join(dest, "system"), { recursive: true });
		writeFileSync(join(dest, HUB_MANIFEST_FILE), "packs:\n  base: not-an-object\n");
		expect(() => loadHubManifest(dest)).toThrow(/hub-manifest\.yaml: invalid hub manifest/);
	});
});

describe("composePacks", () => {
	it("copies files, skips pack.yaml, and records shas in the hub manifest", () => {
		writePack("alpha", "1.0.0", { "knowledge-base/a.yaml": "a: 1\n", ".gitignore": "me.md\n" });
		const dest = join(root, "hub");
		mkdirSync(dest, { recursive: true });
		const manifest = composePacks(discoverPacks(join(root, "packs")), dest);

		expect(readFileSync(join(dest, "knowledge-base", "a.yaml"), "utf8")).toBe("a: 1\n");
		expect(readFileSync(join(dest, ".gitignore"), "utf8")).toBe("me.md\n");
		expect(existsSync(join(dest, "pack.yaml"))).toBe(false);
		expect(manifest.packs.alpha.version).toBe("1.0.0");
		expect(manifest.packs.alpha.files["knowledge-base/a.yaml"]).toBe(contentSha16("a: 1\n"));

		const onDisk = loadHubManifest(dest);
		expect(onDisk).toEqual(manifest);
	});

	it("later packs win file-by-file and take manifest ownership", () => {
		writePack("alpha", "1.0.0", {
			"knowledge-base/shared.yaml": "from: alpha\n",
			"knowledge-base/only-alpha.yaml": "x: 1\n",
		});
		writePack("zeta", "0.2.0", { "knowledge-base/shared.yaml": "from: zeta\n" });
		const dest = join(root, "hub");
		mkdirSync(dest, { recursive: true });
		const manifest = composePacks(discoverPacks(join(root, "packs")), dest);

		expect(readFileSync(join(dest, "knowledge-base", "shared.yaml"), "utf8")).toBe("from: zeta\n");
		expect(manifest.packs.zeta.files["knowledge-base/shared.yaml"]).toBe(contentSha16("from: zeta\n"));
		expect(manifest.packs.alpha.files["knowledge-base/shared.yaml"]).toBeUndefined();
		expect(manifest.packs.alpha.files["knowledge-base/only-alpha.yaml"]).toBeDefined();
	});

	it("composes the real base pack with skeleton sentinels intact", () => {
		const dest = join(root, "hub");
		mkdirSync(dest, { recursive: true });
		composePacks(discoverPacks(repoPacksDir), dest);

		for (const skeleton of [
			"system/entity.md",
			"system/policy.yaml",
			"knowledge-base/contacts.yaml",
			"knowledge-base/domains.yaml",
		]) {
			expect(readFileSync(join(dest, skeleton), "utf8")).toContain(SKELETON_SENTINEL);
		}
		expect(existsSync(join(dest, "knowledge-base", "capabilities", "cdo.yaml"))).toBe(true);
		expect(existsSync(join(dest, HUB_MANIFEST_FILE))).toBe(true);
		const manifest = parseYaml(readFileSync(join(dest, HUB_MANIFEST_FILE), "utf8"));
		expect(manifest.packs.base.files["knowledge-base/capabilities/cdo.yaml"]).toBeDefined();
	});
});

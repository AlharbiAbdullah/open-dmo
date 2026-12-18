import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const siteRoot = join(repoRoot, "site");

function collectSiteSourceFiles(dir: string): string[] {
	const results: string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".astro") continue;
		const full = join(dir, entry.name);
		if (entry.isDirectory()) {
			results.push(...collectSiteSourceFiles(full));
		} else if (/\.(mjs|cjs|js|ts|md|mdx|json|html|css)$/.test(entry.name)) {
			results.push(full);
		}
	}
	return results;
}

describe("site license metadata", () => {
	it("site/astro.config.mjs describes open-dmo as AGPL-3.0-only, not MIT", () => {
		const config = readFileSync(join(siteRoot, "astro.config.mjs"), "utf8");
		const match = /description:\s*['"]([^'"]+)['"]/.exec(config);
		expect(match).not.toBeNull();
		const description = match?.[1] ?? "";
		expect(description).toContain("AGPL-3.0-only");
		expect(description).not.toMatch(/\bMIT\b/);
	});

	it("site landing page names AGPL-3.0-only and does not describe open-dmo as MIT", () => {
		const landing = readFileSync(join(siteRoot, "src", "content", "docs", "index.mdx"), "utf8");
		expect(landing).toContain("AGPL-3.0-only");
		expect(landing).not.toMatch(/\bMIT\b/);
	});

	it("retains upstream pi MIT attribution only in how-it-works.md with zero obsolete open-dmo MIT descriptions", () => {
		const mitHits: Array<{ file: string; line: number; text: string }> = [];
		for (const file of collectSiteSourceFiles(siteRoot)) {
			const rel = relative(siteRoot, file).replace(/\\/g, "/");
			if (rel === "package-lock.json") continue;
			const lines = readFileSync(file, "utf8").split("\n");
			lines.forEach((text, index) => {
				if (/\bMIT\b/.test(text)) {
					mitHits.push({ file: rel, line: index + 1, text: text.trim() });
				}
			});
		}

		expect(mitHits).toEqual([
			{
				file: "src/content/docs/guides/how-it-works.md",
				line: 72,
				text: expect.stringContaining("fork of [pi](https://github.com/badlogic/pi-mono) (MIT)"),
			},
		]);
	});
});

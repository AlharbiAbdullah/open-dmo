import { describe, expect, test } from "vitest";
import { IS_WHITE_LABEL } from "../src/config.ts";
import { type ChangelogEntry, normalizeChangelogLinks } from "../src/utils/changelog.ts";

const entry: ChangelogEntry = {
	major: 0,
	minor: 79,
	patch: 0,
	content: "",
};

// Upstream pi rewrites relative changelog links into tag-pinned
// github.com/earendil-works/pi source links. A white-label build (opendmo)
// must never emit upstream's GitHub identity, so normalization is a no-op.
describe("normalizeChangelogLinks (white-label)", () => {
	test("this build is a white-label distribution", () => {
		expect(IS_WHITE_LABEL).toBe(true);
	});

	test("leaves package-relative changelog links untouched", () => {
		const markdown = [
			"[Project Trust](README.md#project-trust)",
			"[Extensions](docs/extensions.md#project_trust)",
			"[Examples](examples/extensions/)",
			"[Root README](../../README.md#supply-chain-hardening)",
		].join("\n");

		expect(normalizeChangelogLinks(markdown, entry)).toBe(markdown);
	});

	test("leaves absolute and local links untouched", () => {
		const markdown = [
			"[#5167](https://github.com/earendil-works/pi-mono/pull/5167)",
			"[External](https://example.com/docs)",
			"[Local anchor](#settings)",
		].join("\n");

		expect(normalizeChangelogLinks(markdown, "0.79.0")).toBe(markdown);
	});
});

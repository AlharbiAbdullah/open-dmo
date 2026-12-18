import { afterEach, describe, expect, it } from "vitest";
import { areExperimentalFeaturesEnabled } from "../src/core/experimental.ts";

describe("areExperimentalFeaturesEnabled", () => {
	const originalPiExperimental = process.env.OPENDMO_EXPERIMENTAL;

	afterEach(() => {
		if (originalPiExperimental === undefined) {
			delete process.env.OPENDMO_EXPERIMENTAL;
		} else {
			process.env.OPENDMO_EXPERIMENTAL = originalPiExperimental;
		}
	});

	it("returns false when OPENDMO_EXPERIMENTAL is unset", () => {
		delete process.env.OPENDMO_EXPERIMENTAL;

		expect(areExperimentalFeaturesEnabled()).toBe(false);
	});

	it("returns false when OPENDMO_EXPERIMENTAL is empty", () => {
		process.env.OPENDMO_EXPERIMENTAL = "";

		expect(areExperimentalFeaturesEnabled()).toBe(false);
	});

	it("returns true when OPENDMO_EXPERIMENTAL is set to 1", () => {
		process.env.OPENDMO_EXPERIMENTAL = "1";

		expect(areExperimentalFeaturesEnabled()).toBe(true);
	});

	it("returns false when OPENDMO_EXPERIMENTAL is set to 0", () => {
		process.env.OPENDMO_EXPERIMENTAL = "0";

		expect(areExperimentalFeaturesEnabled()).toBe(false);
	});

	it("returns false when OPENDMO_EXPERIMENTAL is set to a non-1 value", () => {
		process.env.OPENDMO_EXPERIMENTAL = "true";

		expect(areExperimentalFeaturesEnabled()).toBe(false);
	});
});

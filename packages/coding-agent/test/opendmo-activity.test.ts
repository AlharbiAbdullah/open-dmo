import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { appendActivity, readActivity } from "../src/opendmo/activity.ts";

const layer = mkdtempSync(join(tmpdir(), "opendmo-activity-"));

afterAll(() => {
	rmSync(layer, { recursive: true, force: true });
});

describe("appendActivity — the single writer", () => {
	it("writes per-user-per-day JSONL named from the entry's own ts + actor, returns a ref", () => {
		const ref = appendActivity(layer, {
			ts: "2026-07-03T14:32:00Z",
			actor: "governance-agent",
			action: "draft_written",
			subject: "data-governance-policy",
			tags: ["governance", "policy"],
		});
		expect(ref).toBe("2026-07-03-governance-agent.jsonl#L1");
		const file = join(layer, "system", "activity", "2026-07-03-governance-agent.jsonl");
		expect(readFileSync(file, "utf8").trim().split("\n")).toHaveLength(1);
	});

	it("appends, never overwrites; refs advance by line", () => {
		const ref = appendActivity(layer, {
			ts: "2026-07-03T15:00:00Z",
			actor: "governance-agent",
			action: "tool_executed:filesystem.write",
		});
		expect(ref).toBe("2026-07-03-governance-agent.jsonl#L2");
		const file = join(layer, "system", "activity", "2026-07-03-governance-agent.jsonl");
		expect(readFileSync(file, "utf8").trim().split("\n")).toHaveLength(2);
	});

	it("rejects entries missing required fields", () => {
		expect(() => appendActivity(layer, { ts: "2026-07-03T15:00:00Z", actor: "x" } as never)).toThrow(/invalid/i);
		expect(() => appendActivity(layer, { ts: "not-a-date", actor: "x", action: "y" })).toThrow(/ISO date/i);
	});

	it("different actors and days land in different files", () => {
		const a = appendActivity(layer, { ts: "2026-07-03T16:00:00Z", actor: "salem-manager", action: "dispatched" });
		const b = appendActivity(layer, { ts: "2026-07-04T09:00:00Z", actor: "salem-manager", action: "response_to" });
		expect(a.split("#")[0]).not.toBe(b.split("#")[0]);
	});
});

describe("readActivity — union + filters", () => {
	it("unions all files sorted by ts", () => {
		const all = readActivity(layer);
		expect(all.length).toBe(4);
		expect(all[0].ts <= all[all.length - 1].ts).toBe(true);
	});

	it("filters by actor, action, tag, since, and caps by limit", () => {
		expect(readActivity(layer, { actor: "salem-manager" })).toHaveLength(2);
		expect(readActivity(layer, { action: "draft_written" })).toHaveLength(1);
		expect(readActivity(layer, { tag: "policy" })).toHaveLength(1);
		expect(readActivity(layer, { since: "2026-07-04T00:00:00Z" })).toHaveLength(1);
		expect(readActivity(layer, { limit: 2 })).toHaveLength(2);
	});
});

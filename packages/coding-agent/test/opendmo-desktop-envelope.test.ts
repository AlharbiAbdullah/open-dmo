import { describe, expect, it } from "vitest";
import { confirmMessageFor, evidenceFor } from "../src/opendmo/extension.ts";

// The desktop confirm envelope (OPENDMO_DESKTOP=1): shape locked, evidence
// caps flagged, and the TUI regression — no desktop flag, plain prose.

describe("confirmMessageFor", () => {
	const decision = { reason: "Guarded tier: every write asks.", remember: "write:filesystem" };

	it("returns plain prose for TUI children (no desktop flag)", () => {
		const message = confirmMessageFor("filesystem.write", decision, false, "guarded", false);
		expect(message).toBe("Guarded tier: every write asks.");
	});

	it("builds the v1 envelope for desktop children", () => {
		const message = confirmMessageFor("filesystem.write", decision, true, "guarded", true, {
			payload: { path: "system/output/x/v1.md" },
		});
		expect(JSON.parse(message)).toEqual({
			v: 1,
			tool: "filesystem.write",
			actionType: "write:filesystem",
			destructive: true,
			params: { tier: "guarded" },
			prose: "Guarded tier: every write asks.",
			payload: { path: "system/output/x/v1.md" },
		});
	});

	it("keeps the pre-evidence envelope byte-stable when evidence is absent", () => {
		const message = confirmMessageFor("board.show", { reason: "r" }, false, "ask", true);
		expect(Object.keys(JSON.parse(message))).toEqual(["v", "tool", "actionType", "destructive", "params", "prose"]);
	});
});

describe("evidenceFor", () => {
	it("guards an absent input", () => {
		expect(evidenceFor("board.show", undefined)).toEqual({});
	});

	it("passes small payloads through untouched", () => {
		const evidence = evidenceFor("tasks.update", { id: "t-1", state: "review" });
		expect(evidence.payload).toEqual({ id: "t-1", state: "review" });
		expect(evidence.payloadTruncated).toBeUndefined();
	});

	it("caps long payload fields WITH a truncation marker", () => {
		const long = "x".repeat(30_000);
		const evidence = evidenceFor("filesystem.write", { path: "a.md", content: long });
		expect((evidence.payload?.content as string).length).toBe(20_000);
		expect(evidence.payloadTruncated).toEqual(["content"]);
		// A capped field must never be presented as the whole text silently.
		expect(evidence.payload?.path).toBe("a.md");
	});

	it("caps string leaves at ANY depth, with dotted paths", () => {
		const long = "y".repeat(25_000);
		const evidence = evidenceFor("tasks.update", {
			id: "t-1",
			fields: { notes: long, tags: ["ok", long] },
		});
		const fields = evidence.payload?.fields as { notes: string; tags: string[] };
		expect(fields.notes.length).toBe(20_000);
		expect(fields.tags[1].length).toBe(20_000);
		expect(fields.tags[0]).toBe("ok");
		expect(evidence.payloadTruncated).toEqual(["fields.notes", "fields.tags[1]"]);
	});
});

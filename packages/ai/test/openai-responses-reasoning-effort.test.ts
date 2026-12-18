import { afterEach, describe, expect, it, vi } from "vitest";
import { streamSimple } from "../src/api/openai-responses.ts";
import type { Model } from "../src/types.ts";

// The shape the generator emits for OpenCode's Grok Build on the Responses API.
const fixedEffortModel: Model<"openai-responses"> = {
	id: "fixed-effort",
	name: "Fixed effort",
	api: "openai-responses",
	provider: "opencode",
	baseUrl: "https://opencode.ai/zen/v1",
	compat: { supportsReasoningEffort: false },
	reasoning: true,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 1000,
	maxTokens: 1000,
};

async function capturePayload(
	model: Model<"openai-responses">,
	reasoning?: "high",
): Promise<{ reasoning?: Record<string, unknown>; include?: string[] }> {
	vi.spyOn(globalThis, "fetch").mockResolvedValue(
		new Response("data: [DONE]\n\n", { status: 200, headers: { "content-type": "text/event-stream" } }),
	);
	let payload: unknown;
	await streamSimple(
		model,
		{ messages: [{ role: "user", content: "hi", timestamp: Date.now() }] },
		{
			apiKey: "test",
			reasoning,
			onPayload: (params) => {
				payload = params;
			},
		},
	).result();
	return payload as { reasoning?: Record<string, unknown>; include?: string[] };
}

describe("openai-responses supportsReasoningEffort", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("sends no effort when the model does not accept one", async () => {
		const requested = await capturePayload(fixedEffortModel, "high");
		expect(requested.reasoning).toEqual({ summary: "auto" });
		expect(requested.include).toEqual(["reasoning.encrypted_content"]);

		expect((await capturePayload(fixedEffortModel)).reasoning).toBeUndefined();
	});

	it("sends the effort by default", async () => {
		const payload = await capturePayload({ ...fixedEffortModel, compat: undefined }, "high");
		expect(payload.reasoning).toEqual({ effort: "high", summary: "auto" });
	});
});

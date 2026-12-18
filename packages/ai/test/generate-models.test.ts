import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// `npm run build` regenerates the catalogs from live provider lists before it
// compiles. These tests run the real generator on made-up lists and compile the
// result, so a list that changes shape cannot break the build unnoticed.

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = join(packageRoot, "..", "..");

interface ListedModel {
	id: string;
	name: string;
	tool_call: boolean;
	reasoning: boolean;
	modalities: { input: string[]; output: string[] };
	provider?: { npm: string };
}

type ModelsDevData = Record<string, { models: Record<string, ListedModel> }>;

function listed(...models: Array<[id: string, npm?: string]>): { models: Record<string, ListedModel> } {
	return {
		models: Object.fromEntries(
			models.map(([id, npm]) => [
				id,
				{
					id,
					name: id,
					tool_call: true,
					reasoning: true,
					modalities: { input: ["text"], output: ["text"] },
					...(npm ? { provider: { npm } } : {}),
				},
			]),
		),
	};
}

/** One model per provider, for only one of its APIs. */
function modelsDevData(): ModelsDevData {
	const singleModelProviders = [
		"amazon-bedrock",
		"anthropic",
		"cerebras",
		"cloudflare-workers-ai",
		"fireworks-ai",
		"google",
		"groq",
		"huggingface",
		"kimi-code-plan-cn",
		"mistral",
		"moonshotai",
		"moonshotai-cn",
		"nvidia",
		"openai",
		"togetherai",
		"xai",
		"xiaomi",
		"xiaomi-token-plan-ams",
		"xiaomi-token-plan-cn",
		"xiaomi-token-plan-sgp",
		"zai-coding-plan",
	];
	return {
		...Object.fromEntries(singleModelProviders.map((provider) => [provider, listed(["new-model"])])),
		// The generator keeps only Gemini on Vertex and the MiniMax ids it knows.
		"google-vertex": listed(["gemini-new"]),
		minimax: listed(["MiniMax-M3"]),
		"minimax-cn": listed(["MiniMax-M3"]),
		"cloudflare-ai-gateway": listed(["anthropic/new-model"]),
		"github-copilot": listed(["new-model"]),
		opencode: listed(["new-model"]),
		"opencode-go": listed(["new-model"]),
	};
}

describe("generate-models", () => {
	let root: string;
	let aiDir: string;

	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "generate-models-"));
		aiDir = join(root, "packages", "ai");
		mkdirSync(aiDir, { recursive: true });
		for (const entry of ["src", "scripts", "package.json", "tsconfig.build.json"]) {
			cpSync(join(packageRoot, entry), join(aiDir, entry), { recursive: true });
		}
		cpSync(join(repoRoot, "tsconfig.base.json"), join(root, "tsconfig.base.json"));
		symlinkSync(join(repoRoot, "node_modules"), join(root, "node_modules"), "junction");
		if (existsSync(join(packageRoot, "node_modules"))) {
			symlinkSync(join(packageRoot, "node_modules"), join(aiDir, "node_modules"), "junction");
		}
	});

	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
	});

	function generate(modelsDev: ModelsDevData, unreachable?: string, script = "generate-models.ts") {
		const responses = {
			"https://models.dev/api.json": modelsDev,
			"https://integrate.api.nvidia.com/v1/models": { data: [{ id: "new-model" }] },
			"https://openrouter.ai/api/v1/models": {
				data: [{ id: "new/model", name: "New", supported_parameters: ["tools"] }],
			},
			"https://ai-gateway.vercel.sh/v1/models": {
				data: [{ id: "new/model", name: 'A "quoted" name', tags: ["tool-use"] }],
			},
		};
		const stub = join(root, "stub-fetch.mjs");
		writeFileSync(
			stub,
			`const responses = ${JSON.stringify(responses)};
globalThis.fetch = async (url) => {
	if (url === ${JSON.stringify(unreachable ?? null)} || !(url in responses)) throw new Error("unexpected request: " + url);
	return Response.json(responses[url]);
};
`,
		);
		return spawnSync(process.execPath, ["--import", stub, join(aiDir, "scripts", script)], {
			encoding: "utf8",
		});
	}

	function compile() {
		const tsgo = join(repoRoot, "node_modules", "@typescript", "native-preview", "bin", "tsgo.js");
		const result = spawnSync(process.execPath, [tsgo, "-p", join(aiDir, "tsconfig.build.json"), "--noEmit"], {
			encoding: "utf8",
		});
		return { status: result.status, output: result.stdout + result.stderr };
	}

	function catalog(provider: string): string {
		return readFileSync(join(aiDir, "src", "providers", `${provider}.models.ts`), "utf8");
	}

	it("compiles when a provider lists models for only some of its APIs", () => {
		const result = generate(modelsDevData());

		expect(result.status, result.stderr).toBe(0);
		expect(catalog("cloudflare-ai-gateway")).not.toContain("openai-completions");
		expect(catalog("fireworks")).not.toContain("openai-completions");
		expect(compile()).toEqual({ status: 0, output: "" });
	});

	it("compiles when OpenCode lists models for every API it can map", () => {
		const everyApi = () =>
			listed(
				["new-model"],
				["new-claude", "@ai-sdk/anthropic"],
				["new-gemini", "@ai-sdk/google"],
				["grok-build-0.1", "@ai-sdk/openai"],
				["kimi-k2.6", "@ai-sdk/anthropic"],
			);
		const result = generate({ ...modelsDevData(), opencode: everyApi(), "opencode-go": everyApi() });

		expect(result.status, result.stderr).toBe(0);
		for (const provider of ["opencode", "opencode-go"]) {
			expect(catalog(provider)).toContain('satisfies Model<"openai-responses">');
			expect(catalog(provider)).toContain('satisfies Model<"google-generative-ai">');
		}
		expect(compile()).toEqual({ status: 0, output: "" });
	});

	it("stops and keeps the catalogs when a provider has no models left", () => {
		const { groq: _groq, ...withoutGroq } = modelsDevData();
		const before = catalog("groq");

		const result = generate(withoutGroq);

		expect(result.status).toBe(1);
		expect(result.stderr).toContain("groq");
		expect(catalog("groq")).toBe(before);
	});

	it("stops and keeps the catalogs when a list cannot be fetched", () => {
		const before = catalog("openrouter");

		const result = generate(modelsDevData(), "https://openrouter.ai/api/v1/models");

		expect(result.status).toBe(1);
		expect(catalog("openrouter")).toBe(before);
	});

	it("stops and keeps the image catalog when its list cannot be fetched", () => {
		const path = join(aiDir, "src", "image-models.generated.ts");
		const before = readFileSync(path, "utf8");

		const result = generate(modelsDevData(), undefined, "generate-image-models.ts");

		expect(result.status).toBe(1);
		expect(readFileSync(path, "utf8")).toBe(before);
	});
});

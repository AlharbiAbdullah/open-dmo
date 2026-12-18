import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { handleOpendmoCommand, resolveJoinSource } from "../src/opendmo/cli.ts";

const root = mkdtempSync(join(tmpdir(), "opendmo-cli-surface-"));

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

describe("employee create join-source resolution", () => {
	it("an explicit --join path wins over a discovered file", () => {
		const cwd = join(root, "with-both");
		mkdirSync(cwd, { recursive: true });
		writeFileSync(join(cwd, "office-join.yaml"), "hub_url: local\n");
		writeFileSync(join(root, "elsewhere-join.yaml"), "hub_url: x\n");
		expect(resolveJoinSource(cwd, join(root, "elsewhere-join.yaml"))).toEqual({
			kind: "join",
			path: join(root, "elsewhere-join.yaml"),
		});
	});

	it("finds office-join.yaml in the working dir", () => {
		const cwd = join(root, "dmo-office-laptop");
		mkdirSync(cwd, { recursive: true });
		// A real-shaped join file, as the DMO manager would send it.
		const joinFile = [
			"hub_url: salem@dmo-hub.internal:opendmo-hub/office",
			"entity: DMO Office",
			"llm:",
			"  endpoint: http://llm.internal:11434/v1",
			"  model: glm-5.2:cloud",
			"",
		].join("\n");
		writeFileSync(join(cwd, "office-join.yaml"), joinFile);
		expect(resolveJoinSource(cwd)).toEqual({ kind: "join", path: join(cwd, "office-join.yaml") });
	});

	it("routes to the manual flow when nothing is found", () => {
		const cwd = join(root, "bare-machine");
		mkdirSync(cwd, { recursive: true });
		expect(resolveJoinSource(cwd)).toEqual({ kind: "manual" });
	});
});

describe("dispatch guardrails (adversarial-review regressions)", () => {
	async function runCli(args: string[]): Promise<{ handled: boolean; output: string }> {
		const lines: string[] = [];
		const logSpy = vi.spyOn(console, "log").mockImplementation((m?: unknown) => void lines.push(String(m)));
		const errSpy = vi.spyOn(console, "error").mockImplementation((m?: unknown) => void lines.push(String(m)));
		try {
			const handled = await handleOpendmoCommand(args);
			return { handled, output: lines.join("\n") };
		} finally {
			logSpy.mockRestore();
			errSpy.mockRestore();
			process.exitCode = 0;
		}
	}

	it("a bad task verb prints the namespace usage even with no office joined", async () => {
		const { handled, output } = await runCli(["task", "nonsense"]);
		expect(handled).toBe(true);
		expect(output).toContain("Usage: opendmo task <add|list|move|handoff>");
		expect(output).not.toContain("me.md");
	});

	it("inherited object names are not namespaces — they fall through to the engine", async () => {
		expect((await runCli(["constructor"])).handled).toBe(false);
		expect((await runCli(["toString"])).handled).toBe(false);
	});

	it("a bare --join with no path fails loudly instead of falling into another flow", async () => {
		const { handled, output } = await runCli(["employee", "create", "--join", "--employee", "4101"]);
		expect(handled).toBe(true);
		expect(output).toContain("--join requires a path");
	});
});

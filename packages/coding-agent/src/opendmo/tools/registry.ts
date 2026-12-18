/**
 * open-dmo tool registry — the single source of truth for the agent tool
 * surface. The tool-surface test asserts against EXPECTED_TOOLS; when M5
 * lands the six tools, only this file changes.
 *
 * The engine's coding tools (read, bash, edit, write, grep, find, ls) are
 * stripped at the caller seam in main.ts (noTools + excludeTools); their
 * source stays vendored and untouched — see FORK-NOTES.md.
 */

import type { ToolDefinition } from "../../core/extensions/types.ts";
import { getOpendmoDir, loadMe } from "../config.ts";
import { createSandbox } from "../sandbox.ts";
import { createOpendmoToolDefinitions } from "./tools.ts";

/** The exact tool names the opendmo agent surface exposes. */
export const EXPECTED_TOOLS: readonly string[] = [
	"filesystem.read",
	"filesystem.write",
	"filesystem.list",
	"activity.read",
	"activity.append",
	"knowledge-base.lookup",
	"board.show",
	"board.pending",
	"tasks.list",
	"office.show",
	"office.agents",
	"tasks.create",
	"tasks.update",
];

/** Engine built-ins that must never reach the DMO agent surface in v0.1. */
export const STRIPPED_BUILTIN_TOOLS: readonly string[] = ["read", "bash", "edit", "write", "grep", "find", "ls"];

/** Create the opendmo tools. Keys must equal EXPECTED_TOOLS (test-enforced). */
export function createOpendmoTools(): Record<string, ToolDefinition> {
	// Every dep resolves LAZILY at execute time: this factory also runs on
	// machines with no layer (the tool-surface test), where an eager loadMe
	// would throw on the missing me.md.
	const definitions = createOpendmoToolDefinitions({
		layerDir: () => getOpendmoDir(),
		sandbox: () => createSandbox(getOpendmoDir()),
		employeeId: () => loadMe(getOpendmoDir()).me.employee_id,
		activeAgentId: () => loadMe(getOpendmoDir()).me.active_agent_id,
	});
	return Object.fromEntries(definitions.map((tool) => [tool.name, tool]));
}

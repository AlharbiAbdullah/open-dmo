/**
 * The session Context — the one shape policy.ts, prompt.ts, and the tools
 * consume. Built once at session start; no ad-hoc parameter threading.
 * buildContext() is the compose point: it loads every hub surface through
 * its loader, runs the cross-module integrity check, and resolves me.md's
 * active_agent_id against the COMPUTED allowed agents — an invalid pairing
 * cannot produce a context.
 */

import { type Admin, loadAdmin } from "./admin.ts";
import { buildCapabilityTree, type Capability, type CapabilityTree, loadCapabilities } from "./capabilities.ts";
import { type LoadedEntity, type LoadedMe, loadConfig, loadEntity, loadMe, type OpendmoConfig } from "./config.ts";
import { loadExpertise } from "./expertise.ts";
import { checkOfficeIntegrity, loadOffice, type Office } from "./office.ts";

export type Mode = "ask" | "act";
export type Tier = "guarded" | "balanced" | "autonomous";

export interface OpendmoContext {
	/** Root of the personal+synced layer (~/.open-dmo). */
	dir: string;
	me: LoadedMe;
	entity: LoadedEntity | undefined;
	config: OpendmoConfig;
	office: Office;
	capabilities: Map<string, Capability>;
	/** Prompt context only — never authority. */
	capabilityTree: CapabilityTree;
	expertise: Map<string, string>;
	admin: Admin;
	/** Interaction mode; sessions always start in /ask. */
	mode: Mode;
	/** Autonomy tier in force (config override wins over capability default). */
	tier: Tier;
	/** Active paired agent id — one of me's computed agents. */
	activeAgentId?: string;
}

export function buildContext(dir: string): OpendmoContext {
	const config = loadConfig(dir);
	const me = loadMe(dir);
	const office = loadOffice(dir);
	const capabilities = loadCapabilities(dir);
	const capabilityTree = buildCapabilityTree(capabilities);
	const expertise = loadExpertise(dir);
	const admin = loadAdmin(dir);

	const integrity = checkOfficeIntegrity(office, capabilities, expertise);
	if (integrity.length > 0) {
		throw new Error(
			`Office integrity check failed (${integrity.length} error${integrity.length === 1 ? "" : "s"}):\n` +
				integrity.map((error) => `  ${error.file}: ${error.message}`).join("\n"),
		);
	}

	if (!office.employees.has(me.me.employee_id)) {
		throw new Error(`me.md: employee_id "${me.me.employee_id}" is not in office/employees.yaml.`);
	}
	const allowed = office.agentsByEmployee(me.me.employee_id);
	const activeAgentId = me.me.active_agent_id;
	if (activeAgentId !== undefined && !allowed.some((row) => row.id === activeAgentId)) {
		throw new Error(
			`me.md: active_agent_id "${activeAgentId}" is not one of your computed agents ` +
				`(${allowed.map((row) => row.id).join(", ") || "none"}).`,
		);
	}

	return {
		dir,
		me,
		entity: loadEntity(dir),
		config,
		office,
		capabilities,
		capabilityTree,
		expertise,
		admin,
		mode: "ask",
		tier: config.ui?.default_tier ?? "guarded",
		activeAgentId,
	};
}

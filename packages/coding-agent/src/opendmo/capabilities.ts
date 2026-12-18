/**
 * Capability registry — `capabilities/*.yaml` blueprints ("robots on the
 * shelf"). A capability is COMPOSITION plus a short `charter`: structured
 * wiring (tools, parent, workflows, expertise) with a one-paragraph role
 * prompt. Prose lives at the expertise level (`expertise/*.md`) and is embedded
 * into the agent prompt below the charter — markdown is for expertise notes.
 * Capabilities are PASSIVE: an agent only exists when an office department
 * pairs one with an employee (departments/<d>/agents.yaml). The tree
 * from `parent` is the default mental model for prompts; it grants no
 * permissions — authority lives in the office files.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import { parse as parseYaml } from "yaml";
import type { OpendmoContext } from "./context.ts";
import type { AgentRow } from "./office.ts";
import type { PromptContext } from "./prompt.ts";

export const CapabilitySchema = Type.Object(
	{
		name: Type.String({ minLength: 1 }),
		display_name: Type.String({ minLength: 1 }),
		display_name_ar: Type.Optional(Type.String()),
		tools: Type.Object(
			{
				read: Type.Array(Type.String()),
				write: Type.Array(Type.String()),
			},
			{ additionalProperties: false },
		),
		destructive_actions: Type.Optional(Type.Array(Type.String())),
		frameworks: Type.Array(Type.String()),
		templates: Type.Array(Type.String()),
		default_tier: Type.Optional(
			Type.Union([Type.Literal("guarded"), Type.Literal("balanced"), Type.Literal("autonomous")]),
		),
		parent: Type.Union([Type.String({ minLength: 1 }), Type.Null()]),
		reports_to_capability: Type.Union([Type.String({ minLength: 1 }), Type.Null()]),
		workflows: Type.Array(Type.String()),
		expertise: Type.Array(Type.String()),
		/** One-paragraph role prompt. Anything longer belongs in an expertise note. */
		charter: Type.String({ minLength: 1 }),
		meta: Type.Optional(Type.Unknown()),
	},
	// v1/frontmatter keys (tier, reports_to, md bodies) are invalid — clean break.
	{ additionalProperties: false },
);
export type CapabilityDefinition = Static<typeof CapabilitySchema>;

export interface Capability extends CapabilityDefinition {
	/** Source file, for error messages. */
	file: string;
}

/** Load and validate every knowledge-base/capabilities/*.yaml under `dir`. Throws on any invalid file. */
export function loadCapabilities(dir: string): Map<string, Capability> {
	const capabilitiesDir = join(dir, "knowledge-base", "capabilities");
	if (!existsSync(capabilitiesDir)) {
		throw new Error(
			`No knowledge-base/capabilities/ directory at ${capabilitiesDir} — is the hub synced? Run \`opendmo office sync\`.`,
		);
	}
	const entries = readdirSync(capabilitiesDir);
	const stale = entries.filter((f) => f.endsWith(".md"));
	if (stale.length > 0) {
		// hub update-packs never deletes files that left the packs, so an old
		// hub keeps its md capabilities alongside the new yaml — fail loudly.
		throw new Error(
			`capabilities are YAML since pack 0.4.0 — delete or convert ${join(capabilitiesDir, stale[0])} (markdown is for expertise notes).`,
		);
	}
	const capabilities = new Map<string, Capability>();
	for (const file of entries.filter((f) => f.endsWith(".yaml"))) {
		const path = join(capabilitiesDir, file);
		const raw = parseYaml(readFileSync(path, "utf8"));
		if (!Value.Check(CapabilitySchema, raw)) {
			const first = [...Value.Errors(CapabilitySchema, raw)][0];
			throw new Error(
				`${path}: invalid capability: ${first ? `${first.instancePath || "(root)"} ${first.message}` : "schema mismatch"}`,
			);
		}
		if (capabilities.has(raw.name)) {
			throw new Error(`${path}: duplicate capability name "${raw.name}".`);
		}
		// Trim BEFORE the emptiness check — `charter: "   "` passes the schema's
		// minLength but would land as an empty role prompt.
		const charter = raw.charter.trim();
		if (charter === "") {
			throw new Error(`${path}: charter is empty (whitespace only) — every capability needs a role prompt.`);
		}
		capabilities.set(raw.name, { ...raw, charter, file });
	}
	if (capabilities.size === 0) {
		throw new Error(`${capabilitiesDir} contains no capability definitions.`);
	}
	return capabilities;
}

export interface CapabilityTree {
	root: string;
	/** Direct children in the parent tree. */
	childrenOf(name: string): string[];
	/** Chain from `name` up to the root, starting with `name` itself. */
	chainUp(name: string): string[];
}

/**
 * Build + validate the capability tree from `parent` (single root, no
 * cycles, no orphans). Prompt context only — never consult it for authority.
 */
export function buildCapabilityTree(capabilities: Map<string, Capability>): CapabilityTree {
	const roots: string[] = [];
	for (const capability of capabilities.values()) {
		if (capability.parent === null) {
			roots.push(capability.name);
		} else if (!capabilities.has(capability.parent)) {
			throw new Error(`Capability "${capability.name}" has unknown parent "${capability.parent}" (orphan).`);
		}
	}
	if (roots.length !== 1) {
		throw new Error(
			`Capability tree must have exactly one root (parent: null); found ${roots.length || "none"}${roots.length > 1 ? ` (${roots.join(", ")})` : ""}.`,
		);
	}

	const chainUp = (name: string): string[] => {
		if (!capabilities.has(name)) throw new Error(`Unknown capability "${name}".`);
		const chain: string[] = [];
		let current: string | null = name;
		while (current !== null) {
			if (chain.includes(current)) {
				throw new Error(`Capability tree cycle detected at "${current}" (${[...chain, current].join(" → ")}).`);
			}
			chain.push(current);
			current = capabilities.get(current)?.parent ?? null;
		}
		return chain;
	};
	for (const name of capabilities.keys()) {
		chainUp(name);
	}

	const children = new Map<string, string[]>();
	for (const capability of capabilities.values()) {
		if (capability.parent !== null) {
			children.set(capability.parent, [...(children.get(capability.parent) ?? []), capability.name]);
		}
	}

	return {
		root: roots[0],
		childrenOf: (name) => children.get(name) ?? [],
		chainUp,
	};
}

/**
 * Compose the PromptContext for a session paired as `agent`: the capability
 * charter + resolved expertise bodies plus the department context (purpose,
 * my standing, the manager, the escalation targets) over the office graph.
 * The standing never-self-start invariant lives unconditionally in
 * prompt.ts's BASE_IDENTITY, so it is not threaded here. Expertise bodies ride
 * below the charter: decisions.md loads expertise into the prompt from day one.
 */
export function buildPromptContext(ctx: OpendmoContext, agent: AgentRow): PromptContext {
	const capability = ctx.capabilities.get(agent.capability_id);
	if (!capability) {
		throw new Error(`Agent "${agent.id}" references unknown capability "${agent.capability_id}".`);
	}
	const noteBodies = capability.expertise
		.map((id) => ctx.expertise.get(id))
		.filter((body): body is string => body !== undefined);
	const agentBody =
		noteBodies.length > 0
			? `${capability.charter}\n\n### Your expertise\n\n${noteBodies.join("\n\n---\n\n")}`
			: capability.charter;
	const meText = [
		`Name: ${ctx.me.me.name}`,
		`Employee id: ${ctx.me.me.employee_id}`,
		`Paired agent: ${agent.id} — ${capability.display_name} (department ${agent.department_id})`,
		ctx.me.me.email ? `Email: ${ctx.me.me.email}` : undefined,
		ctx.me.me.focus ? `Focus areas: ${ctx.me.me.focus}` : undefined,
		ctx.me.me.language ? `Preferred output language: ${ctx.me.me.language}` : undefined,
		ctx.me.body || undefined,
	]
		.filter(Boolean)
		.join("\n");
	return {
		mode: ctx.mode,
		agentBody,
		department: describeDepartment(ctx, agent),
		me: meText,
		entity: ctx.entity?.content,
	};
}

/** The department block: purpose, this employee's standing, the manager, the escalation targets. */
function describeDepartment(ctx: OpendmoContext, agent: AgentRow): string | undefined {
	const department = ctx.office.departments.get(agent.department_id);
	if (!department) return undefined;
	const authority = ctx.office.authorityIn(agent.employee_id, agent.department_id) ?? "no standing";
	const manager = ctx.office.managerOf(agent.department_id);
	const parents = ctx.office.parentsOf(agent.department_id);
	const escalatesTo =
		parents.length === 0
			? "top of the office"
			: parents.map((id) => ctx.office.departments.get(id)?.name ?? id).join(", ");
	return [
		`${department.name}: ${department.purpose}`,
		`Your standing here: ${authority}.`,
		`Manager: ${manager ? manager.name : "none"}.`,
		`Escalates to: ${escalatesTo}.`,
	].join("\n");
}

/**
 * Pure policy decisions — the ONE home for tier precedence and the
 * mode/tier/destructive matrix. No TUI imports, no I/O: office policy
 * arrives loaded (office-policy.ts), write-ness arrives declared by the
 * tool definitions (tools.ts `writes`), and the extension's tool_call gate
 * prompts the human when `confirm` is set. The full matrix is unit-tested
 * directly against these functions.
 */

import type { Mode, Tier } from "./context.ts";
import type { OfficePolicy } from "./office-policy.ts";

/** Autonomy order: "stricter" means less autonomy. */
const TIER_AUTONOMY: Record<Tier, number> = { guarded: 0, balanced: 1, autonomous: 2 };

export interface ResolvedTier {
	tier: Tier;
	/** True when the office ceiling reduced what config/agent asked for. */
	clamped: boolean;
}

/**
 * Tier precedence (decisions.md, resolved once here): personal config wins
 * over the agent default; the office floor raises the DEFAULT only (a
 * stricter personal choice always stands); the office ceiling caps
 * everything. Role-keyed policy entries win over "*".
 */
export function resolveTier(
	agentDefault: Tier | undefined,
	personalTier: Tier | undefined,
	officePolicy: OfficePolicy,
	role: string,
): ResolvedTier {
	const floor = officePolicy.tier_floor?.[role] ?? officePolicy.tier_floor?.["*"];
	const ceiling = officePolicy.tier_ceiling?.[role] ?? officePolicy.tier_ceiling?.["*"];
	let base: Tier;
	if (personalTier !== undefined) {
		base = personalTier;
	} else {
		base = agentDefault ?? "guarded";
		if (floor !== undefined && TIER_AUTONOMY[floor] > TIER_AUTONOMY[base]) {
			base = floor;
		}
	}
	if (ceiling !== undefined && TIER_AUTONOMY[base] > TIER_AUTONOMY[ceiling]) {
		return { tier: ceiling, clamped: true };
	}
	return { tier: base, clamped: false };
}

export interface PolicyInput {
	toolName: string;
	mode: Mode;
	tier: Tier;
	/** Action types already confirmed this session (Balanced memory + Autonomous handshake). */
	seenActionTypes: ReadonlySet<string>;
	/** Declared by the tool definition (tools.ts `writes`) — everything else is read-only. */
	write: boolean;
	/** Tool-level floor ∪ the agent's destructive_actions. */
	destructive: boolean;
	/** Loaded office policy; omit or pass {} for kernel defaults. */
	officePolicy?: OfficePolicy;
}

export type PolicyDecision =
	| { allow: false; reason: string }
	| { allow: true; confirm: false }
	| {
			allow: true;
			confirm: true;
			/** When set, store this key in seenActionTypes after the human approves. */
			remember?: string;
			reason: string;
	  };

export const AUTONOMOUS_HANDSHAKE_KEY = "session:handshake";

export function needsConfirmation(input: PolicyInput): PolicyDecision {
	// Entity-wide disable beats everything, in every mode.
	if (input.officePolicy?.disabled_tools?.includes(input.toolName)) {
		return {
			allow: false,
			reason: `Blocked: ${input.toolName} is disabled entity-wide (policy.yaml on the hub).`,
		};
	}

	// Office destructive additions are additive on the agent's own list.
	const destructive =
		input.destructive || (input.officePolicy?.destructive_actions?.includes(input.toolName) ?? false);

	if (!input.write && !destructive) {
		return { allow: true, confirm: false };
	}

	if (input.mode === "ask") {
		return {
			allow: false,
			reason: `Blocked: ${input.toolName} is a write action and the session is in /ask (read-only). Switch with /act.`,
		};
	}

	// Destructive overrides every tier — always confirm, never remembered.
	if (destructive) {
		return {
			allow: true,
			confirm: true,
			reason: `${input.toolName} is a destructive action — explicit confirmation required regardless of tier.`,
		};
	}

	switch (input.tier) {
		case "guarded":
			return {
				allow: true,
				confirm: true,
				reason: `Guarded tier: every write asks.`,
			};
		case "balanced":
			if (input.seenActionTypes.has(input.toolName)) {
				return { allow: true, confirm: false };
			}
			return {
				allow: true,
				confirm: true,
				remember: input.toolName,
				reason: `Balanced tier: first ${input.toolName} of this session asks; later ones proceed.`,
			};
		case "autonomous":
			if (input.seenActionTypes.has(AUTONOMOUS_HANDSHAKE_KEY)) {
				return { allow: true, confirm: false };
			}
			return {
				allow: true,
				confirm: true,
				remember: AUTONOMOUS_HANDSHAKE_KEY,
				reason: `Autonomous tier: one session handshake before the agent acts freely.`,
			};
	}
}

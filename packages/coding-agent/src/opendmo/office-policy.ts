/**
 * Office policy loader — schema + I/O ONLY. policy.yaml is office-owned hub
 * content ("signed" = git authority: whoever can push it). All precedence
 * and gating decisions live in policy.ts; this module just gets the file
 * into a validated shape, with kernel defaults (an empty policy) when the
 * office has not filled the skeleton.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import { parse as parseYaml } from "yaml";

const TierSchema = Type.Union([Type.Literal("guarded"), Type.Literal("balanced"), Type.Literal("autonomous")]);

export const OfficePolicySchema = Type.Object({
	/** The LOOSEST autonomy allowed, keyed by role name or "*". */
	tier_ceiling: Type.Optional(Type.Record(Type.String(), TierSchema)),
	/** Raises the DEFAULT tier; a stricter personal choice still wins. */
	tier_floor: Type.Optional(Type.Record(Type.String(), TierSchema)),
	/** Tool names blocked entity-wide, in any mode. */
	disabled_tools: Type.Optional(Type.Array(Type.String())),
	/** Always-confirm additions on top of the agents' destructive lists. */
	destructive_actions: Type.Optional(Type.Array(Type.String())),
	/** Open block: office-specific structure, preserved untouched. */
	meta: Type.Optional(Type.Unknown()),
});
export type OfficePolicy = Static<typeof OfficePolicySchema>;

export const POLICY_FILE = "system/policy.yaml";

/** Kernel defaults: no ceiling, no floor, nothing disabled. */
export const KERNEL_DEFAULT_POLICY: OfficePolicy = {};

export function loadOfficePolicy(dir: string): OfficePolicy {
	const path = join(dir, POLICY_FILE);
	if (!existsSync(path)) return KERNEL_DEFAULT_POLICY;
	const raw = parseYaml(readFileSync(path, "utf8"));
	// The shipped skeleton is all comments — parses to null — meaning defaults.
	if (raw === null || raw === undefined) return KERNEL_DEFAULT_POLICY;
	if (!Value.Check(OfficePolicySchema, raw)) {
		const first = [...Value.Errors(OfficePolicySchema, raw)][0];
		throw new Error(
			`${path}: invalid office policy: ${first ? `${first.instancePath || "(root)"} ${first.message}` : "schema mismatch"}`,
		);
	}
	return raw;
}

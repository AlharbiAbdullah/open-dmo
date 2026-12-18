/**
 * Admin — views and vocabulary ONLY (`admin/board-views.yaml`,
 * `admin/statuses.yaml`). Enforcement keys live in policy.yaml; kernel
 * invariants (agents never self-start, tasks owned by employees) are
 * hardcoded and never configurable. A missing file leaves its field
 * undefined (P4 falls back to kernel defaults); a malformed file throws
 * with its path.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import { parse as parseYaml } from "yaml";

export const BoardViewSchema = Type.Object(
	{
		show: Type.Array(Type.String({ minLength: 1 })),
		colors: Type.Record(Type.String(), Type.String()),
	},
	{ additionalProperties: false },
);
export type BoardView = Static<typeof BoardViewSchema>;

const BoardViewsFileSchema = Type.Object(
	{ views: Type.Record(Type.String(), BoardViewSchema) },
	{ additionalProperties: false },
);

export const StatusesSchema = Type.Object(
	{
		task_overlays: Type.Array(Type.String({ minLength: 1 })),
		agent_statuses: Type.Array(Type.String({ minLength: 1 })),
	},
	{ additionalProperties: false },
);
export type Statuses = Static<typeof StatusesSchema>;

export interface Admin {
	views?: Record<string, BoardView>;
	statuses?: Statuses;
}

function parseOptional<T extends ReturnType<typeof Type.Object>>(path: string, schema: T): Static<T> | undefined {
	if (!existsSync(path)) return undefined;
	const raw = parseYaml(readFileSync(path, "utf8"));
	if (!Value.Check(schema, raw)) {
		const first = [...Value.Errors(schema, raw)][0];
		throw new Error(
			`${path}: invalid: ${first ? `${first.instancePath || "(root)"} ${first.message}` : "schema mismatch"}`,
		);
	}
	return raw as Static<T>;
}

/** Load admin/ (both files share one missing/malformed policy — hence one loader). */
export function loadAdmin(dir: string): Admin {
	return {
		views: parseOptional(join(dir, "system", "admin", "board-views.yaml"), BoardViewsFileSchema)?.views,
		statuses: parseOptional(join(dir, "system", "admin", "statuses.yaml"), StatusesSchema),
	};
}

/**
 * The activity log — open-dmo's awareness layer. appendActivity() is the
 * SINGLE writer for all activity JSONL: the activity.append tool, the
 * tool-execution event subscription, and the deliverable workflow all call
 * this one function. Per-user-per-day files avoid write contention and merge
 * trivially through the git hub. (Index maintenance attaches here in M6.)
 */

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

export const ActivityEntrySchema = Type.Object(
	{
		ts: Type.String({ minLength: 1 }),
		actor: Type.String({ minLength: 1 }),
		action: Type.String({ minLength: 1 }),
		subject: Type.Optional(Type.Union([Type.String(), Type.Array(Type.String())])),
		downstream: Type.Optional(Type.Array(Type.String())),
		upstream: Type.Optional(Type.String()),
		tags: Type.Optional(Type.Array(Type.String())),
		tier: Type.Optional(Type.String()),
		human_approver: Type.Optional(Type.String()),
		destructive: Type.Optional(Type.Boolean()),
		priority: Type.Optional(Type.String()),
		version: Type.Optional(Type.Number()),
		routed_via: Type.Optional(Type.String()),
		agent: Type.Optional(Type.String()),
		original_request: Type.Optional(Type.String()),
		target: Type.Optional(Type.String()),
		// Task pipeline (tasks.ts): the task id and its workflow move.
		task: Type.Optional(Type.String()),
		workflow: Type.Optional(Type.String()),
		from: Type.Optional(Type.String()),
		to: Type.Optional(Type.String()),
		// v2 structured identity: the acting employee and the owning department
		// (`agent` above carries the acting agent id).
		employee: Type.Optional(Type.String()),
		department: Type.Optional(Type.String()),
	},
	{ additionalProperties: true },
);
export type ActivityEntry = Static<typeof ActivityEntrySchema>;

export function actorSlug(actor: string): string {
	return actor
		.trim()
		.toLowerCase()
		.replace(/\s+/g, "-")
		.replace(/[^\p{L}\p{N}._-]/gu, "");
}

/** activity/<YYYY-MM-DD>-<actor>.jsonl — date taken from the entry's own ts. */
export function activityFileFor(entry: ActivityEntry): string {
	const day = entry.ts.slice(0, 10);
	if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
		throw new Error(`Activity entry ts must start with an ISO date (got "${entry.ts}").`);
	}
	return `${day}-${actorSlug(entry.actor)}.jsonl`;
}

/** A stable pointer to one logged entry: `<file>#L<line>`. */
export type ActivityRef = string;

/**
 * Validate + append one entry. The only function that writes activity files —
 * which is why the index update rides here and every caller gets it for free.
 * Returns a stable ref other entries and task refs can point at.
 */
export function appendActivity(layerDir: string, entry: ActivityEntry): ActivityRef {
	if (!Value.Check(ActivityEntrySchema, entry)) {
		const first = [...Value.Errors(ActivityEntrySchema, entry)][0];
		throw new Error(`Invalid activity entry: ${first ? first.message : "required: ts, actor, action"}`);
	}
	const dir = join(layerDir, "system", "activity");
	mkdirSync(dir, { recursive: true });
	const fileName = activityFileFor(entry);
	const file = join(dir, fileName);
	const line = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).length + 1 : 1;
	appendFileSync(file, `${JSON.stringify(entry)}\n`);
	const ref: ActivityRef = `${fileName}#L${line}`;
	updateIndex(layerDir, entry, ref);
	return ref;
}

// ---------------------------------------------------------------------------
// index.yaml — LOCAL derived cache (hub-gitignored), rebuilt after every sync
// ---------------------------------------------------------------------------

export interface ActivityIndex {
	by_actor: Record<string, ActivityRef[]>;
	by_tag: Record<string, ActivityRef[]>;
	by_downstream: Record<string, ActivityRef[]>;
	by_action: Record<string, ActivityRef[]>;
}

const emptyIndex = (): ActivityIndex => ({ by_actor: {}, by_tag: {}, by_downstream: {}, by_action: {} });

function indexPath(layerDir: string): string {
	return join(layerDir, "system", "activity", "index.yaml");
}

export function loadIndex(layerDir: string): ActivityIndex {
	const path = indexPath(layerDir);
	if (!existsSync(path)) return emptyIndex();
	try {
		return { ...emptyIndex(), ...(parseYaml(readFileSync(path, "utf8")) ?? {}) };
	} catch {
		return emptyIndex();
	}
}

function addToIndex(index: ActivityIndex, entry: ActivityEntry, ref: ActivityRef): void {
	const push = (bucket: Record<string, ActivityRef[]>, key: string) => {
		if (!bucket[key]) {
			bucket[key] = [];
		}
		bucket[key].push(ref);
	};
	push(index.by_actor, entry.actor);
	push(index.by_action, entry.action);
	for (const tag of entry.tags ?? []) push(index.by_tag, tag);
	for (const target of entry.downstream ?? []) push(index.by_downstream, target.split(":")[0]);
}

function updateIndex(layerDir: string, entry: ActivityEntry, ref: ActivityRef): void {
	const index = loadIndex(layerDir);
	addToIndex(index, entry, ref);
	writeFileSync(indexPath(layerDir), stringifyYaml(index));
}

/** Every valid entry with its stable ref, in file/line order (single read). */
export function entriesWithRefs(layerDir: string): Array<{ entry: ActivityEntry; ref: ActivityRef }> {
	const dir = join(layerDir, "system", "activity");
	if (!existsSync(dir)) return [];
	const result: Array<{ entry: ActivityEntry; ref: ActivityRef }> = [];
	for (const file of readdirSync(dir)
		.filter((f) => f.endsWith(".jsonl"))
		.sort()) {
		let lineNo = 0;
		for (const line of readFileSync(join(dir, file), "utf8").split("\n")) {
			if (!line.trim()) continue;
			lineNo += 1;
			try {
				const parsed = JSON.parse(line);
				if (Value.Check(ActivityEntrySchema, parsed)) {
					result.push({ entry: parsed, ref: `${file}#L${lineNo}` });
				}
			} catch {
				// skip corrupt lines
			}
		}
	}
	return result;
}

/** Full rebuild from the JSONL files — wired as the post-pull hook in sync. */
export function rebuildIndex(layerDir: string): ActivityIndex {
	const index = emptyIndex();
	for (const { entry, ref } of entriesWithRefs(layerDir)) {
		addToIndex(index, entry, ref);
	}
	mkdirSync(join(layerDir, "system", "activity"), { recursive: true });
	writeFileSync(indexPath(layerDir), stringifyYaml(index));
	return index;
}

export interface ActivityFilter {
	actor?: string;
	action?: string;
	tag?: string;
	/** Entries referencing one task id (the task-detail history slice). */
	task?: string;
	/** ISO date-time lower bound (inclusive, string compare on ts). */
	since?: string;
	limit?: number;
}

/** Union all per-user-per-day files, newest last. (Role-visibility slice: M6.) */
export function readActivity(layerDir: string, filter?: ActivityFilter): ActivityEntry[] {
	const dir = join(layerDir, "system", "activity");
	if (!existsSync(dir)) return [];
	const entries: ActivityEntry[] = [];
	for (const file of readdirSync(dir)
		.filter((f) => f.endsWith(".jsonl"))
		.sort()) {
		for (const line of readFileSync(join(dir, file), "utf8").split("\n")) {
			if (!line.trim()) continue;
			try {
				const parsed = JSON.parse(line);
				if (Value.Check(ActivityEntrySchema, parsed)) {
					entries.push(parsed);
				}
			} catch {
				// A corrupt line never takes down awareness; skip it.
			}
		}
	}
	let result = entries;
	if (filter?.actor) result = result.filter((e) => e.actor === filter.actor);
	if (filter?.action) result = result.filter((e) => e.action === filter.action);
	if (filter?.tag) result = result.filter((e) => e.tags?.includes(filter.tag as string));
	if (filter?.since) result = result.filter((e) => e.ts >= (filter.since as string));
	result.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
	if (filter?.limit && result.length > filter.limit) {
		result = result.slice(result.length - filter.limit);
	}
	return result;
}

// ---------------------------------------------------------------------------
// Visibility slice — what THIS user's agent may see (role/hierarchy visibility rules)
// ---------------------------------------------------------------------------

export interface SliceOptions {
	/** The user's me.md roles. */
	roles: string[];
	/** Roles strictly below the user's roles (hierarchy.descendants union). */
	visibleRoles: Set<string>;
	windowDays?: number;
	limit?: number;
	/** Injectable clock for tests. */
	now?: Date;
}

/** Which role an entry belongs to, best-effort: explicit agent field first. */
export function entryRole(entry: ActivityEntry): string | undefined {
	if (entry.agent) return entry.agent;
	// Convention: harness actors are "<role>-agent"; humans log with role in tags.
	const match = /^(.+)-agent$/.exec(entry.actor);
	return match ? match[1] : undefined;
}

/**
 * Entries visible to this user: own + descendant roles + same-role peers
 * (entryRole ∈ roles covers peers — role-scoped), plus anything tagged or
 * routed downstream to one of their roles. Capped to a recent window.
 */
export function activitySlice(layerDir: string, options: SliceOptions): ActivityEntry[] {
	const windowDays = options.windowDays ?? 30;
	const now = options.now ?? new Date();
	const since = new Date(now.getTime() - windowDays * 24 * 60 * 60 * 1000).toISOString();
	const mine = new Set(options.roles);

	const visible = readActivity(layerDir, { since }).filter((entry) => {
		const role = entryRole(entry);
		if (role && (mine.has(role) || options.visibleRoles.has(role))) return true;
		if (entry.downstream?.some((d) => mine.has(d.split(":")[0]))) return true;
		if (entry.tags?.some((t) => mine.has(t))) return true;
		if (entry.target && mine.has(entry.target)) return true;
		if (entry.routed_via && mine.has(entry.routed_via)) return true;
		return false;
	});
	const limit = options.limit ?? 100;
	return visible.length > limit ? visible.slice(visible.length - limit) : visible;
}

/** Render a slice for the system prompt (prompt.ts activitySlice section). */
export function renderSlice(entries: ActivityEntry[]): string {
	if (entries.length === 0) return "";
	return entries
		.map((e) => {
			const bits = [e.ts, e.actor, e.action];
			if (e.subject) bits.push(Array.isArray(e.subject) ? e.subject.join(",") : e.subject);
			if (e.downstream?.length) bits.push(`→ ${e.downstream.join(",")}`);
			return `- ${bits.join(" · ")}`;
		})
		.join("\n");
}

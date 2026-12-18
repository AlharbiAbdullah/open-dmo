/**
 * The pack layer. A pack is a directory mirroring the hub layout plus a
 * pack.yaml manifest; the bundled packs/ ships next to the binary (repo root
 * in a checkout). composePacks() is the ONE writer of hub content at compose
 * time and records what it placed (per-file sha) in hub-manifest.yaml — the
 * baseline `opendmo hub update-packs` uses to tell pack changes from office
 * edits. The manifest is kernel-owned: compose and update are its only
 * writers.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

/** Sentinel marking skeleton content the office must fill (doctor scans for it). */
export const SKELETON_SENTINEL = "FILL-ME";

export const PACK_MANIFEST_FILE = "pack.yaml";
/** Package-safe filename for the hub's root .gitignore (npm pack drops nested .gitignore files). */
export const PACK_GITIGNORE_FILE = "gitignore.template";
export const HUB_MANIFEST_FILE = "system/hub-manifest.yaml";

export const PackManifestSchema = Type.Object({
	name: Type.String({ minLength: 1 }),
	version: Type.String({ minLength: 1 }),
	description: Type.Optional(Type.String()),
	depends: Type.Optional(Type.Array(Type.String())),
});
export type PackManifest = Static<typeof PackManifestSchema>;

export interface Pack {
	manifest: PackManifest;
	/** Absolute directory holding the pack's hub-layout content. */
	dir: string;
}

/** sha256 prefix, same shape deliverables.ts uses for content_sha. */
export function contentSha16(content: Buffer | string): string {
	return createHash("sha256").update(content).digest("hex").slice(0, 16);
}

/**
 * Every subdir of `packsRoot` holding a pack.yaml, in compose order:
 * dependencies first (topological over `depends`), alphabetical among
 * peers. Later packs win file-by-file at compose, so an overlay declaring
 * `depends: [base]` always lands after base regardless of its name.
 */
export function discoverPacks(packsRoot: string): Pack[] {
	if (!existsSync(packsRoot)) {
		throw new Error(`No packs directory at ${packsRoot}.`);
	}
	const packs: Pack[] = [];
	const byName = new Map<string, Pack>();
	for (const entry of readdirSync(packsRoot, { withFileTypes: true })) {
		if (!entry.isDirectory()) continue;
		const dir = join(packsRoot, entry.name);
		const manifestPath = join(dir, PACK_MANIFEST_FILE);
		if (!existsSync(manifestPath)) continue;
		const raw = parseYaml(readFileSync(manifestPath, "utf8"));
		if (!Value.Check(PackManifestSchema, raw)) {
			const first = [...Value.Errors(PackManifestSchema, raw)][0];
			throw new Error(
				`${manifestPath}: invalid pack manifest: ${first ? `${first.instancePath || "(root)"} ${first.message}` : "schema mismatch"}`,
			);
		}
		if (byName.has(raw.name)) {
			throw new Error(`Duplicate pack name "${raw.name}" (second copy at ${dir}).`);
		}
		byName.set(raw.name, { manifest: raw, dir });
		packs.push(byName.get(raw.name) as Pack);
	}
	if (packs.length === 0) {
		throw new Error(`${packsRoot} contains no packs (no subdirectory with a ${PACK_MANIFEST_FILE}).`);
	}
	for (const pack of packs) {
		for (const dep of pack.manifest.depends ?? []) {
			if (!byName.has(dep)) {
				throw new Error(
					`${join(pack.dir, PACK_MANIFEST_FILE)}: depends on unknown pack "${dep}" (bundled: ${[...byName.keys()].sort().join(", ")}).`,
				);
			}
		}
	}
	// Kahn's algorithm, alphabetical tiebreak for determinism.
	const ordered: Pack[] = [];
	const pending = new Map([...byName.entries()].sort(([a], [b]) => a.localeCompare(b)));
	while (pending.size > 0) {
		const ready = [...pending.values()].filter((pack) =>
			(pack.manifest.depends ?? []).every((dep) => !pending.has(dep)),
		);
		if (ready.length === 0) {
			throw new Error(`Pack dependency cycle among: ${[...pending.keys()].join(", ")}.`);
		}
		for (const pack of ready) {
			ordered.push(pack);
			pending.delete(pack.manifest.name);
		}
	}
	return ordered;
}

interface PackFileEntry {
	/** Path relative to pack.dir on disk. */
	source: string;
	/** Path relative to the composed hub root. */
	target: string;
}

function packEntries(pack: Pack): PackFileEntry[] {
	const entries: PackFileEntry[] = [];
	const byTarget = new Map<string, string>();
	const walk = (rel: string) => {
		for (const entry of readdirSync(join(pack.dir, rel), { withFileTypes: true })) {
			const relPath = rel ? `${rel}/${entry.name}` : entry.name;
			if (entry.isDirectory()) {
				walk(relPath);
			} else if (relPath !== PACK_MANIFEST_FILE) {
				const target = relPath === PACK_GITIGNORE_FILE ? ".gitignore" : relPath;
				const existing = byTarget.get(target);
				if (existing !== undefined) {
					throw new Error(
						`Pack "${pack.manifest.name}" ships both "${existing}" and "${relPath}" for hub path "${target}". Keep only "${PACK_GITIGNORE_FILE}".`,
					);
				}
				byTarget.set(target, relPath);
				entries.push({ source: relPath, target });
			}
		}
	};
	walk("");
	return entries.sort((a, b) => a.target.localeCompare(b.target));
}

/** Hub-relative paths of every file in a pack (dotfiles included, pack.yaml excluded). */
export function packFiles(pack: Pack): string[] {
	return packEntries(pack).map((entry) => entry.target);
}

export const HubManifestSchema = Type.Object({
	packs: Type.Record(
		Type.String(),
		Type.Object({
			version: Type.String({ minLength: 1 }),
			files: Type.Record(Type.String(), Type.String()),
		}),
	),
});
export type HubManifest = Static<typeof HubManifestSchema>;

export function loadHubManifest(hubDir: string): HubManifest | undefined {
	const path = join(hubDir, HUB_MANIFEST_FILE);
	if (!existsSync(path)) return undefined;
	const raw = parseYaml(readFileSync(path, "utf8"));
	if (!Value.Check(HubManifestSchema, raw)) {
		const first = [...Value.Errors(HubManifestSchema, raw)][0];
		throw new Error(
			`${path}: invalid hub manifest: ${first ? `${first.instancePath || "(root)"} ${first.message}` : "schema mismatch"}`,
		);
	}
	return raw;
}

export function writeHubManifest(hubDir: string, manifest: HubManifest): void {
	const header =
		"# Kernel-owned: written by pack compose and `opendmo hub update-packs` only.\n" +
		"# Records which pack placed each file (sha at placement time) so updates\n" +
		"# can tell pack changes from office edits. Do not edit by hand.\n";
	mkdirSync(dirname(join(hubDir, HUB_MANIFEST_FILE)), { recursive: true });
	writeFileSync(join(hubDir, HUB_MANIFEST_FILE), header + stringifyYaml(manifest));
}

/** Shared-layer dirs/files that never carry pack content — skipped by the skeleton scan. */
const SKELETON_SCAN_SKIP_DIRS = new Set([".git", "scratch", "agent", "logs", "activity", "output", "tasks"]);
const SKELETON_SCAN_SKIP_FILES = new Set(["me.md", "config.yaml"]);

/** Hub-relative paths of shared-layer files still carrying the FILL-ME sentinel. */
export function scanSkeletons(dir: string): string[] {
	const flagged: string[] = [];
	const walk = (rel: string) => {
		for (const entry of readdirSync(join(dir, rel), { withFileTypes: true })) {
			const relPath = rel ? `${rel}/${entry.name}` : entry.name;
			if (entry.isDirectory()) {
				if (!rel && SKELETON_SCAN_SKIP_DIRS.has(entry.name)) continue;
				walk(relPath);
			} else if (/\.(md|ya?ml)$/.test(entry.name) && !(rel === "" && SKELETON_SCAN_SKIP_FILES.has(entry.name))) {
				if (readFileSync(join(dir, relPath), "utf8").includes(SKELETON_SENTINEL)) {
					flagged.push(relPath);
				}
			}
		}
	};
	walk("");
	return flagged.sort();
}

/**
 * Compose `packs` (in the given order) onto `destDir`: file-by-file copy,
 * later packs win — the winner also owns the file in the manifest. Returns
 * the written manifest.
 */
export function composePacks(packs: Pack[], destDir: string): HubManifest {
	const manifest: HubManifest = { packs: {} };
	const owner = new Map<string, string>();
	for (const pack of packs) {
		manifest.packs[pack.manifest.name] = { version: pack.manifest.version, files: {} };
	}
	for (const pack of packs) {
		for (const { source, target: rel } of packEntries(pack)) {
			const content = readFileSync(join(pack.dir, source));
			const target = join(destDir, rel);
			mkdirSync(dirname(target), { recursive: true });
			writeFileSync(target, content);
			const previous = owner.get(rel);
			if (previous !== undefined) {
				delete manifest.packs[previous].files[rel];
			}
			owner.set(rel, pack.manifest.name);
			manifest.packs[pack.manifest.name].files[rel] = contentSha16(content);
		}
	}
	writeHubManifest(destDir, manifest);
	return manifest;
}

// ---------------------------------------------------------------------------
// Pack updates — channel 2 of the update contract. Releases replace code;
// THIS is the only path that changes shared hub content, and it never
// touches a file the office edited or deleted.
// ---------------------------------------------------------------------------

export interface PackUpdatePlan {
	packs: Array<{ name: string; fromVersion?: string; toVersion: string }>;
	/** Changed in the pack, untouched by the office → will be written. */
	apply: string[];
	/** New in the pack with no office file in the way → will be created. */
	add: string[];
	/** Office-edited, office-deleted, or an office file blocks a new pack file → left alone, listed. */
	refuse: string[];
	/** Pack-unchanged files (nothing to do), counted not enumerated. */
	skipped: number;
}

/** Compare bundled packs against the hub manifest; decides, writes nothing. */
export function planPackUpdate(hubDir: string, packs: Pack[]): PackUpdatePlan {
	const manifest = loadHubManifest(hubDir);
	if (!manifest) {
		throw new Error(
			`${join(hubDir, HUB_MANIFEST_FILE)}: not found — the hub predates the pack layout; re-provision it.`,
		);
	}
	const plan: PackUpdatePlan = { packs: [], apply: [], add: [], refuse: [], skipped: 0 };
	for (const pack of packs) {
		const installed = manifest.packs[pack.manifest.name];
		plan.packs.push({
			name: pack.manifest.name,
			fromVersion: installed?.version,
			toVersion: pack.manifest.version,
		});
		for (const { source, target: rel } of packEntries(pack)) {
			const packSha = contentSha16(readFileSync(join(pack.dir, source)));
			const recorded = installed?.files[rel];
			const hubFile = join(hubDir, rel);
			const hubSha = existsSync(hubFile) ? contentSha16(readFileSync(hubFile)) : undefined;
			if (recorded === undefined) {
				// New in the pack (or a pack never installed on this hub).
				if (hubSha === undefined) plan.add.push(rel);
				else if (hubSha === packSha) plan.skipped += 1;
				else plan.refuse.push(rel);
				continue;
			}
			if (packSha === recorded) {
				plan.skipped += 1; // the pack did not change this file
				continue;
			}
			if (hubSha === undefined) {
				plan.refuse.push(rel); // office deleted it — never resurrect
				continue;
			}
			if (hubSha !== recorded) {
				plan.refuse.push(rel); // office edited it — office reality wins
				continue;
			}
			plan.apply.push(rel);
		}
	}
	plan.apply.sort();
	plan.add.sort();
	plan.refuse.sort();
	return plan;
}

/** Write the plan's apply+add files and refresh the manifest (versions + shas). */
export function applyPackUpdate(hubDir: string, packs: Pack[], plan: PackUpdatePlan): HubManifest {
	const manifest = loadHubManifest(hubDir);
	if (!manifest) {
		throw new Error(`${join(hubDir, HUB_MANIFEST_FILE)}: not found — cannot apply a pack update.`);
	}
	const toWrite = new Set([...plan.apply, ...plan.add]);
	for (const pack of packs) {
		const entry = manifest.packs[pack.manifest.name] ?? { version: pack.manifest.version, files: {} };
		entry.version = pack.manifest.version;
		const entries = packEntries(pack);
		const bundled = new Set(entries.map((item) => item.target));
		// Files the new pack no longer ships stay on the hub but stop being
		// pack-managed: drop them from the manifest.
		for (const rel of Object.keys(entry.files)) {
			if (!bundled.has(rel)) delete entry.files[rel];
		}
		for (const { source, target: rel } of entries) {
			if (!toWrite.has(rel)) continue;
			const content = readFileSync(join(pack.dir, source));
			const target = join(hubDir, rel);
			mkdirSync(dirname(target), { recursive: true });
			writeFileSync(target, content);
			entry.files[rel] = contentSha16(content);
		}
		manifest.packs[pack.manifest.name] = entry;
	}
	writeHubManifest(hubDir, manifest);
	return manifest;
}

/** Human-readable plan summary for the update command. */
export function renderUpdatePlan(plan: PackUpdatePlan): string {
	const lines: string[] = [];
	for (const pack of plan.packs) {
		lines.push(
			pack.fromVersion === undefined
				? `pack ${pack.name}: not installed → ${pack.toVersion}`
				: `pack ${pack.name}: ${pack.fromVersion} → ${pack.toVersion}`,
		);
	}
	const list = (label: string, paths: string[]) => {
		if (paths.length > 0) lines.push(`${label} (${paths.length}):`, ...paths.map((p) => `  ${p}`));
	};
	list("apply", plan.apply);
	list("add", plan.add);
	list("refused (office-edited or office-deleted — left alone)", plan.refuse);
	lines.push(`unchanged: ${plan.skipped}`);
	return lines.join("\n");
}

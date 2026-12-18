/**
 * The knowledge base — hand-curated YAML in knowledge-base/: framework files, the
 * two-tier cross-map (concepts → specs → framework_maps), the per-entity
 * rulings overlay (rulings WIN on conflicts), and supporting-department
 * contacts. One deep `lookup()` serves the knowledge-base.lookup tool across all of it.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";

export interface CrossMapSpec {
	canonical: string;
	title: string;
	framework_maps: Array<Record<string, string>>;
}

export interface CrossMapConcept {
	canonical: string;
	title: string;
	summary?: string;
	specs: CrossMapSpec[];
}

export interface EntityRuling {
	on: string;
	ruling: string;
	rationale?: string;
	decided_by?: string;
	decided_at?: string;
}

export interface Kb {
	/** Raw parsed framework files keyed by file stem (ndmo, pdpl, nca-ecc, …). */
	frameworks: Map<string, unknown>;
	concepts: CrossMapConcept[];
	rulings: EntityRuling[];
	contacts: unknown;
}

export function loadKb(layerDir: string): Kb {
	const kbDir = join(layerDir, "knowledge-base");
	const frameworks = new Map<string, unknown>();
	let concepts: CrossMapConcept[] = [];
	let rulings: EntityRuling[] = [];
	let contacts: unknown;

	// Framework files live in knowledge-base/frameworks/; the office-specific
	// mappings (cross-map, entity-rulings, contacts, domains) stay at the root.
	const frameworksDir = join(kbDir, "frameworks");
	if (existsSync(frameworksDir)) {
		for (const file of readdirSync(frameworksDir).filter((f) => f.endsWith(".yaml") || f.endsWith(".yml"))) {
			const stem = file.replace(/\.ya?ml$/, "");
			try {
				frameworks.set(stem, parseYaml(readFileSync(join(frameworksDir, file), "utf8")));
			} catch {
				// a broken KB file must not take the office down
			}
		}
	}
	if (existsSync(kbDir)) {
		for (const file of readdirSync(kbDir).filter((f) => f.endsWith(".yaml") || f.endsWith(".yml"))) {
			const stem = file.replace(/\.ya?ml$/, "");
			let parsed: unknown;
			try {
				parsed = parseYaml(readFileSync(join(kbDir, file), "utf8"));
			} catch {
				continue; // a broken KB file must not take the office down
			}
			if (stem === "cross-map") {
				concepts = ((parsed as { concepts?: CrossMapConcept[] })?.concepts ?? []).filter(Boolean);
			} else if (stem === "entity-rulings") {
				rulings = ((parsed as { rulings?: EntityRuling[] })?.rulings ?? []).filter(Boolean);
			} else if (stem === "contacts") {
				contacts = parsed;
				frameworks.set(stem, parsed);
			} else {
				frameworks.set(stem, parsed);
			}
		}
	}
	return { frameworks, concepts, rulings, contacts };
}

/** Expand a canonical spec/concept ID to every mapped framework ID + ruling. */
export function expandCitation(
	kb: Kb,
	canonicalId: string,
): { canonical: string; title: string; maps: Array<Record<string, string>>; ruling?: EntityRuling } | undefined {
	for (const concept of kb.concepts) {
		if (concept.canonical === canonicalId) {
			const maps = concept.specs.flatMap((spec) => spec.framework_maps);
			return { canonical: concept.canonical, title: concept.title, maps, ruling: rulingFor(kb, canonicalId) };
		}
		for (const spec of concept.specs ?? []) {
			if (spec.canonical === canonicalId) {
				return {
					canonical: spec.canonical,
					title: spec.title,
					maps: spec.framework_maps,
					ruling: rulingFor(kb, canonicalId),
				};
			}
		}
	}
	return undefined;
}

export function rulingFor(kb: Kb, canonicalId: string): EntityRuling | undefined {
	return kb.rulings.find((ruling) => ruling.on === canonicalId);
}

// ---------------------------------------------------------------------------
// Generic lookup — one query across frameworks, cross-map, rulings, contacts
// ---------------------------------------------------------------------------

interface Hit {
	source: string;
	path: string;
	node: Record<string, unknown>;
}

const TEXT_FIELDS = [
	"id",
	"canonical",
	"title",
	"name",
	"text",
	"description",
	"summary",
	"article",
	"role",
	"department",
	"email",
	"ask_about",
	"on",
	"ruling",
];

function matches(node: Record<string, unknown>, needle: string): boolean {
	return TEXT_FIELDS.some((field) => {
		const value = node[field];
		return typeof value === "string" && value.toLowerCase().includes(needle);
	});
}

function walk(source: string, node: unknown, path: string, needle: string, hits: Hit[], depth: number): void {
	if (hits.length >= 12 || depth > 8 || node === null || typeof node !== "object") return;
	if (Array.isArray(node)) {
		for (const [i, item] of node.entries()) {
			walk(source, item, `${path}[${i}]`, needle, hits, depth + 1);
		}
		return;
	}
	const record = node as Record<string, unknown>;
	if (matches(record, needle)) {
		hits.push({ source, path, node: record });
	}
	for (const [key, value] of Object.entries(record)) {
		walk(source, value, path ? `${path}.${key}` : key, needle, hits, depth + 1);
	}
}

function renderNode(node: Record<string, unknown>): string {
	const parts: string[] = [];
	for (const field of TEXT_FIELDS) {
		const value = node[field];
		if (typeof value === "string" && value.trim()) {
			parts.push(`${field}: ${value.trim().replace(/\s+/g, " ").slice(0, 300)}`);
		}
	}
	return parts.join(" | ");
}

/** The knowledge-base.lookup tool implementation. Cites or says what's missing — never invents. */
export function lookup(kb: Kb, query: string, framework?: string): string {
	const needle = query.trim().toLowerCase();
	if (!needle) return "Empty query.";
	const hits: Hit[] = [];

	// Canonical ID fast path — expanded citation incl. entity ruling.
	if (/^open-dmo-/i.test(needle)) {
		const expanded = expandCitation(kb, query.trim().toUpperCase());
		if (expanded) {
			const lines = [
				`${expanded.canonical} — ${expanded.title}`,
				...expanded.maps.map(
					(m) =>
						`  ${Object.entries(m)
							.map(([k, v]) => `${k}: ${v}`)
							.join(", ")}`,
				),
			];
			if (expanded.ruling) {
				lines.push(`  ENTITY RULING (overrides baseline): ${expanded.ruling.ruling.trim().replace(/\s+/g, " ")}`);
			}
			return lines.join("\n");
		}
	}

	const sources: Array<[string, unknown]> = framework
		? [[framework, kb.frameworks.get(framework)]]
		: [
				...kb.frameworks.entries(),
				["cross-map", { concepts: kb.concepts }],
				["entity-rulings", { rulings: kb.rulings }],
			];

	for (const [source, root] of sources) {
		if (root) walk(source, root, "", needle, hits, 0);
	}
	if (hits.length === 0) {
		return `No KB match for "${query}"${framework ? ` in ${framework}` : ""}. Do not invent a reference — say what is missing.`;
	}
	return hits.map((hit) => `[${hit.source}] ${renderNode(hit.node)}`).join("\n");
}

/** Short prompt section describing what the agent can cite (prompt.ts kbSlice). */
export function kbSliceFor(kb: Kb, agentFrameworks: string[]): string {
	const available = agentFrameworks.filter((f) => f === "cross-map" || f === "contacts" || kb.frameworks.has(f));
	if (available.length === 0) return "";
	const lines = [
		`Frameworks available via knowledge-base.lookup: ${available.join(", ")}.`,
		`Cite canonical cross-map IDs first (OPEN-DMO-*), then each framework's own ID.`,
	];
	if (kb.rulings.length > 0) {
		lines.push(`This entity has ${kb.rulings.length} recorded ruling(s) — they override framework baselines.`);
	}
	return lines.join("\n");
}

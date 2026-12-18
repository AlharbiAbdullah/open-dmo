/**
 * Expertise — `expertise/*.md` markdown notes referenced by capability
 * YAML (`expertise:` list) and loaded into the agent prompt below the
 * charter. Id = filename minus `.md`. This is the office's domain prose
 * (sql, ndmo, pdpl, ...) — deliberately NOT called "skills" to avoid
 * clashing with the engine's harness-skills system (src/core/skills.ts).
 * Taxonomy + prompt context only; routing by expertise is deferred.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Load knowledge-base/expertise/*.md. A hub without the directory has zero notes. */
export function loadExpertise(dir: string): Map<string, string> {
	const expertiseDir = join(dir, "knowledge-base", "expertise");
	const expertise = new Map<string, string>();
	if (!existsSync(expertiseDir)) return expertise;
	for (const file of readdirSync(expertiseDir).filter((f) => f.endsWith(".md"))) {
		expertise.set(file.replace(/\.md$/, ""), readFileSync(join(expertiseDir, file), "utf8").trim());
	}
	return expertise;
}

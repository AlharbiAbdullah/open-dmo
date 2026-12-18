/**
 * Shared office-v2 fixture access — the ONE place tests scaffold a v2 hub.
 * The fixture is a dummy five-department office (8 employees, 15 agents);
 * tests reuse it across suites, so shape changes land here, not in every
 * test file.
 */

import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Absolute path to the committed office-v2 fixture tree. */
export function officeV2Dir(): string {
	return join(dirname(fileURLToPath(import.meta.url)), "fixtures", "office-v2");
}

export interface ScaffoldMeOptions {
	employeeId?: string;
	activeAgentId?: string;
	name?: string;
}

/** Write a v2 me.md into `dir` (default identity: abdullah). */
export function writeMeV2(dir: string, options: ScaffoldMeOptions = {}): void {
	mkdirSync(dir, { recursive: true });
	const lines = [
		"---",
		`employee_id: ${options.employeeId ?? "abdullah"}`,
		...(options.activeAgentId ? [`active_agent_id: ${options.activeAgentId}`] : []),
		`name: ${options.name ?? "Abdullah Alharbi"}`,
		"---",
		"",
		"# About me",
		"",
	];
	writeFileSync(join(dir, "me.md"), lines.join("\n"));
}

/**
 * Copy the office-v2 fixture into `tmpRoot` (departments/, knowledge-base/,
 * system/) and write a v2 me.md plus a minimal config.yaml — a
 * complete v2 layer buildContext() can load, for integration-style tests.
 */
export function scaffoldOfficeV2(tmpRoot: string, options: ScaffoldMeOptions = {}): string {
	mkdirSync(tmpRoot, { recursive: true });
	cpSync(officeV2Dir(), tmpRoot, { recursive: true });
	writeMeV2(tmpRoot, options);
	writeFileSync(join(tmpRoot, "config.yaml"), "version: 1\n");
	return tmpRoot;
}

/**
 * Overlay the fixture office onto an EXISTING layer (e.g. an initClient
 * hub whose composed office is the pack's shipped 13-department office):
 * REPLACES departments/ with the fixture's and copies knowledge-base/ and
 * system/ over. Applied PER CLIENT DIR — the overlay is an uncommitted
 * working-tree write; plain `opendmo sync` pushes only tasks/activity, so a
 * second client's clone never inherits it.
 */
export function overlayOfficeV2(layerDir: string): string {
	// Replace, don't merge: the pack ships a full office, and a fixture office
	// must be exactly the fixture's departments.
	rmSync(join(layerDir, "departments"), { recursive: true, force: true });
	for (const sub of ["departments", "knowledge-base", "system"]) {
		cpSync(join(officeV2Dir(), sub), join(layerDir, sub), { recursive: true });
	}
	return layerDir;
}

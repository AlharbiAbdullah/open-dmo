/**
 * The ONE place filesystem path policy lives. Reads resolve under the
 * open-dmo layer (plus an optional configured project dir); writes resolve
 * only under output/, activity/, or scratch/. Rejects traversal and symlink
 * escapes. No tool does its own path checks — everything routes through here.
 */

import { existsSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";

export interface Sandbox {
	/** Resolve a read path or throw. Relative paths resolve against the layer root. */
	resolveRead(path: string): string;
	/** Resolve a write path or throw. Must land in system/output/, system/activity/, or scratch/. */
	resolveWrite(path: string): string;
}

const WRITE_SUBDIRS = ["system/output", "system/activity", "scratch"] as const;

/** Canonicalize a possibly-not-yet-existing path via its deepest existing ancestor. */
function canonicalize(path: string): string {
	let existing = path;
	const tail: string[] = [];
	while (!existsSync(existing)) {
		const parent = dirname(existing);
		if (parent === existing) break;
		tail.unshift(existing.slice(parent.length + 1));
		existing = parent;
	}
	const real = existsSync(existing) ? realpathSync(existing) : existing;
	return tail.length > 0 ? join(real, ...tail) : real;
}

function isWithin(path: string, root: string): boolean {
	return path === root || path.startsWith(root + sep);
}

export function createSandbox(layerDir: string, projectDir?: string): Sandbox {
	const layerRoot = canonicalize(resolve(layerDir));
	const readRoots = [layerRoot, ...(projectDir ? [canonicalize(resolve(projectDir))] : [])];
	const writeRoots = WRITE_SUBDIRS.map((sub) => join(layerRoot, sub));

	const resolveAgainstLayer = (path: string): string =>
		canonicalize(isAbsolute(path) ? path : resolve(layerRoot, path));

	return {
		resolveRead(path: string): string {
			const target = resolveAgainstLayer(path);
			if (!readRoots.some((root) => isWithin(target, root))) {
				throw new Error(
					`Read denied: ${path} resolves outside the open-dmo layer${projectDir ? " and project dir" : ""}.`,
				);
			}
			return target;
		},
		resolveWrite(path: string): string {
			const target = resolveAgainstLayer(path);
			if (!writeRoots.some((root) => isWithin(target, root))) {
				throw new Error(`Write denied: ${path} — writes are confined to output/, activity/, and scratch/.`);
			}
			return target;
		},
	};
}

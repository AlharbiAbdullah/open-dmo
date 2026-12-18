/**
 * Shared-layer git sync — the ONE way a layer dir tracks the hub's main.
 * Split out of cli.ts so hosted contexts (the web session host's per-employee
 * layer clones) can reuse it without importing the CLI surface (which would
 * cycle through web/serve.ts).
 */

import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import spawn from "cross-spawn";
import { getOpendmoDir } from "./config.ts";
import { git, gitOrThrow } from "./hub.ts";

/**
 * Sync the SHARED layer into `dir` (which may already contain engine state):
 * init the repo, point origin at the hub, fetch, check out the office's main.
 * No personal files are touched — identity is resolved AGAINST this synced
 * tree (the roster is the authority for who you are), then written by
 * writePersonalLayer.
 *
 * Refuses before mutating origin, core.sshCommand, or main when `dir` already
 * has unpublished local commits ahead of the target hub's main.
 */
export function syncSharedLayer(options: { remote: string; dir?: string; sshCommand?: string }): string {
	const dir = options.dir ?? getOpendmoDir();
	mkdirSync(dir, { recursive: true });

	if (existsSync(join(dir, ".git")) && git(dir, "rev-parse", "--verify", "--quiet", "HEAD").ok) {
		const fetchArgs = options.sshCommand
			? ["-c", `core.sshCommand=${options.sshCommand}`, "fetch", options.remote, "main"]
			: git(dir, "config", "--local", "--get", "core.sshCommand").ok
				? ["-c", "core.sshCommand=", "fetch", options.remote, "main"]
				: ["fetch", options.remote, "main"];
		const fetchResult = spawn.sync("git", fetchArgs, { cwd: dir, encoding: "utf8" });
		if (fetchResult.status !== 0) {
			throw new Error(
				`git fetch ${options.remote} main failed:\n${(fetchResult.stderr || fetchResult.stdout || "").toString().trim()}`,
			);
		}
		const ahead = gitOrThrow(dir, "rev-list", "--count", "FETCH_HEAD..HEAD");
		const unpublished = Number.parseInt(ahead.stdout, 10);
		if (Number.isNaN(unpublished) || unpublished > 0) {
			const countText = Number.isNaN(unpublished)
				? "unpublished local commits"
				: `${unpublished} unpublished local commit${unpublished === 1 ? "" : "s"}`;
			throw new Error(
				`${dir} has ${countText} ahead of ${options.remote} (main) — run \`opendmo office sync\` first so local work is not discarded.`,
			);
		}
	}

	if (!existsSync(join(dir, ".git"))) {
		gitOrThrow(dir, "init", "--initial-branch=main", ".");
	}
	// Keep the hub's bytes: the pack manifest compares file hashes, and Git for
	// Windows converts line endings on checkout by default.
	gitOrThrow(dir, "config", "core.autocrlf", "false");
	if (options.sshCommand) {
		gitOrThrow(dir, "config", "core.sshCommand", options.sshCommand);
	} else {
		// Ambient auth: clear a stale core.sshCommand from a prior with-key
		// join so this layer really uses the machine's own git access.
		// (No-op when the key was never set — git exits 5, ignored.)
		git(dir, "config", "--unset", "core.sshCommand");
	}
	const hasOrigin = git(dir, "remote", "get-url", "origin").ok;
	if (hasOrigin) {
		gitOrThrow(dir, "remote", "set-url", "origin", options.remote);
	} else {
		gitOrThrow(dir, "remote", "add", "origin", options.remote);
	}
	gitOrThrow(dir, "fetch", "origin", "main");
	// Reset index+worktree to the hub's main; untracked personal/engine files survive.
	gitOrThrow(dir, "checkout", "-B", "main", "origin/main");
	return dir;
}

#!/usr/bin/env node
/**
 * Release preparation script for open-dmo.
 *
 * Strictly prepares working-tree changes and stops before any git commit,
 * tag, or push so version/lockfile/shrinkwrap diffs can be reviewed through
 * a pull request and tagged/published as separate explicit actions.
 *
 * Usage:
 *   node scripts/release.mjs <major|minor|patch|x.y.z>
 *   node scripts/release.mjs next-cycle
 *
 * Release prep steps (<major|minor|patch|x.y.z>):
 * 1. Check for uncommitted changes
 * 2. Bump version via npm run version:xxx or set an explicit version
 * 3. Update CHANGELOG.md files: [Unreleased] -> [version] - date
 * 4. Regenerate release artifacts
 * 5. Run checks
 * 6. Stop with uncommitted working-tree changes for review and PR
 *
 * Next-cycle prep (next-cycle):
 * 1. Check for uncommitted changes
 * 2. Add a fresh [Unreleased] section to each CHANGELOG.md that lacks one
 * 3. Stop with uncommitted working-tree changes for review and PR
 */

import { execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const RELEASE_TARGET = process.argv[2];
const BUMP_TYPES = new Set(["major", "minor", "patch"]);
const SEMVER_RE = /^\d+\.\d+\.\d+$/;

if (
	!RELEASE_TARGET ||
	(RELEASE_TARGET !== "next-cycle" && !BUMP_TYPES.has(RELEASE_TARGET) && !SEMVER_RE.test(RELEASE_TARGET))
) {
	console.error("Usage: node scripts/release.mjs <major|minor|patch|x.y.z|next-cycle>");
	process.exit(1);
}

function run(cmd, options = {}) {
	console.log(`$ ${cmd}`);
	try {
		return execSync(cmd, { encoding: "utf-8", stdio: options.silent ? "pipe" : "inherit", ...options });
	} catch {
		if (!options.ignoreError) {
			console.error(`Command failed: ${cmd}`);
			process.exit(1);
		}
		return null;
	}
}

function getVersion() {
	const pkg = JSON.parse(readFileSync("packages/ai/package.json", "utf-8"));
	return pkg.version;
}

function compareVersions(a, b) {
	const aParts = a.split(".").map(Number);
	const bParts = b.split(".").map(Number);

	for (let i = 0; i < 3; i++) {
		const diff = (aParts[i] || 0) - (bParts[i] || 0);
		if (diff !== 0) {
			return diff;
		}
	}

	return 0;
}

function assertCleanTree() {
	console.log("Checking for uncommitted changes...");
	const status = run("git status --porcelain", { silent: true });
	if (status?.trim()) {
		console.error("Error: Uncommitted changes detected. Commit or stash first.");
		console.error(status);
		process.exit(1);
	}
	console.log("  Working directory clean\n");
}

function bumpOrSetVersion(target) {
	const currentVersion = getVersion();

	if (BUMP_TYPES.has(target)) {
		console.log(`Bumping version (${target})...`);
		run(`npm run version:${target}`);
		return getVersion();
	}

	if (compareVersions(target, currentVersion) <= 0) {
		console.error(`Error: explicit version ${target} must be greater than current version ${currentVersion}.`);
		process.exit(1);
	}

	console.log(`Setting explicit version (${target})...`);
	run(
		`npm version ${target} -ws --no-git-tag-version && node scripts/sync-versions.js && npm install --package-lock-only --ignore-scripts`,
	);
	return getVersion();
}

function getChangelogs() {
	const packagesDir = "packages";
	const packages = readdirSync(packagesDir);
	return packages.map((pkg) => join(packagesDir, pkg, "CHANGELOG.md")).filter((path) => existsSync(path));
}

function updateChangelogsForRelease(version) {
	const date = new Date().toISOString().split("T")[0];
	const changelogs = getChangelogs();

	for (const changelog of changelogs) {
		const content = readFileSync(changelog, "utf-8");

		if (!content.includes("## [Unreleased]")) {
			console.log(`  Skipping ${changelog}: no [Unreleased] section`);
			continue;
		}

		const updated = content.replace("## [Unreleased]", `## [${version}] - ${date}`);
		writeFileSync(changelog, updated);
		console.log(`  Updated ${changelog}`);
	}
}

function addUnreleasedSection() {
	const changelogs = getChangelogs();
	const unreleasedSection = "## [Unreleased]\n\n";

	for (const changelog of changelogs) {
		const content = readFileSync(changelog, "utf-8");
		if (content.includes("## [Unreleased]")) {
			console.log(`  Skipping ${changelog}: already has [Unreleased] section`);
			continue;
		}

		// Insert after "# Changelog\n\n"
		const updated = content.replace(/^(# Changelog\n\n)/, `$1${unreleasedSection}`);
		writeFileSync(changelog, updated);
		console.log(`  Added [Unreleased] to ${changelog}`);
	}
}

console.log("\n=== Release Preparation Script ===\n");
assertCleanTree();

if (RELEASE_TARGET === "next-cycle") {
	console.log("Adding [Unreleased] sections for next cycle...");
	addUnreleasedSection();
	console.log();
	console.log("=== Prepared [Unreleased] changelog sections in the working tree ===");
	console.log("Next steps (nothing was committed, tagged, or pushed):");
	console.log("  1. Review git diff");
	console.log("  2. Commit on a branch and open a PR into main");
	process.exit(0);
}

// 2. Bump or set version
const version = bumpOrSetVersion(RELEASE_TARGET);
console.log(`  New version: ${version}\n`);

// 3. Update changelogs
console.log("Updating CHANGELOG.md files...");
updateChangelogsForRelease(version);
console.log();

// 4. Regenerate release artifacts
console.log("Regenerating release artifacts...");
run("npm --prefix packages/ai run generate-models");
run("npm --prefix packages/ai run generate-image-models");
run("npm run shrinkwrap:coding-agent");
console.log();

// 5. Run checks
console.log("Running checks...");
run("npm run check");
console.log();

console.log(`=== Prepared release v${version} in the working tree ===`);
console.log("Next steps (nothing was committed, tagged, or pushed):");
console.log("  1. Review git status and git diff (including package-lock.json and npm-shrinkwrap.json)");
console.log(`  2. Commit on a release branch (e.g. release/v${version}) and open a PR into main`);
console.log(`  3. After merge, tag the merged main commit and push the tag explicitly:`);
console.log(`       git tag v${version} <merged-main-sha> && git push origin v${version}`);
console.log("  4. Open a follow-up PR prepared with: node scripts/release.mjs next-cycle");

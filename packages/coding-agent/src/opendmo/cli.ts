/**
 * open-dmo CLI subcommands — the noun-first namespaces (`hub`, `employee`,
 * `office`, `board`, `task`), e.g. `opendmo employee create`,
 * `opendmo office sync`, `opendmo hub doctor`.
 * Core operations are exported as functions taking explicit dirs so tests run
 * them against tmpdirs without a TTY; handleOpendmoCommand() is the thin CLI
 * wrapper main.ts dispatches to.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import chalk from "chalk";
import spawn from "cross-spawn";
import { CONFIG_DIR_NAME, ENV_SESSION_DIR, expandTildePath, getAgentDir, isBunBinary, VERSION } from "../config.ts";
import { type ActivityEntry, appendActivity, rebuildIndex } from "./activity.ts";
import { loadBoardDeps, renderTaskList } from "./board.ts";
import {
	defaultConfig,
	ENV_REF_RE,
	ensurePersonalLayer,
	getOpendmoDir,
	type JoinFile,
	loadJoinFile,
	loadMe,
	loadOfficeLlm,
	type Me,
	type OpendmoConfig,
	officeJoined,
	renderProviderConfig,
	resolveEnvRef,
	resolveLlm,
	resolvePacksDir,
	writeConfig,
	writeMe,
} from "./config.ts";
import { type DoctorCheck, officeContentChecks } from "./doctor.ts";
import {
	createHub,
	git,
	gitOrThrow,
	type HubAdmin,
	type HubPresence,
	hubPresence,
	initHub,
	seedHubAdmins,
} from "./hub.ts";
import { syncSharedLayer } from "./layer-sync.ts";
import { ADMIN_DEPARTMENT, type Employee, loadOffice, type Office } from "./office.ts";
import {
	applyPackUpdate,
	discoverPacks,
	loadHubManifest,
	planPackUpdate,
	renderUpdatePlan,
	scanSkeletons,
} from "./packs.ts";
import { gitInstallHint, isWindows, officeSshCommand, restrictKeyToOwner } from "./platform.ts";
import {
	type AskOptions,
	askField,
	askSecret,
	cmd,
	failLine,
	guideBox,
	type KvRow,
	kvLines,
	mast,
	note,
	ok,
	phase,
	step,
	tilde,
	warn,
} from "./term.ts";

// Hub-side flows live in hub.ts (shared git plumbing included); initHub is
// re-exported because callers and tests always imported it from here.
export { initHub };
// The prompt primitives live in term.ts (the shared CLI vocabulary); callers
// keep importing them from here.
export { ask, askField } from "./term.ts";

// ---------------------------------------------------------------------------
// the client join (employee create)
// ---------------------------------------------------------------------------

export interface InitClientOptions {
	remote: string;
	me: Me;
	/** Target layer dir; defaults to ~/.open-dmo. */
	dir?: string;
	/** core.sshCommand for every git op in this layer (join flow: the office key). */
	sshCommand?: string;
	/** Config to write instead of defaultConfig (join flow: the office's LLM). */
	config?: OpendmoConfig;
}

// Shared-layer sync moved to layer-sync.ts (the web session host reuses it
// without importing the CLI surface); re-exported here for existing callers.
export { syncSharedLayer };

/**
 * Write the personal layer (me.md, config.yaml, agent/models.json, scratch/)
 * over a synced dir. Idempotent: an existing me.md/config.yaml is left
 * untouched. The provider registry is RENDERED, not written-once — it always
 * reflects the current system/llm.yaml + personal overrides.
 */
function writePersonalLayer(dir: string, me: Me, config: OpendmoConfig): void {
	gitOrThrow(dir, "config", "user.name", me.name);
	gitOrThrow(dir, "config", "user.email", me.email ?? `${slugify(me.name)}@open-dmo.local`);

	if (!existsSync(join(dir, "me.md"))) {
		// Auto-pair when the seat has exactly one computed agent: a fresh join
		// with a single hat should land ready to work, not "not paired". Two or
		// more agents stay a deliberate `employee switch` choice, and any trouble
		// reading the office here just leaves the seat unpaired (harmless).
		let seat = me;
		if (me.active_agent_id === undefined) {
			try {
				const agents = loadOffice(dir).agentsByEmployee(me.employee_id);
				const sole = agents.length === 1 ? agents[0] : undefined;
				if (sole) seat = { ...me, active_agent_id: sole.id };
			} catch {
				// office not fully readable at join time — leave unpaired
			}
		}
		writeMe(dir, seat);
	}
	if (!existsSync(join(dir, "config.yaml"))) {
		writeConfig(dir, config);
	}
	try {
		renderProviderConfig(dir);
	} catch (error) {
		// A broken system/llm.yaml on the hub must not block the whole join —
		// the seat is valid; the doctor and every launch will keep naming the
		// broken file until the admin fixes it.
		console.error(
			chalk.yellow(`office LLM config not applied: ${error instanceof Error ? error.message : String(error)}`),
		);
	}
	ensurePersonalLayer(dir);
}

/**
 * Join an existing hub: sync the shared layer into `dir`, then write the
 * personal layer. The direct (non-prompting) plumbing — the join flows go
 * through joinOffice, which resolves identity from the synced roster first.
 */
export function initClient(options: InitClientOptions): string {
	const dir = syncSharedLayer({ remote: options.remote, dir: options.dir, sshCommand: options.sshCommand });
	writePersonalLayer(dir, options.me, options.config ?? defaultConfig(options.remote));
	return dir;
}

export function slugify(name: string): string {
	return name
		.trim()
		.toLowerCase()
		.replace(/\s+/g, "-")
		.replace(/[^\p{L}\p{N}-]/gu, "");
}

// ---------------------------------------------------------------------------
// office sync
// ---------------------------------------------------------------------------

export interface SyncResult {
	committed: boolean;
	pulled: boolean;
	pushed: boolean;
	conflict?: string;
	/** Push contention, not a merge conflict — the only fix is to sync again. */
	busy?: boolean;
	/** The hub could not be reached at all — local work is committed, unpublished. */
	offline?: boolean;
}

/**
 * Personal, credential, engine-state, and derived-cache paths that must never
 * leave an employee machine even if the hub's .gitignore is missing or edited.
 */
export const SHARED_SYNC_EXCLUDED_PATHS = [
	"me.md",
	"config.yaml",
	"scratch",
	"office_key",
	"office_key.pub",
	"office-join.yaml",
	"agent",
	"sessions",
	"logs",
	"system/activity/index.yaml",
] as const;

/**
 * Shared hub roots that `office sync --shared` is allowed to stage.
 * Everything outside this allowlist (and outside pack-manifest files) stays local.
 */
export const SHARED_SYNC_ALLOWED_ROOTS = [".gitignore", "departments", "knowledge-base", "system"] as const;

const SENSITIVE_SYNC_BASENAMES = new Set([
	"office-join.yaml",
	"office_key",
	"office_key.pub",
	"auth.json",
	"oauth.json",
]);

interface ProtectedSyncSpec {
	prefixes: string[];
	sensitiveBasenames: ReadonlySet<string>;
	rootIsPrivate: boolean;
}

function canonicalizePath(target: string): string {
	let current = resolve(target);
	const tail: string[] = [];
	while (!existsSync(current)) {
		const parent = dirname(current);
		if (parent === current) break;
		tail.unshift(basename(current));
		current = parent;
	}
	const resolvedBase = existsSync(current) ? realpathSync(current) : current;
	return tail.length > 0 ? join(resolvedBase, ...tail) : resolvedBase;
}

function relativeInside(rootCanonical: string, candidate: string): string | undefined {
	const rel = relative(rootCanonical, canonicalizePath(candidate))
		.replace(/\\/g, "/")
		.replace(/^\.\/+/, "")
		.replace(/\/+$/, "");
	if (rel === "") return "";
	if (rel === ".." || rel.startsWith("../") || isAbsolute(rel)) return undefined;
	return rel;
}

function readSessionDirSetting(settingsDir: string): string | undefined {
	const settingsPath = join(settingsDir, "settings.json");
	if (!existsSync(settingsPath)) return undefined;
	try {
		const parsed = JSON.parse(readFileSync(settingsPath, "utf8")) as { sessionDir?: unknown };
		if (typeof parsed.sessionDir === "string" && parsed.sessionDir.trim() !== "") {
			return parsed.sessionDir.trim();
		}
	} catch {
		// Unreadable settings.json cannot supply a custom sessionDir; ignore and keep static guards.
	}
	return undefined;
}

function resolveProtectedSyncSpec(dir: string): ProtectedSyncSpec {
	const prefixes = new Set<string>(SHARED_SYNC_EXCLUDED_PATHS);
	let rootIsPrivate = false;
	const rootCanonical = canonicalizePath(dir);

	const addPrivatePath = (candidate: string | undefined) => {
		if (!candidate) return;
		const rel = relativeInside(rootCanonical, candidate);
		if (rel === undefined) return;
		if (rel === "") {
			rootIsPrivate = true;
			return;
		}
		prefixes.add(rel);
	};

	const agentDir = getAgentDir();
	addPrivatePath(agentDir);
	const envSessionDir = process.env[ENV_SESSION_DIR];
	if (envSessionDir) {
		addPrivatePath(expandTildePath(envSessionDir));
	}
	if (process.env.PI_CODING_AGENT_DIR) {
		addPrivatePath(expandTildePath(process.env.PI_CODING_AGENT_DIR));
	}
	if (process.env.PI_CODING_AGENT_SESSION_DIR) {
		addPrivatePath(expandTildePath(process.env.PI_CODING_AGENT_SESSION_DIR));
	}

	const settingsDirs = new Set<string>([agentDir, join(dir, "agent"), join(dir, CONFIG_DIR_NAME)]);
	for (const settingsDir of settingsDirs) {
		const configured = readSessionDirSetting(settingsDir);
		if (!configured) continue;
		const expanded = expandTildePath(configured);
		if (isAbsolute(expanded)) {
			addPrivatePath(expanded);
		} else {
			addPrivatePath(resolve(dir, expanded));
			addPrivatePath(resolve(process.cwd(), expanded));
		}
	}

	return {
		prefixes: [...prefixes],
		sensitiveBasenames: SENSITIVE_SYNC_BASENAMES,
		rootIsPrivate,
	};
}

function isProtectedSyncPath(relPath: string, spec: ProtectedSyncSpec): boolean {
	if (spec.rootIsPrivate) return true;
	const normalized = relPath
		.replace(/\\/g, "/")
		.replace(/^\.\/+/, "")
		.replace(/\/+$/, "");
	if (!normalized) return false;
	const base = basename(normalized);
	if (spec.sensitiveBasenames.has(base)) return true;
	for (const prefix of spec.prefixes) {
		if (normalized === prefix || normalized.startsWith(`${prefix}/`)) {
			return true;
		}
	}
	return false;
}

function sharedSyncScopes(dir: string, spec: ProtectedSyncSpec): string[] {
	const scopes = new Set<string>(SHARED_SYNC_ALLOWED_ROOTS);
	try {
		const manifest = loadHubManifest(dir);
		if (manifest) {
			for (const pack of Object.values(manifest.packs)) {
				for (const filePath of Object.keys(pack.files)) {
					const normalized = filePath.replace(/\\/g, "/").replace(/^\.\/+/, "");
					if (normalized && !isProtectedSyncPath(normalized, spec)) {
						scopes.add(normalized);
					}
				}
			}
		}
	} catch {
		// Fall back to the core shared roots if the manifest is missing or malformed.
	}
	return [...scopes];
}

function collectProtectedStagedPaths(dir: string, spec: ProtectedSyncSpec): string[] {
	const found = new Set<string>();
	const staged = spawn.sync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACMRTXB", "-z"], {
		cwd: dir,
		encoding: "utf8",
	});
	if (staged.status !== 0) {
		throw new Error(`git diff --cached failed:\n${(staged.stderr || staged.stdout || "").toString().trim()}`);
	}
	for (const relPath of (staged.stdout ?? "").toString().split("\0")) {
		if (relPath && isProtectedSyncPath(relPath, spec)) found.add(relPath);
	}

	const unmerged = spawn.sync("git", ["ls-files", "--unmerged", "-z"], {
		cwd: dir,
		encoding: "utf8",
	});
	if (unmerged.status !== 0) {
		throw new Error(
			`git ls-files --unmerged failed:\n${(unmerged.stderr || unmerged.stdout || "").toString().trim()}`,
		);
	}
	for (const entry of (unmerged.stdout ?? "").toString().split("\0")) {
		if (!entry) continue;
		const tabIndex = entry.indexOf("\t");
		const relPath = tabIndex >= 0 ? entry.slice(tabIndex + 1) : entry;
		if (relPath && isProtectedSyncPath(relPath, spec)) found.add(relPath);
	}
	return [...found].sort();
}

function collectProtectedOutgoingPaths(dir: string, spec: ProtectedSyncSpec): string[] {
	if (!git(dir, "rev-parse", "--verify", "--quiet", "HEAD").ok) return [];
	const hasRemoteMain = git(dir, "rev-parse", "--verify", "--quiet", "refs/remotes/origin/main").ok;
	const revRange = hasRemoteMain ? "origin/main..HEAD" : "HEAD";
	const log = spawn.sync(
		"git",
		[
			"log",
			"-m",
			"--root",
			"--no-renames",
			"--name-only",
			"--diff-filter=ACMRTXB",
			"--pretty=format:",
			"-z",
			revRange,
		],
		{ cwd: dir, encoding: "utf8" },
	);
	if (log.status !== 0) {
		throw new Error(`git log ${revRange} failed:\n${(log.stderr || log.stdout || "").toString().trim()}`);
	}
	const found = new Set<string>();
	for (const raw of (log.stdout ?? "").toString().split("\0")) {
		const relPath = raw.replace(/^\n+/, "");
		if (relPath && isProtectedSyncPath(relPath, spec)) found.add(relPath);
	}
	return [...found].sort();
}

function assertNoProtectedPathsInIndexOrOutgoing(dir: string, spec: ProtectedSyncSpec): void {
	const staged = collectProtectedStagedPaths(dir, spec);
	const outgoing = collectProtectedOutgoingPaths(dir, spec);
	if (staged.length === 0 && outgoing.length === 0) return;

	const lines = [
		"Refused to sync: protected local or private paths would be committed or pushed to the shared hub. Local files were preserved and nothing was pushed.",
	];
	if (staged.length > 0) {
		lines.push(`Staged in git index: ${staged.join(", ")}`);
		lines.push(`Recovery (unstage without deleting local files): git -C ${dir} reset HEAD -- ${staged.join(" ")}`);
	}
	if (outgoing.length > 0) {
		lines.push(`Present in outgoing local commits: ${outgoing.join(", ")}`);
		lines.push(
			`Recovery (keep local files, rewrite unpublished commits before retrying sync): git -C ${dir} reset --soft origin/main && git -C ${dir} reset HEAD -- ${outgoing.join(" ")}`,
		);
	}
	throw new Error(lines.join("\n"));
}

/**
 * Share the user's work with the hub: commit their local activity/output/
 * tasks changes, pull the office's, push. Conflicts stop before the push
 * with a plain report (per-user activity files make them rare by design).
 * `shared: true` stages the shared layer (entity.md, policy.yaml, capabilities/,
 * skills/, office/, admin/, kb/, workflows/, pack updates) while explicitly
 * excluding SHARED_SYNC_EXCLUDED_PATHS in addition to the hub .gitignore.
 */
/**
 * Resolve an in-flight merge's unmerged paths SEMANTICALLY — git's textual
 * merge must never decide office state:
 *   - `system/tasks/*.yaml`: the hub wins. A conflict here means two machines
 *     raced the same transition (e.g. both picked up one backlog card); the
 *     losing write is dropped and named, and the loser reruns their move
 *     against the real state.
 *   - `system/activity/*.jsonl`: append-only logs — union of both sides.
 *   - anything else: left unresolved (the caller refuses to continue).
 * Returns the paths it could not resolve, plus a note per dropped task write.
 */
function resolveMergeSemantically(dir: string): { unresolved: string[]; notes: string[] } {
	const unresolved: string[] = [];
	const notes: string[] = [];
	const entries = git(dir, "diff", "--name-only", "--diff-filter=U").stdout.split("\n").filter(Boolean);
	for (const path of entries) {
		if (/^system\/tasks\/.*\.ya?ml$/.test(path)) {
			// --theirs = the hub's version (we merge origin/main into local).
			if (git(dir, "checkout", "--theirs", "--", path).ok && git(dir, "add", "--", path).ok) {
				notes.push(
					`${path}: two machines raced this task — the hub's version won; rerun your move if still needed.`,
				);
			} else {
				unresolved.push(path);
			}
		} else if (/^system\/activity\/.*\.jsonl$/.test(path)) {
			const ours = git(dir, "show", `:2:${path}`).stdout;
			const theirs = git(dir, "show", `:3:${path}`).stdout;
			const seen = new Set<string>();
			const union = [...theirs.split("\n"), ...ours.split("\n")].filter((line) => {
				if (line === "" || seen.has(line)) return false;
				seen.add(line);
				return true;
			});
			writeFileSync(join(dir, path), `${union.join("\n")}\n`);
			if (git(dir, "add", "--", path).ok) {
				notes.push(`${path}: merged both sides of the activity log (append-only union).`);
			} else {
				unresolved.push(path);
			}
		} else {
			unresolved.push(path);
		}
	}
	return { unresolved, notes };
}

/** True while a merge from a previously conflicted pull is still open. */
function mergeInProgress(dir: string): boolean {
	return existsSync(join(dir, ".git", "MERGE_HEAD"));
}

/**
 * Stage working-tree changes under `scopes` while unconditionally skipping
 * protected paths. Uses `git status --porcelain=v1 -z -uall` instead of
 * `:(exclude)` pathspecs because `git add` errors when an explicit exclude
 * pathspec names a file that `.gitignore` also ignores.
 */
function stageSyncPaths(dir: string, scopes: readonly string[], spec: ProtectedSyncSpec): void {
	const status = spawn.sync("git", ["status", "--porcelain=v1", "-z", "-uall", "--", ...scopes], {
		cwd: dir,
		encoding: "utf8",
	});
	if (status.status !== 0) {
		throw new Error(`git status failed:\n${(status.stderr || status.stdout || "").toString().trim()}`);
	}
	const tokens = (status.stdout ?? "").toString().split("\0");
	const toStage: string[] = [];
	for (let i = 0; i < tokens.length; i++) {
		const record = tokens[i];
		if (!record) continue;
		const xy = record.slice(0, 2);
		const relPath = record.slice(3);
		if (xy[0] === "R" || xy[0] === "C") i += 1;
		if (isProtectedSyncPath(relPath, spec)) continue;
		if (xy[1] !== " " || xy === "??") {
			toStage.push(relPath);
		}
	}
	if (toStage.length === 0) return;
	const add = spawn.sync("git", ["add", "-A", "--pathspec-from-file=-", "--pathspec-file-nul"], {
		cwd: dir,
		input: `${toStage.join("\0")}\0`,
		encoding: "utf8",
	});
	if (add.status !== 0) {
		throw new Error(`git add -A failed:\n${(add.stderr || add.stdout || "").toString().trim()}`);
	}
}

export function syncRepo(dir: string, options?: { shared?: boolean }): SyncResult {
	if (!existsSync(join(dir, ".git"))) {
		throw new Error(`${dir} is not a synced layer — run \`opendmo employee create\` first.`);
	}
	const protectedSpec = resolveProtectedSyncSpec(dir);
	assertNoProtectedPathsInIndexOrOutgoing(dir, protectedSpec);

	const result: SyncResult = { committed: false, pulled: false, pushed: false };

	// A previous sync stopped on a conflict and the merge is still open:
	// resolve it semantically NOW. Blindly staging would commit git's
	// conflict markers into task files and push unparseable yaml office-wide.
	if (mergeInProgress(dir)) {
		const { unresolved, notes } = resolveMergeSemantically(dir);
		if (unresolved.length > 0) {
			result.conflict = `unresolved merge in ${unresolved.join(", ")} — resolve by hand (keep ONE side, no <<<<<<< markers), git add the file(s), then rerun opendmo office sync.`;
			return result;
		}
		assertNoProtectedPathsInIndexOrOutgoing(dir, protectedSpec);
		const user = existsSync(join(dir, "me.md")) ? loadMe(dir).me.name : "unknown";
		gitOrThrow(dir, "commit", "--no-edit", "-m", `sync: ${user} merge ${new Date().toISOString()}`);
		for (const note of notes) console.error(note);
	}

	mkdirSync(join(dir, "system", "activity"), { recursive: true });
	mkdirSync(join(dir, "system", "output"), { recursive: true });
	mkdirSync(join(dir, "system", "tasks"), { recursive: true });
	if (options?.shared) {
		stageSyncPaths(dir, sharedSyncScopes(dir, protectedSpec), protectedSpec);
	} else {
		stageSyncPaths(dir, ["system/activity", "system/output", "system/tasks"], protectedSpec);
	}
	assertNoProtectedPathsInIndexOrOutgoing(dir, protectedSpec);
	const staged = git(dir, "diff", "--cached", "--quiet");
	if (!staged.ok) {
		const user = existsSync(join(dir, "me.md")) ? loadMe(dir).me.name : "unknown";
		gitOrThrow(dir, "commit", "-m", `sync: ${user} ${new Date().toISOString()}`);
		result.committed = true;
	}

	let pull = git(dir, "pull", "--no-rebase", "origin", "main");
	if (!pull.ok && mergeInProgress(dir)) {
		// The pull conflicted — resolve semantically and finish the merge in
		// THIS run instead of stranding the user mid-merge.
		const { unresolved, notes } = resolveMergeSemantically(dir);
		if (unresolved.length > 0) {
			result.conflict = `unresolved merge in ${unresolved.join(", ")} — resolve by hand (keep ONE side, no <<<<<<< markers), git add the file(s), then rerun opendmo office sync.`;
			return result;
		}
		assertNoProtectedPathsInIndexOrOutgoing(dir, protectedSpec);
		const user = existsSync(join(dir, "me.md")) ? loadMe(dir).me.name : "unknown";
		const commit = git(dir, "commit", "--no-edit", "-m", `sync: ${user} merge ${new Date().toISOString()}`);
		for (const note of notes) console.error(note);
		if (commit.ok) pull = { ...pull, ok: true };
	}
	if (!pull.ok) {
		// No merge in progress, so the pull never got as far as merging:
		// the hub itself was unreachable. Nothing is lost — just unpublished.
		result.offline = true;
		result.conflict = pull.stderr || pull.stdout;
		return result;
	}
	result.pulled = true;

	// Integrate merge-pulled entries into the local derived index (SPEC §7.2).
	rebuildIndex(dir);

	assertNoProtectedPathsInIndexOrOutgoing(dir, protectedSpec);
	let push = git(dir, "push", "origin", "main");
	if (!push.ok) {
		// Lost the pull→push race to a colleague: integrate their commits and retry once.
		let repull = git(dir, "pull", "--no-rebase", "origin", "main");
		if (!repull.ok && mergeInProgress(dir)) {
			const { unresolved, notes } = resolveMergeSemantically(dir);
			if (unresolved.length > 0) {
				result.conflict = `unresolved merge in ${unresolved.join(", ")} — resolve by hand (keep ONE side, no <<<<<<< markers), git add the file(s), then rerun opendmo office sync.`;
				return result;
			}
			assertNoProtectedPathsInIndexOrOutgoing(dir, protectedSpec);
			const user = existsSync(join(dir, "me.md")) ? loadMe(dir).me.name : "unknown";
			const commit = git(dir, "commit", "--no-edit", "-m", `sync: ${user} merge ${new Date().toISOString()}`);
			for (const note of notes) console.error(note);
			if (commit.ok) repull = { ...repull, ok: true };
		}
		if (!repull.ok) {
			result.offline = true;
			result.conflict = repull.stderr || repull.stdout;
			return result;
		}
		rebuildIndex(dir);
		assertNoProtectedPathsInIndexOrOutgoing(dir, protectedSpec);
		push = git(dir, "push", "origin", "main");
		if (!push.ok) {
			result.busy = true;
			result.conflict = `The hub is busy (another sync landed first). Run \`opendmo office sync\` again.`;
			return result;
		}
	}
	result.pushed = true;
	return result;
}

// ---------------------------------------------------------------------------
// opendmo doctor
// ---------------------------------------------------------------------------

// DoctorCheck (with the optional `warn` advisory flag) is defined by doctor.ts,
// which owns the office-content half of the checks. Re-exported for callers.
export type { DoctorCheck };

/**
 * Verify the machine can actually work in the office: git present, layer
 * joined, hub reachable (through the layer's own core.sshCommand), LLM
 * endpoint answering, office profile filled (no FILL-ME skeletons), hub
 * content current vs the bundled packs. Pure data out — the CLI wrapper
 * renders and sets the exit code.
 */
export async function runDoctor(dir: string, options?: { packsDir?: string }): Promise<DoctorCheck[]> {
	const checks: DoctorCheck[] = [];

	const gitVersion = spawn.sync("git", ["--version"], { encoding: "utf8" });
	checks.push(
		gitVersion.status === 0
			? { name: "git", ok: true, detail: (gitVersion.stdout ?? "").toString().trim() }
			: { name: "git", ok: false, detail: gitInstallHint() },
	);

	const joined = existsSync(join(dir, "me.md")) && existsSync(join(dir, "config.yaml"));
	checks.push(
		joined
			? { name: "office", ok: true, detail: `joined (${dir})` }
			: { name: "office", ok: false, detail: `no office at ${dir} — run: opendmo employee create` },
	);

	if (!joined) {
		checks.push({ name: "hub", ok: false, detail: "skipped — no office joined" });
		checks.push({ name: "llm", ok: false, detail: "skipped — no office joined" });
		checks.push({ name: "skeletons", ok: false, detail: "skipped — no office joined" });
		checks.push({ name: "content", ok: false, detail: "skipped — no office joined" });
	} else {
		const lsRemote = git(dir, "ls-remote", "origin", "main");
		checks.push(
			lsRemote.ok
				? { name: "hub", ok: true, detail: "reachable" }
				: { name: "hub", ok: false, detail: `unreachable — ${lsRemote.stderr.split("\n")[0] || "git error"}` },
		);

		try {
			// The doctor probes the RESOLVED config — the same order every
			// session uses: personal override > system/llm.yaml > defaults.
			const llm = resolveLlm(dir);
			const endpoint = llm.endpoint.replace(/\/$/, "");
			const model: string | undefined = llm.model;
			const apiKey = resolveEnvRef(llm.api_key) ?? "ollama";
			const controller = new AbortController();
			const timer = setTimeout(() => controller.abort(), 3000);
			try {
				const response = await fetch(`${endpoint}/models`, {
					headers: { Authorization: `Bearer ${apiKey}` },
					signal: controller.signal,
				});
				if (!response.ok) {
					checks.push({ name: "llm", ok: false, detail: `${endpoint} answered HTTP ${response.status}` });
				} else {
					let modelListed = false;
					try {
						const body = (await response.json()) as { data?: Array<{ id?: string }> };
						modelListed = !!model && !!body.data?.some((entry) => entry.id === model);
					} catch {
						// Non-JSON body — the endpoint answered, which is what this check verifies.
					}
					checks.push({
						name: "llm",
						ok: true,
						detail: modelListed
							? `${endpoint} — model ${model} available`
							: `${endpoint} answering${model ? ` (model ${model} not in /models — cloud-proxied models often aren't listed)` : ""}`,
					});
				}
			} finally {
				clearTimeout(timer);
			}
		} catch (error) {
			const aborted = error instanceof Error && error.name === "AbortError";
			checks.push({
				name: "llm",
				ok: false,
				detail: `unreachable — ${aborted ? "timed out after 3s" : error instanceof Error ? error.message : String(error)}`,
			});
		}

		checks.push(skeletonsCheck(dir), packSkewCheck(dir, options?.packsDir));

		// Office-graph content checks (referential, tasks, wip, refs).
		// Adds nothing on a still-skeleton office; never throws.
		checks.push(...officeContentChecks(dir));
	}

	checks.push({ name: "opendmo", ok: true, detail: `version ${VERSION}` });
	return checks;
}

/**
 * Office profile filled? FILL-ME skeletons are the admin's setup TODO list,
 * not breakage — a fresh pack-seeded office is SUPPOSED to have them, so this
 * is a warning (exit 0), never a failure.
 */
function skeletonsCheck(dir: string): DoctorCheck {
	try {
		const flagged = scanSkeletons(dir);
		return flagged.length === 0
			? { name: "skeletons", ok: true, detail: "office profile filled" }
			: {
					name: "skeletons",
					ok: false,
					warn: true,
					detail: `${flagged.length} FILL-ME file${flagged.length === 1 ? "" : "s"} remain — your setup TODO (edit on the hub, then office sync --shared): ${flagged.slice(0, 5).join(", ")}${flagged.length > 5 ? ` +${flagged.length - 5} more` : ""}`,
				};
	} catch (error) {
		return { name: "skeletons", ok: false, detail: error instanceof Error ? error.message : String(error) };
	}
}

/** Hub content current vs the bundled packs? */
function packSkewCheck(dir: string, packsDir?: string): DoctorCheck {
	try {
		const manifest = loadHubManifest(dir);
		if (!manifest) {
			return {
				name: "content",
				ok: false,
				detail: "no hub-manifest.yaml — the hub predates the pack layout; re-provision it",
			};
		}
		const skew = discoverPacks(packsDir ?? resolvePacksDir())
			.filter((pack) => {
				const installed = manifest.packs[pack.manifest.name];
				return installed !== undefined && installed.version !== pack.manifest.version;
			})
			.map(
				(pack) =>
					`${pack.manifest.name} bundled ${pack.manifest.version}, hub ${manifest.packs[pack.manifest.name].version}`,
			);
		return skew.length === 0
			? { name: "content", ok: true, detail: "hub content matches the bundled packs" }
			: {
					name: "content",
					ok: false,
					detail: `version skew — run \`opendmo hub update-packs\`: ${skew.join("; ")}`,
				};
	} catch (error) {
		return { name: "content", ok: false, detail: error instanceof Error ? error.message : String(error) };
	}
}

/**
 * Doctor for an office CONTENT directory (a hub working tree or any office
 * checkout) — no joined ~/.open-dmo needed. Runs the three dir-scoped groups
 * (skeletons, pack skew, office-graph content) and skips the machine checks
 * (join, hub reachability, llm). This is how a hub admin validates edits in
 * place: `opendmo hub doctor`.
 */
export function runOfficeDoctor(dir: string, options?: { packsDir?: string }): DoctorCheck[] {
	const checks: DoctorCheck[] = [skeletonsCheck(dir), packSkewCheck(dir, options?.packsDir)];
	checks.push(...officeContentChecks(dir));
	checks.push({ name: "opendmo", ok: true, detail: `version ${VERSION}` });
	return checks;
}

// ---------------------------------------------------------------------------
// the hub admin surface (`opendmo hub show|board|employees|join-file` and the
// bare-`opendmo` banner on the hub machine)
// ---------------------------------------------------------------------------

/** The verbs' shared gate: a real hub or a teaching error, then the role gate. */
function requireHub(dir?: string): HubPresence {
	const hub = hubPresence(dir);
	if (!hub) {
		throw new Error(`no hub at ${dir ?? join(homedir(), "opendmo-hub")} — run: opendmo hub create`);
	}
	// Only the machine's OWN hub is role-gated — an explicit dir is arbitrary-
	// checkout inspection (same posture as `hub doctor <dir>`). The CLI gate is
	// a courtesy rail, not security: whoever holds the account holds the files.
	if (dir === undefined) {
		requireHubAdmin(hub);
	}
	return hub;
}

/** The unfilled-skeleton loader error — the ONLY composition failure the admin gates treat as bootstrap. */
function isSkeletonError(error: unknown): boolean {
	return error instanceof Error && error.message.includes("unfilled skeleton");
}

/**
 * Level 3 admin gate: admin is an ORG role, not machine ownership. The
 * opendmo-administration department is the admin staff — `opendmo hub create`
 * seeds its roster, and membership is read from employees.yaml, never
 * configured anywhere else. Unjoined (or a FILL-ME skeleton office, or an
 * admin department nobody is homed in yet) stays bootstrap admin: someone has
 * to seed the admins before the roster can gate anyone. Any OTHER composition
 * failure propagates — a broken office must not fail open.
 *
 * Two surfaces share the rule: "commands" (the `opendmo hub ...` verbs) and
 * "work" (opening the TUI on the hub machine — re-checked EVERY startup, so a
 * bootstrap-era join does not outlive the seeding of real admins). A layer
 * joined to a DIFFERENT office is refused admin commands but may still work
 * here (explicit --join from the hub box is documented).
 */
export function requireHubAdmin(hub: HubPresence, surface: "commands" | "work" = "commands"): void {
	if (!officeJoined()) return;
	// The joined layer must belong to THIS hub: a layer joined to a different
	// office (explicit --join) must not have its employee id read against the
	// local roster — same-string ids across offices are unrelated people.
	const layerDir = getOpendmoDir();
	const origin = git(layerDir, "remote", "get-url", "origin").stdout;
	let hubUrl: string | undefined;
	try {
		hubUrl = loadJoinFile(hub.joinFile).hub_url;
	} catch {
		// No readable join file — the filesystem-path match below still decides.
	}
	const sameHub =
		origin !== "" && (origin === hub.repoDir || resolve(origin) === resolve(hub.repoDir) || origin === hubUrl);
	if (!sameHub) {
		if (surface === "work") return;
		throw new Error(
			`this account is joined to a different office (origin ${origin || "unknown"}) — hub admin commands here belong to this hub's ${ADMIN_DEPARTMENT} staff (${hub.repoDir}).`,
		);
	}
	let office: Office;
	try {
		office = loadOffice(hub.repoDir);
	} catch (error) {
		if (isSkeletonError(error)) return; // FILL-ME office — no roster to consult yet
		throw error;
	}
	const hasAdmins = [...office.employees.keys()].some((id) => office.homeDepartment(id) === ADMIN_DEPARTMENT);
	// Nobody seeded into the admin department yet (hub create not finished, or
	// an office predating it) — still bootstrap, not a bypass.
	if (!hasAdmins) return;
	const me = loadMe(layerDir).me;
	const home = office.homeDepartment(me.employee_id);
	if (home === ADMIN_DEPARTMENT) return;
	const who = `you are joined as "${me.employee_id}"${home ? `, homed in ${home}` : ", who is not in this office's roster"}`;
	throw new Error(
		surface === "work"
			? `only ${ADMIN_DEPARTMENT} members work on the hub machine — ${who}. Employees join from their own machines: opendmo employee create.`
			: `hub admin commands belong to the ${ADMIN_DEPARTMENT} department — ${who}.`,
	);
}

/**
 * `opendmo hub show` and the bare-`opendmo` admin banner (main.ts). Broken
 * content never throws — the admin needs the status page MOST when something
 * is broken. `inspection` marks the explicit-dir form, which is ungated and
 * must not claim the org role.
 */
export function renderHubStatus(hub: HubPresence, options?: { inspection?: boolean }): string {
	const lines = [
		`${chalk.bold("Hub")}  ${tilde(hub.hubDir)}`,
		`     ${chalk.dim(options?.inspection ? "hub inspection (explicit dir)" : "this account is the office admin")}`,
		"",
	];
	const rows: KvRow[] = [];

	let joinFile: JoinFile | undefined;
	try {
		joinFile = loadJoinFile(hub.joinFile);
	} catch {
		// Missing or malformed — rendered as its own status row below.
	}
	if (joinFile) {
		if (joinFile.entity) rows.push({ label: "entity", value: chalk.bold(joinFile.entity) });
		rows.push({ label: "hub url", value: joinFile.hub_url });
		rows.push({
			label: "join file",
			value: tilde(hub.joinFile),
			notes: joinFile.ssh_key ? ["embeds the shared office key · treat it like a credential"] : undefined,
		});
	} else {
		rows.push({
			label: "join file",
			value: chalk.red(`missing or unreadable at ${tilde(hub.joinFile)}`),
			notes: ["rerun: opendmo hub create"],
		});
	}

	// The office LLM lives in the tree (system/llm.yaml); the join file's
	// block is only the bootstrap fallback for hubs predating it — and the
	// label must say which one is actually governing.
	try {
		const fromOffice = loadOfficeLlm(hub.repoDir)?.llm;
		const officeLlm = fromOffice ?? joinFile?.llm;
		rows.push(
			officeLlm
				? {
						label: "llm",
						value: `${officeLlm.endpoint} · ${officeLlm.model}`,
						notes: [fromOffice ? "system/llm.yaml" : "join file (bootstrap) · fill system/llm.yaml"],
					}
				: {
						label: "llm",
						value: chalk.yellow("not configured"),
						notes: ["fill system/llm.yaml on the hub and commit"],
					},
		);
	} catch (error) {
		rows.push({ label: "llm", value: chalk.yellow(error instanceof Error ? error.message : String(error)) });
	}

	try {
		const office = loadOffice(hub.repoDir);
		rows.push({
			label: "office",
			value: `${office.employees.size} employees · ${office.agents.size} agents · ${office.departments.size} departments · ${office.assets.size} assets`,
		});
	} catch (error) {
		// A fresh hub is SUPPOSED to fail composition (FILL-ME skeletons are the
		// admin's setup TODO) — advisory yellow, and the note teaches the fix.
		rows.push({
			label: "office",
			value: chalk.yellow("not composed yet"),
			notes: [error instanceof Error ? error.message : String(error)],
		});
	}

	const checks = runOfficeDoctor(hub.repoDir);
	const failed = checks.filter((check) => !check.ok && !check.warn).length;
	const warned = checks.filter((check) => !check.ok && check.warn).length;
	const summary = `${checks.filter((check) => check.ok).length} ok · ${warned} warning${warned === 1 ? "" : "s"} · ${failed} failed`;
	const colored = failed > 0 ? chalk.red(summary) : warned > 0 ? chalk.yellow(summary) : chalk.green(summary);
	rows.push({ label: "doctor", value: colored, notes: ["detail: opendmo hub doctor"] });

	lines.push(...kvLines(rows));
	lines.push("");
	lines.push(chalk.bold("Admin surface"));
	lines.push(`  ${cmd("opendmo hub <show|board|employees|join-file|doctor|update-packs>")}`);
	lines.push(chalk.bold("Work as an admin"));
	lines.push(`  run ${cmd("opendmo")} and badge in with your employee id`);
	lines.push(`  ${chalk.dim(`(${ADMIN_DEPARTMENT} members only)`)}`);
	return lines.join("\n");
}

/** `opendmo hub employees` — the whole roster, straight off the hub tree. */
export function renderHubEmployees(repoDir: string): string {
	const office = loadOffice(repoDir);
	const rows = [...office.employees.values()].sort((a, b) => a.id.localeCompare(b.id));
	if (rows.length === 0) {
		return "No employees yet — fill departments/*/employees.yaml on the hub.";
	}
	const idWidth = Math.max(...rows.map((e) => e.id.length));
	const nameWidth = Math.max(...rows.map((e) => e.name.length));
	const titleWidth = Math.max(...rows.map((e) => (e.title ?? "").length));
	const lines = [`Employees (${rows.length}) — departments/*/employees.yaml:`];
	for (const employee of rows) {
		const agents = office.agentsByEmployee(employee.id).length;
		lines.push(
			// String(): typebox's mapped-literal union types `authority` as never.
			`  ${employee.id.padEnd(idWidth)}  ${employee.name.padEnd(nameWidth)}  ${(employee.title ?? "").padEnd(titleWidth)}  ${String(employee.authority).padEnd(7)}  ${office.homeDepartment(employee.id) ?? "?"}  ${agents} agent${agents === 1 ? "" : "s"}`,
		);
	}
	return lines.join("\n");
}

/** `opendmo hub join-file` — where it is and what it carries (key never printed). */
export function renderHubJoinFile(hub: HubPresence): string {
	const joinFile = loadJoinFile(hub.joinFile);
	const rows: KvRow[] = [];
	if (joinFile.entity) rows.push({ label: "entity", value: chalk.bold(joinFile.entity) });
	rows.push({ label: "hub url", value: joinFile.hub_url });
	if (joinFile.llm) {
		rows.push({
			label: "llm",
			value: `${joinFile.llm.endpoint} · ${joinFile.llm.model}`,
			notes: ["bootstrap fallback · a filled system/llm.yaml wins"],
		});
		rows.push(
			joinFile.llm.api_key
				? joinFile.llm.api_key.startsWith("env://")
					? {
							label: "api key",
							value: joinFile.llm.api_key,
							notes: ["resolved from each machine's environment"],
						}
					: { label: "api key", value: "embedded" }
				: { label: "api key", value: "none" },
		);
	} else {
		rows.push({ label: "llm", value: "none", notes: ["the office LLM rides system/llm.yaml (synced)"] });
	}
	rows.push(
		joinFile.ssh_key
			? {
					label: "office key",
					value: `embedded · shared, git-only ${chalk.yellow("· treat this file like a credential")}`,
				}
			: {
					label: "office key",
					value: "none",
					notes: ["employees use their own git/ssh access to this machine"],
				},
	);
	return [
		`${chalk.bold("Join file")}  ${tilde(hub.joinFile)}`,
		"",
		...kvLines(rows),
		"",
		`Send it to each employee; they run: ${cmd("opendmo employee create")}`,
	].join("\n");
}

// ---------------------------------------------------------------------------
// the join flow (employee create / a discovered office-join.yaml)
// ---------------------------------------------------------------------------

export interface JoinOfficeOptions {
	/** Bootstrap-only: used when the office has no roster yet (FILL-ME skeleton). A composed roster always wins. */
	name?: string;
	employee?: string;
	/** Target layer dir; defaults to ~/.open-dmo. */
	dir?: string;
	packsDir?: string;
	/**
	 * The hub lives on THIS machine (level 3 self-join): the layer syncs over
	 * the filesystem path — no office key on disk, no ssh loop to ourselves.
	 * The join file still supplies the office LLM and entity.
	 */
	localHub?: HubPresence;
}

/** What a join resolved the typed employee id to — callers print the welcome. */
export interface JoinedIdentity {
	dir: string;
	employeeId: string;
	name: string;
	title?: string;
	homeDepartment?: string;
}

/**
 * The roster is the identity authority: the typed id must name an existing
 * seat, and name/email/title come FROM that row, never from a prompt — you
 * claim a seat, you don't describe yourself. Only a FILL-ME skeleton office
 * (a hub before its first roster commit) has no rows to consult; the caller
 * falls back to a name prompt there. On the hub machine (localHub) the seat
 * must also be in the admin department: only opendmo-administration works ON
 * the hub box — everyone else joins from their own machine. An unseeded
 * admin department stays bootstrap (same rule as requireHubAdmin).
 */
function resolveSeat(dir: string, employeeId: string, localHub?: HubPresence): { seat?: Employee; home?: string } {
	let office: Office | undefined;
	try {
		office = loadOffice(dir);
	} catch (error) {
		if (!isSkeletonError(error)) throw error;
	}
	if (office === undefined) return {};
	const hasAdmins = [...office.employees.keys()].some((id) => office.homeDepartment(id) === ADMIN_DEPARTMENT);
	const seat = office.employees.get(employeeId);
	if (!seat) {
		// On a gated hub, "add yourself to any department" would only run into
		// the admins-only refusal below — point straight at the admin roster.
		throw new Error(
			localHub
				? hasAdmins
					? `employee "${employeeId}" is not in this office's roster — hub admins live in departments/${ADMIN_DEPARTMENT}/employees.yaml on the hub (${localHub.repoDir}); add yourself there, commit, then rejoin.`
					: `employee "${employeeId}" is not in this office's roster — add yourself to departments/<d>/employees.yaml on the hub (${localHub.repoDir}), commit, then rejoin.`
				: `employee "${employeeId}" is not in this office's roster — ask a hub admin to add you to departments/<d>/employees.yaml on the hub, then rejoin.`,
		);
	}
	const home = office.homeDepartment(employeeId);
	if (localHub && hasAdmins && home !== ADMIN_DEPARTMENT) {
		throw new Error(
			`only ${ADMIN_DEPARTMENT} members work on the hub machine — "${employeeId}" is homed in ${home ?? "no department"}. Employees join from their own machines: opendmo employee create.`,
		);
	}
	return { seat, home };
}

/**
 * A rejoin must not claim one seat and keep working as another: me.md is
 * idempotent (never overwritten), so a DIFFERENT typed id would be welcomed
 * as the new person while the layer keeps acting as the old one. Refuse the
 * mismatch before anything touches the layer; same-id rejoins (key rotation,
 * endpoint change) pass.
 */
function assertSeatUnchanged(dir: string, employeeId: string): void {
	if (!existsSync(join(dir, "me.md"))) return;
	const existing = loadMe(dir).me.employee_id;
	if (existing !== employeeId) {
		throw new Error(
			`this machine is already joined as "${existing}" — rejoin with the same id, or remove ${join(dir, "me.md")} to claim a different seat.`,
		);
	}
}

/**
 * The whole join sequence from the one file the manager sent: office key on
 * disk (when the join file carries one — keyless files ride the machine's
 * own git access), hub probed, seeded when this is the office's very first
 * join, shared layer synced, the typed employee id resolved against the
 * synced roster (identity comes from the seat, not from prompts), personal
 * layer written with the office's LLM endpoint. Prompts for a missing
 * employee id on a TTY. Callers (CLI flag, TUI first-run offer) stay
 * one-liners.
 */
export async function joinOffice(joinFilePath: string, options?: JoinOfficeOptions): Promise<JoinedIdentity> {
	const joinFile = loadJoinFile(joinFilePath);
	const dir = options?.dir ?? getOpendmoDir();
	const remote = options?.localHub ? options.localHub.repoDir : joinFile.hub_url;

	// Self-join refuses a dirty hub tree UP FRONT: the layer clones committed
	// main, so uncommitted roster edits would pass the working-tree validation
	// below and still be missing from the joined layer.
	if (options?.localHub) {
		const dirty = git(options.localHub.repoDir, "status", "--porcelain").stdout;
		if (dirty !== "") {
			throw new Error(
				`the hub office at ${options.localHub.repoDir} has uncommitted edits — employees join the COMMITTED office. Commit first: cd ${options.localHub.repoDir} && git add -A && git commit`,
			);
		}
	}

	mkdirSync(dir, { recursive: true });
	const keyPath = join(dir, "office_key");
	const hasEmbeddedKey = Boolean(joinFile.ssh_key && !options?.localHub);
	let tempKeyDir: string | undefined;
	let candidateSshCommand: string | undefined;
	if (hasEmbeddedKey && joinFile.ssh_key) {
		// Stage the incoming key in a temporary file until remote reachability,
		// unpublished-commit checks, and seat validation all pass so a failed
		// rejoin never clobbers the working office_key or git config.
		tempKeyDir = mkdtempSync(join(tmpdir(), "opendmo-join-key-"));
		const tempKeyPath = join(tempKeyDir, "office_key");
		writeFileSync(tempKeyPath, joinFile.ssh_key.endsWith("\n") ? joinFile.ssh_key : `${joinFile.ssh_key}\n`, {
			mode: 0o600,
		});
		restrictKeyToOwner(tempKeyPath);
		candidateSshCommand = officeSshCommand(tempKeyPath);
	}

	try {
		const probeRemote = () =>
			spawn.sync("git", ["ls-remote", remote, "main"], {
				encoding: "utf8",
				env: candidateSshCommand ? { ...process.env, GIT_SSH_COMMAND: candidateSshCommand } : process.env,
			});

		const probe = probeRemote();
		if (probe.status !== 0) {
			const keylessHint =
				joinFile.ssh_key || options?.localHub
					? ""
					: "\n(this join file embeds no office key — the hub must accept this machine's own git access, or ask the admin for a join file made with --shared-key)";
			throw new Error(
				`cannot reach the hub at ${remote}:\n${(probe.stderr ?? "").toString().trim() || "unknown git error"}${keylessHint}`,
			);
		}
		if (!(probe.stdout ?? "").toString().trim()) {
			step("Hub is empty · seeding it from the bundled office skeleton (first join)");
			try {
				initHub(remote, { sshCommand: candidateSshCommand, packsDir: options?.packsDir });
			} catch (error) {
				// A colleague seeded the same empty hub concurrently and won the push.
				// If main exists now, this is a normal join; only a still-empty hub is an error.
				const reprobe = probeRemote();
				if (!(reprobe.stdout ?? "").toString().trim()) throw error;
			}
		}

		// Identity is CLAIMED, not described: the only thing you type is your
		// employee id; name, email, and home department come from the roster.
		const flagValues = new Map<string, string>();
		if (options?.employee) flagValues.set("employee", options.employee);
		const employeeId = (await requireField(flagValues, "employee", "Employee id")).trim();
		assertSeatUnchanged(dir, employeeId);

		// Snapshot prior git config and HEAD so a sync or post-sync validation failure
		// (conflicting local edits, unknown seat, non-admin on hub) restores the working layer cleanly.
		const hadGit = existsSync(join(dir, ".git"));
		const prevOrigin = hadGit ? git(dir, "remote", "get-url", "origin") : undefined;
		const prevSshCommand = hadGit ? git(dir, "config", "--local", "--get", "core.sshCommand") : undefined;
		const prevHead = hadGit ? git(dir, "rev-parse", "--verify", "--quiet", "HEAD") : undefined;

		let seat: Employee | undefined;
		let home: string | undefined;
		let name: string;
		try {
			syncSharedLayer({ remote, dir, sshCommand: candidateSshCommand });
			const resolved = resolveSeat(dir, employeeId, options?.localHub);
			seat = resolved.seat;
			home = resolved.home;
			// Only a FILL-ME skeleton office (no roster yet) falls back to a typed name.
			const nameFlags = new Map<string, string>();
			if (options?.name) nameFlags.set("name", options.name);
			name =
				seat?.name ??
				(await requireField(nameFlags, "name", "Your name", { hint: "no roster yet · bootstrap join" }));
		} catch (error) {
			if (hadGit) {
				if (prevOrigin?.ok) git(dir, "remote", "set-url", "origin", prevOrigin.stdout);
				if (prevSshCommand?.ok) git(dir, "config", "core.sshCommand", prevSshCommand.stdout);
				else git(dir, "config", "--unset", "core.sshCommand");
				if (prevHead?.ok && git(dir, "rev-parse", "--verify", "--quiet", "HEAD").stdout !== prevHead.stdout) {
					git(dir, "checkout", "-B", "main", prevHead.stdout);
				}
			}
			throw error;
		}

		// Commit the key transition only after probe, sync, and seat validation succeeded.
		if (hasEmbeddedKey && joinFile.ssh_key) {
			writeFileSync(keyPath, joinFile.ssh_key.endsWith("\n") ? joinFile.ssh_key : `${joinFile.ssh_key}\n`, {
				mode: 0o600,
			});
			// writeFileSync's mode is ignored when the file already exists, and is a
			// no-op on Windows — restrict explicitly on every platform.
			restrictKeyToOwner(keyPath);
			gitOrThrow(dir, "config", "core.sshCommand", officeSshCommand(keyPath));
		} else if (existsSync(keyPath)) {
			// A keyless (or local) rejoin over a layer that previously joined WITH a
			// key must not keep the old shared key on disk.
			rmSync(keyPath);
		}

		const config = defaultConfig(remote);
		// The office name rides along for display (the welcome banner) until the
		// admin fills entity.md — the synced name wins once it exists.
		if (joinFile.entity) config.entity = joinFile.entity;
		// The office LLM lives in the synced tree (system/llm.yaml) — the personal
		// config stays llm-free so office edits propagate without a rejoin. The
		// join file's block is kept as bootstrap_llm: the LOWEST-priority
		// fallback, used only while the office file is unfilled. Filling the
		// office file later WINS — unlike a personal `llm:` override, this can
		// never permanently shadow the office.
		if (joinFile.llm) {
			config.bootstrap_llm = {
				endpoint: joinFile.llm.endpoint,
				model: joinFile.llm.model,
				...(joinFile.llm.api_key ? { api_key: joinFile.llm.api_key } : {}),
			};
		}

		writePersonalLayer(dir, { name, employee_id: employeeId, email: seat?.email, language: "English" }, config);
		return { dir, employeeId, name, title: seat?.title, homeDepartment: home };
	} finally {
		if (tempKeyDir) {
			rmSync(tempKeyDir, { recursive: true, force: true });
		}
	}
}

// ---------------------------------------------------------------------------
// CLI wrapper
// ---------------------------------------------------------------------------

function parseFlags(args: string[]): Map<string, string> {
	const flags = new Map<string, string>();
	for (let i = 0; i < args.length; i++) {
		if (args[i].startsWith("--")) {
			const key = args[i].slice(2);
			const value = args[i + 1] && !args[i + 1].startsWith("--") ? args[++i] : "";
			flags.set(key, value);
		}
	}
	return flags;
}

async function requireField(
	flags: Map<string, string>,
	key: string,
	label: string,
	options?: AskOptions,
): Promise<string> {
	const fromFlag = flags.get(key);
	if (fromFlag) return fromFlag;
	if (!process.stdin.isTTY) {
		throw new Error(`Missing --${key} (required when not running interactively).`);
	}
	const answer = await askField(label, options);
	if (!answer) throw new Error(`--${key} is required.`);
	return answer;
}

/**
 * Join-source resolution for `employee create` (cli-redesign decision 2):
 * an explicit --join path wins, else office-join.yaml in the working dir,
 * else the manual flow (prompt for the hub URL and identity).
 */
export function resolveJoinSource(cwd: string, joinFlag?: string): { kind: "join"; path: string } | { kind: "manual" } {
	if (joinFlag) return { kind: "join", path: joinFlag };
	const discovered = join(cwd, "office-join.yaml");
	if (existsSync(discovered)) return { kind: "join", path: discovered };
	return { kind: "manual" };
}

/** One namespace per office noun; the verb is args[1] (cli-redesign decision 8). */
const NAMESPACES: Record<string, string> = {
	app: "open",
	hub: "create|show|board|employees|join-file|doctor|update-packs",
	employee: "create|doctor|switch|agents|ask|sign|log",
	office: "show|sync",
	board: "show|pending",
	task: "add|list|move|handoff",
};

// Retired commands are intercepted, never declined: a declined arg falls
// through to the engine, which treats it as MESSAGE TEXT and silently starts
// a chat session about "sync". One generic error, no aliases, no redirects.
const RETIRED_COMMANDS = new Set([
	"init",
	"sync",
	"pending",
	"switch",
	"agents",
	"ask",
	"sign",
	"log",
	"doctor",
	"queue",
	"dispatch",
]);

/**
 * The post-join greeting: a verdict line, then a labeled block with the
 * roster-derived identity. The launch row is suppressed (`launchHint:
 * false`) when the caller continues straight into the TUI, where "launch
 * opendmo" would be a lie.
 */
export function welcomeLine(joined: JoinedIdentity, entity?: string, options?: { launchHint?: boolean }): string {
	const seat = joined.title ? ` ${chalk.dim(`· ${joined.title}`)}` : "";
	const rows: KvRow[] = [];
	if (entity) rows.push({ label: "office", value: entity });
	if (joined.homeDepartment) rows.push({ label: "home", value: joined.homeDepartment });
	if (options?.launchHint !== false) rows.push({ label: "launch", value: cmd("opendmo") });
	return [`${chalk.green("✓")} Welcome, ${chalk.bold(joined.name)}${seat}`, ...kvLines(rows)].join("\n");
}

/** Returns true when args named an opendmo subcommand (handled here). */
export async function handleOpendmoCommand(args: string[]): Promise<boolean> {
	const command = args[0];
	if (!command) return false;
	if (RETIRED_COMMANDS.has(command)) {
		console.error(failLine(`unknown command: ${command} · office commands are namespaced; run: opendmo --help`));
		process.exitCode = 1;
		return true;
	}
	// hasOwn, not `in`: inherited names (constructor, toString, __proto__)
	// must fall through to the engine, not read as office namespaces.
	if (!Object.hasOwn(NAMESPACES, command)) {
		return false;
	}
	const verb = args[1];
	const usage = `Usage: opendmo ${command} <${NAMESPACES[command]}> …`;
	const flags = parseFlags(args.slice(1));
	// Board renders colorize only on a real terminal (NO_COLOR respected).
	const cliColor = () => process.stdout.isTTY === true && !process.env.NO_COLOR;
	const renderDoctorChecks = (checks: DoctorCheck[]) => {
		for (const check of checks) {
			const mark = check.ok ? chalk.green("✓") : check.warn ? chalk.yellow("!") : chalk.red("✗");
			console.log(`${mark} ${chalk.dim(check.name.padEnd(16))}${check.detail}`);
		}
		// Warnings (wip pressure, skeletons) are advisory — only a real
		// failure (!ok && !warn) sets a nonzero exit code.
		if (checks.some((check) => !check.ok && !check.warn)) {
			process.exitCode = 1;
		}
	};

	try {
		if (command === "app") {
			// `opendmo app` (and `opendmo app open`) launches the desktop app —
			// the payload ships CLI and app together, one install for both.
			if (verb !== undefined && verb !== "open") {
				console.error(failLine(usage));
				process.exitCode = 1;
				return true;
			}
			// The installer unpacks the app and writes `open-dmo-app`, a launch
			// script carrying the install-time policy (sandbox helper vs env
			// fallback) — prefer it. Raw AppImage paths remain for dev builds.
			const candidates = [
				process.env.OPENDMO_APP,
				join(dirname(process.execPath), "open-dmo-app"),
				join(homedir(), ".local", "share", "opendmo", "open-dmo-app"),
				join(dirname(process.execPath), "open-dmo.AppImage"),
				join(homedir(), ".local", "share", "opendmo", "open-dmo.AppImage"),
			].filter((candidate): candidate is string => typeof candidate === "string" && candidate.length > 0);
			const appTarget = candidates.find((candidate) => existsSync(candidate));
			if (!appTarget) {
				throw new Error(
					"the desktop app is not in this installation — reinstall with the office installer (it bundles CLI + app), or set OPENDMO_APP to an open-dmo AppImage.",
				);
			}
			// AppImages mount through libfuse2, which modern distros no longer
			// ship; without it a direct spawn dies silently after detach. The
			// linker cache lists every resolvable library, so its absence there
			// (or an unreadable cache) means self-extract on launch instead.
			let appArgs: string[] = [];
			if (appTarget.endsWith(".AppImage")) {
				let extractAndRun = true;
				try {
					extractAndRun = !readFileSync("/etc/ld.so.cache", "latin1").includes("libfuse.so.2");
				} catch {
					// keep the fallback — it works with or without libfuse2
				}
				if (extractAndRun) {
					appArgs = ["--appimage-extract-and-run"];
				}
			}
			const child = spawn(appTarget, appArgs, { detached: true, stdio: "ignore" });
			child.unref?.();
			ok(`opening the office app (${tilde(appTarget)})`);
			return true;
		}
		if (command === "employee") {
			if (verb === "create") {
				// A bare `--join` (no path) must fail loudly, not silently fall
				// into autodiscovery or the manual flow.
				if (flags.has("join") && !flags.get("join")) {
					throw new Error("--join requires a path. Usage: opendmo employee create [--join <office-join.yaml>]");
				}
				// The hub machine self-joins over the filesystem path (level 3):
				// no key, no ssh loop to ourselves. An explicit --join still wins
				// (joining a DIFFERENT office from the hub box stays possible).
				const localHub = flags.get("join") ? undefined : hubPresence();
				if (localHub) {
					if (!existsSync(localHub.joinFile)) {
						throw new Error(
							`this machine hosts the hub at ${localHub.hubDir} but has no office-join.yaml — rerun: opendmo hub create`,
						);
					}
					step(`Hub detected at ${tilde(localHub.hubDir)}`);
					note("joining your own office over the local path");
					const joined = await joinOffice(localHub.joinFile, {
						name: flags.get("name") || undefined,
						employee: flags.get("employee") || undefined,
						localHub,
					});
					console.log(welcomeLine(joined, loadJoinFile(localHub.joinFile).entity));
					return true;
				}
				const source = resolveJoinSource(process.cwd(), flags.get("join") || undefined);
				if (source.kind === "join") {
					const joined = await joinOffice(source.path, {
						name: flags.get("name") || undefined,
						employee: flags.get("employee") || undefined,
					});
					console.log(welcomeLine(joined, loadJoinFile(source.path).entity));
					return true;
				}
				// Manual flow: no join file found. The office-join.yaml a manager
				// sends is the short path; this one asks for the hub and your id.
				if (process.stdin.isTTY) {
					mast("opendmo employee create", "manual join · a manager's office-join.yaml skips these questions");
				} else {
					step("No office-join.yaml found here · manual join");
				}
				const remote = await requireField(flags, "remote", "Hub git remote", {
					hint: "e.g. git@dmo-hub.internal:open-dmo.git",
				});
				const employeeId = (await requireField(flags, "employee", "Employee id")).trim();
				assertSeatUnchanged(getOpendmoDir(), employeeId);
				const dir = syncSharedLayer({ remote });
				const { seat, home } = resolveSeat(dir, employeeId);
				// The manual flow never carries a key — a stale office_key from a
				// prior keyed join must not linger next to an ambient-auth layer
				// (joinOffice does the same on keyless rejoins).
				if (existsSync(join(dir, "office_key"))) {
					rmSync(join(dir, "office_key"));
				}
				const name =
					seat?.name ??
					(await requireField(flags, "name", "Your name", { hint: "no roster yet · bootstrap join" }));
				const me: Me = {
					name,
					employee_id: employeeId,
					// The roster row is the identity authority — a typed --email
					// only applies on a bootstrap join (no roster yet), like --name.
					email: seat ? seat.email : flags.get("email") || undefined,
					language: (flags.get("language") as Me["language"]) || "English",
				};
				writePersonalLayer(dir, me, defaultConfig(remote));
				console.log(welcomeLine({ dir, employeeId, name, title: seat?.title, homeDepartment: home }));
				note(`layer at ${tilde(dir)} · personal files + synced hub`);
				return true;
			}
			if (verb === "doctor") {
				renderDoctorChecks(await runDoctor(getOpendmoDir()));
				return true;
			}
			if (verb === "switch") {
				const dir = getOpendmoDir();
				const me = loadMe(dir).me;
				const { switchAgent, switchStatus } = await import("./commands.ts");
				const target = args[2] && !args[2].startsWith("--") ? args[2] : undefined;
				if (!target) {
					console.log(switchStatus(dir, me.employee_id, me.active_agent_id));
					return true;
				}
				const row = switchAgent(dir, me.employee_id, target);
				console.log(
					`Paired with ${row.id} — ${row.capability_id} in ${row.department_id}. (Persisted to me.md; launch the TUI to use it.)`,
				);
				return true;
			}
			if (verb === "agents") {
				const dir = getOpendmoDir();
				const me = loadMe(dir).me;
				const { loadOffice } = await import("./office.ts");
				const office = loadOffice(dir);
				const mine = office.agentsByEmployee(me.employee_id);
				console.log(`Your agents (computed from departments/*/agents.yaml, ✔ = active):`);
				for (const row of mine) {
					const active = me.active_agent_id === row.id ? "✔" : " ";
					console.log(`  ${active} ${row.id.padEnd(20)} ${row.capability_id.padEnd(40)} in ${row.department_id}`);
				}
				if (mine.length === 0) {
					console.log(`  (none — employee "${me.employee_id}" has no rows in any department agents.yaml)`);
				}
				return true;
			}
			if (verb === "ask") {
				// opendmo employee ask <agent> "<prompt>" [--model provider/model] — headless one-shot
				const agent = args[2];
				const prompt = args[3];
				if (!agent || !prompt || agent.startsWith("--")) {
					throw new Error('Usage: opendmo employee ask <agent> "<prompt>" [--model provider/model]');
				}
				const cliArgs = ["-p", prompt];
				const model = flags.get("model");
				if (model) cliArgs.unshift("--model", model);
				// Compiled binary IS the CLI — Node needs the script path, Bun's argv[1]
				// is a virtual $bunfs entrypoint the child would parse as a positional arg.
				const spawnArgs = isBunBinary ? cliArgs : [process.argv[1], ...cliArgs];
				const result = spawn.sync(process.execPath, spawnArgs, {
					stdio: "inherit",
					env: { ...process.env, OPENDMO_AGENT: agent },
				});
				process.exitCode = result.status ?? 1;
				return true;
			}
			if (verb === "sign") {
				const id = args[2];
				if (!id || id.startsWith("--")) throw new Error("Usage: opendmo employee sign <deliverable-id>");
				const dir = getOpendmoDir();
				const me = loadMe(dir).me;
				const { signDeliverable } = await import("./deliverables.ts");
				const { loadOffice } = await import("./office.ts");
				// P1 bridge: approver chains match capability ids (re-pointed in P2).
				const signerRoles = loadOffice(dir)
					.agentsByEmployee(me.employee_id)
					.map((row) => row.capability_id);
				const result = signDeliverable(dir, { deliverable: id, signedBy: me.name, signerRoles });
				console.log(
					`Signed ${id} v${result.version} as ${me.name}.${result.preservedEdit ? " Direct edit preserved as the signed version." : ""}`,
				);
				return true;
			}
			if (verb === "log") {
				// opendmo employee log <action> [--subject s] [--tags a,b] [--downstream role] …
				const action = args[2] && !args[2].startsWith("--") ? args[2] : undefined;
				if (!action)
					throw new Error("Usage: opendmo employee log <action> [--subject …] [--tags a,b] [--downstream role]");
				const dir = getOpendmoDir();
				const me = loadMe(dir).me;
				const entry: ActivityEntry = {
					ts: new Date().toISOString(),
					actor: me.name,
					action,
				};
				if (flags.get("subject")) entry.subject = flags.get("subject");
				if (flags.get("tags")) entry.tags = (flags.get("tags") as string).split(",").map((t) => t.trim());
				if (flags.get("downstream")) entry.downstream = [(flags.get("downstream") as string).trim()];
				if (flags.get("priority")) entry.priority = flags.get("priority");
				const ref = appendActivity(dir, entry);
				console.log(`Logged ${ref}`);
				return true;
			}
			throw new Error(usage);
		}

		if (command === "office") {
			if (verb === "show") {
				const { renderOffice } = await import("./commands.ts");
				console.log(renderOffice(getOpendmoDir()));
				return true;
			}
			if (verb === "sync") {
				const result = syncRepo(getOpendmoDir(), { shared: flags.has("shared") });
				if (result.busy) {
					// Contention, not a conflict: nothing to resolve, just go again.
					console.error(failLine(result.conflict ?? "The hub is busy. Run `opendmo office sync` again."));
					process.exitCode = 1;
				} else if (result.offline) {
					console.error(failLine(`Could not reach the hub:\n${result.conflict ?? ""}`));
					console.error(
						"Your work is committed locally — nothing is lost. It publishes on the next successful `opendmo office sync`.",
					);
					process.exitCode = 1;
				} else if (result.conflict) {
					console.error(failLine(`Sync stopped on a merge conflict:\n${result.conflict}`));
					console.error(`Resolve the conflict in ${getOpendmoDir()}, then run \`opendmo office sync\` again.`);
					process.exitCode = 1;
				} else {
					// The sync may have pulled a system/llm.yaml edit — re-render the
					// provider registry so the office's model change is live NOW. A
					// render failure here means the office pushed a BROKEN config:
					// fail the sync loudly instead of printing "Synced" over it.
					try {
						renderProviderConfig(getOpendmoDir());
					} catch (error) {
						console.error(
							chalk.red(
								`synced, but the office LLM config did not apply — running on the PREVIOUS one. ${error instanceof Error ? error.message : String(error)}`,
							),
						);
						process.exitCode = 1;
						return true;
					}
					const bits = [
						...(result.committed ? ["local work committed"] : []),
						`pulled from hub${result.pushed ? " and pushed" : ""}`,
					];
					ok(`Synced · ${bits.join(" · ")}`);
				}
				return true;
			}
			throw new Error(usage);
		}

		if (command === "board") {
			if (verb === "show") {
				const dir = getOpendmoDir();
				const { loadBoardDeps, renderBoardView } = await import("./board.ts");
				const filter = (flags.get("filter") || undefined) as Parameters<typeof renderBoardView>[2]["filter"];
				console.log(renderBoardView(loadBoardDeps(dir), loadMe(dir).me.employee_id, { filter, color: cliColor() }));
				return true;
			}
			if (verb === "pending") {
				const dir = getOpendmoDir();
				const { loadBoardDeps, renderPending } = await import("./board.ts");
				console.log(renderPending(loadBoardDeps(dir), loadMe(dir).me.employee_id, { color: cliColor() }));
				return true;
			}
			throw new Error(usage);
		}

		if (command === "task") {
			// The HUMAN task surface (decisions.md: tasks enter from agents OR
			// humans). Agents use the tasks.create/tasks.update tools instead.
			// Verb first: a bad verb must print the usage even on a machine
			// with no office joined (loadMe throws there).
			if (!verb || !["add", "list", "move", "handoff"].includes(verb)) {
				throw new Error(usage);
			}
			const dir = getOpendmoDir();
			const me = loadMe(dir).me;
			const tasks = await import("./tasks.ts");
			if (verb === "list") {
				const { loadBoardDeps, renderTaskList } = await import("./board.ts");
				console.log(renderTaskList(loadBoardDeps(dir)));
				return true;
			}
			if (verb === "add") {
				const title = flags.get("title");
				const employee = flags.get("employee");
				const department = flags.get("department");
				const capability = flags.get("capability");
				if (!title || !department || !capability) {
					throw new Error(
						'Usage: opendmo task add --title "..." [--employee <id>] --department <id> --capability <id> [--priority low|normal|high|urgent] [--due YYYY-MM-DD] (no --employee = the department backlog)',
					);
				}
				const task = tasks.createTask(dir, {
					title,
					ownerEmployeeId: employee,
					departmentId: department,
					capabilityId: capability,
					createdByEmployeeId: me.employee_id,
					idActor: me.name,
					ts: new Date().toISOString(),
					priority: flags.get("priority") as never,
					due: flags.get("due"),
				});
				const owner = task.owner_employee_id ?? `backlog:${task.department_id}`;
				console.log(`Created ${task.id} (${task.state}, owner ${owner}).`);
				return true;
			}
			if (verb === "move") {
				const id = args[2];
				const to = flags.get("to");
				if (!id || id.startsWith("--") || !to) {
					throw new Error("Usage: opendmo task move <id> --to <state> [--employee <new-owner>]");
				}
				// The HUMAN move surface. Route through commands.ts moveTask so it
				// behaves exactly like the TUI /move: human-gated moves pass (no
				// viaAgentTool) AND the actor's inferred agent is recorded on the
				// activity trail (section-9 "employee + inferred agent context").
				const { moveTask } = await import("./commands.ts");
				console.log(
					moveTask({ layerDir: dir, employeeId: me.employee_id, humanName: me.name }, id, to, {
						newOwnerEmployeeId: flags.get("employee"),
						newDepartmentId: flags.get("department"),
						newCapabilityId: flags.get("capability"),
					}),
				);
				return true;
			}
			if (verb === "handoff") {
				// The handoff mechanic from the non-interactive surface (the TUI has
				// /handoff): a NEW linked task owned by the target employee.
				const id = args[2];
				const employee = flags.get("employee");
				const department = flags.get("department");
				const capability = flags.get("capability");
				if (!id || id.startsWith("--") || !employee || !department || !capability) {
					throw new Error("Usage: opendmo task handoff <id> --employee <id> --department <id> --capability <id>");
				}
				const created = tasks.createHandoff(dir, {
					sourceTaskId: id,
					toEmployeeId: employee,
					departmentId: department,
					capabilityId: capability,
					actorEmployeeId: me.employee_id,
					actorHuman: me.name,
					idActor: me.name,
					ts: new Date().toISOString(),
				});
				console.log(`handoff ${id} → ${created.id} (owner ${employee}, ${department}/${capability}).`);
				return true;
			}
			throw new Error(usage);
		}
		if (command === "hub") {
			// The read verbs share one optional positional: the HUB folder
			// (default ~/opendmo-hub). `hub doctor`'s positional stays the office
			// CONTENT dir — it validates arbitrary checkouts, not just the hub.
			const hubDirArg = args[2] && !args[2].startsWith("--") ? resolve(args[2]) : undefined;
			if (verb === "show") {
				console.log(renderHubStatus(requireHub(hubDirArg), { inspection: hubDirArg !== undefined }));
				return true;
			}
			if (verb === "board") {
				console.log(renderTaskList(loadBoardDeps(requireHub(hubDirArg).repoDir)));
				return true;
			}
			if (verb === "employees") {
				console.log(renderHubEmployees(requireHub(hubDirArg).repoDir));
				return true;
			}
			if (verb === "join-file") {
				console.log(renderHubJoinFile(requireHub(hubDirArg)));
				return true;
			}
			if (verb === "doctor") {
				// The no-dir form targets the machine's own hub — role-gated like
				// the other own-hub verbs, and WALLED like them: without a hub
				// here, say so cleanly instead of leaking scandir ENOENTs from
				// the checks. An explicit dir stays open inspection.
				if (hubDirArg === undefined) {
					const own = requireHub();
					requireHubAdmin(own);
				}
				const officeDir = hubDirArg ?? join(homedir(), "opendmo-hub", "office");
				const checks = runOfficeDoctor(officeDir);
				renderDoctorChecks(checks);
				return true;
			}
			if (verb === "create") {
				if (isWindows) {
					throw new Error(
						"opendmo hub create is not available on Windows yet — use scripts/setup-hub.ps1 (the Windows hub flow is separate).",
					);
				}
				// A RERUN over an existing hub is an admin operation — it can
				// rotate or REVOKE the shared office key and rewrite the join
				// file. First-time creation stays open (bootstrap).
				const existing = hubPresence(flags.get("dir") || undefined);
				if (existing) {
					requireHubAdmin(existing);
				}
				// Environment checks live here, not in createHub, so tests
				// drive createHub against tmpdirs without a real sshd.
				const gitVersion = spawn.sync("git", ["--version"], { encoding: "utf8" });
				if (gitVersion.status !== 0) {
					throw new Error(`git is required. ${gitInstallHint()}`);
				}
				const sshd = spawn.sync("pgrep", ["-x", "sshd"], { encoding: "utf8" });
				if (sshd.status !== 0) {
					throw new Error(
						"no sshd running — employees reach the hub over ssh. Install/start it first: sudo apt install openssh-server",
					);
				}
				const sharedKey = flags.has("shared-key");
				if (sharedKey) {
					for (const tool of ["ssh-keygen", "git-shell"]) {
						const probe = spawn.sync("sh", ["-c", `command -v ${tool}`], { encoding: "utf8" });
						if (probe.status !== 0) {
							throw new Error(`${tool} is required for --shared-key (openssh/git packages).`);
						}
					}
				}
				// --admin-id/--admin-name travel as a pair and are validated BEFORE
				// the hub is created or its key rotated — a bad pair must not
				// half-run the setup.
				const adminIdFlag = (flags.get("admin-id") ?? "").trim();
				const adminNameFlag = (flags.get("admin-name") ?? "").trim();
				if (flags.has("admin-id") || flags.has("admin-name")) {
					if (!adminIdFlag || !adminNameFlag) {
						throw new Error("--admin-id and --admin-name go together and must be non-empty.");
					}
					// An unseeded hub has no roster to seed into — dropping the
					// typed admins with a warning would lose the intent silently.
					if (flags.has("no-seed")) {
						throw new Error(
							"--admin-id cannot be combined with --no-seed — the admin roster needs the seeded office.",
						);
					}
				}
				// The wizard reads as three phases: questions grouped under [n/3]
				// headers, then the work steps, then one report — a prompt never
				// interleaves with result lines again. Headers only print on a TTY
				// when the phase actually has a question to ask (flags skip them).
				const interactive = process.stdin.isTTY === true;
				if (interactive) {
					mast("opendmo hub create", "standing up the office hub on this machine");
				}
				if (interactive && !flags.get("entity")) phase("[1/3]", "Office");
				const entity = await requireField(flags, "entity", "Office name");
				if (interactive && (!flags.get("endpoint") || !flags.get("model") || !flags.has("api-key"))) {
					phase("[2/3]", "LLM");
				}
				const endpoint = await requireField(flags, "endpoint", "LLM endpoint", {
					hint: "e.g. http://llm.internal:11434/v1",
				});
				const model = await requireField(flags, "model", "Model id", { hint: "e.g. deepseek-v4-pro:cloud" });
				// The one credential the office needs. The interactive form used to
				// skip it, standing up hosted offices whose every model call 401ed.
				// Enter = keyless (local endpoints only). `env://VAR` is accepted —
				// the ref travels; each machine resolves its own env var at call time.
				let apiKey = (flags.get("api-key") ?? "").trim() || undefined;
				if (apiKey === undefined && !flags.has("api-key") && process.stdin.isTTY) {
					apiKey =
						(await askSecret("API key", {
							hint: "Enter = none (local endpoints) · env://VAR reads an env var",
						})) || undefined;
				}
				if (apiKey?.startsWith("env://")) {
					// Validate the reference NOW — a bad name written into the join
					// file would fail on every machine, at call time, silently.
					if (!ENV_REF_RE.test(apiKey)) {
						throw new Error(
							`"${apiKey}" is not a valid env reference — use env://VAR (letters, digits, underscores; not starting with a digit).`,
						);
					}
					if (resolveEnvRef(apiKey) === undefined) {
						warn(`${apiKey.slice("env://".length)} is not set in THIS machine's environment`);
						note("the reference still travels · every machine (this one included)");
						note("needs the variable set for model calls to work");
					}
				}
				if (!apiKey && /^https:\/\//i.test(endpoint)) {
					warn("no API key set · hosted endpoints usually need one (calls may 401)");
					note("rerun with --api-key to fix · keyless intranet gateways can ignore this");
				}
				let host = flags.get("host");
				if (!host) {
					const hostname = spawn.sync("hostname", ["-I"], { encoding: "utf8" });
					host = (hostname.stdout ?? "").toString().trim().split(/\s+/)[0];
					if (!host) {
						throw new Error("could not detect this machine's address — pass --host <ip-or-name>");
					}
				}
				console.log("");
				step(`Creating the hub at ${tilde(flags.get("dir") || join(homedir(), "opendmo-hub"))}`);
				const result = createHub({
					entity,
					endpoint,
					model,
					apiKey,
					host,
					dir: flags.get("dir") || undefined,
					sharedKey,
					seed: !flags.has("no-seed"),
				});
				if (result.seeded) step("Office seeded from the bundled packs");
				if (result.llmConfigured) step("system/llm.yaml written and committed");
				if (result.keyGenerated) step("Shared office key generated and authorized (git-only)");

				// Seed the hub admins: members of opendmo-administration are the
				// ONLY people who can run hub commands or work on this machine.
				// Until this roster has people the office gates nobody (bootstrap).
				let composed: Office | undefined;
				if (git(result.repoDir, "rev-parse", "--verify", "main").ok) {
					try {
						composed = loadOffice(result.repoDir);
					} catch (error) {
						// A FILL-ME skeleton is bootstrap; any OTHER composition
						// failure must surface, not silently skip admin seeding.
						if (!isSkeletonError(error)) throw error;
					}
				}
				// else: unborn (--no-seed) hub — the first join seeds it; no roster yet.
				const office = composed;
				const hasAdmins =
					office !== undefined &&
					[...office.employees.keys()].some((o) => office.homeDepartment(o) === ADMIN_DEPARTMENT);
				const admins: HubAdmin[] = [];
				if (adminIdFlag) {
					admins.push({ id: adminIdFlag, name: adminNameFlag });
				}
				if (office === undefined && admins.length > 0) {
					// Silently dropping a requested admin would leave a scripted
					// setup bootstrap-open with an exit code of 0 — fail loud.
					throw new Error(
						`--admin-id could not be applied — the office is not composed yet (FILL-ME skeleton or unborn repo). Fill the office, commit, then add admins to departments/${ADMIN_DEPARTMENT}/employees.yaml.`,
					);
				}
				let adminsSeeded = false;
				if (office !== undefined && !hasAdmins) {
					if (admins.length === 0 && process.stdin.isTTY) {
						phase("[3/3]", "Hub admins");
						note(`only ${ADMIN_DEPARTMENT} members can run hub commands or work here`);
						while (true) {
							const id = await askField(
								admins.length === 0 ? "Admin employee id" : "Another admin id",
								admins.length === 0 ? undefined : { note: "Enter = done" },
							);
							if (!id) break;
							if (office.employees.has(id) || admins.some((a) => a.id === id)) {
								console.error(failLine(`id "${id}" is already taken · pick an unused id`));
								continue;
							}
							const adminName = await askField(`Name for ${id}`);
							if (!adminName) {
								console.error(failLine("a name is required · entry discarded"));
								continue;
							}
							admins.push({ id, name: adminName });
						}
						console.log("");
					}
					if (admins.length > 0) {
						seedHubAdmins(result.repoDir, admins);
						adminsSeeded = true;
						step(`Seeded ${admins.length} hub admin${admins.length === 1 ? "" : "s"} into ${ADMIN_DEPARTMENT}`);
					}
				}

				// The report: one labeled block, printed after every question and
				// every write — nothing interleaves with it.
				console.log("");
				ok("Hub ready");
				console.log("");
				const report: KvRow[] = [
					{ label: "entity", value: chalk.bold(entity) },
					{ label: "hub url", value: result.hubUrl },
					{
						label: "office",
						value: tilde(result.repoDir),
						notes: result.seeded ? ["seeded from the bundled packs"] : undefined,
					},
					{ label: "join file", value: tilde(result.joinFile) },
					{
						label: "llm",
						value: `${endpoint} · ${model}`,
						notes: result.llmConfigured
							? ["system/llm.yaml · employees pick it up on sync · edit it there"]
							: undefined,
					},
				];
				if (adminsSeeded) {
					report.push({ label: "admins", value: `${admins.length} seeded into ${ADMIN_DEPARTMENT}` });
				} else if (hasAdmins) {
					report.push({
						label: "admins",
						value: "already seeded",
						notes: [`edit departments/${ADMIN_DEPARTMENT}/employees.yaml on the hub`],
					});
				} else if (office !== undefined) {
					report.push({
						label: "admins",
						value: chalk.yellow("none"),
						notes: [`hub commands stay open until departments/${ADMIN_DEPARTMENT}/`, "employees.yaml has people"],
					});
				}
				report.push(
					sharedKey
						? { label: "office key", value: "shared, git-only · embedded in the join file" }
						: {
								label: "auth",
								value: "none embedded",
								notes: ["employees use their own git/ssh access to this machine"],
							},
				);
				console.log(kvLines(report).join("\n"));
				if (sharedKey) {
					console.log("");
					warn("Treat office-join.yaml like a credential: it embeds the office key.");
				}
				if (result.keyRevoked) {
					console.log("");
					warn("Previously shared office key REVOKED · join files embedding it stop working.");
				}

				console.log("");
				console.log(
					guideBox("next steps", [
						`1. Send ${chalk.bold("office-join.yaml")} to each employee.`,
						"2. Each employee installs and joins:",
						`     ${cmd("curl -fsSL https://cdn.jsdelivr.net/npm/opendmo/install.sh | bash")}`,
						`     ${cmd("opendmo employee create")}`,
						admins.length > 0 || hasAdmins
							? `3. Work here yourself: run ${cmd("opendmo")} and badge in with your admin id.`
							: `3. Seed the hub admins: departments/${ADMIN_DEPARTMENT}/employees.yaml on the hub, then commit.`,
					]),
				);
				console.log("");
				console.log(
					guideBox("edit the office", [
						cmd(`cd ${tilde(result.repoDir)}`),
						`${cmd(`opendmo hub doctor ${tilde(result.repoDir)}`)}   ${chalk.dim("# every id must resolve")}`,
						`${cmd("git add -A && git commit")}   ${chalk.dim("# pushes are refused until you commit")}`,
					]),
				);
				return true;
			}
			if (verb !== "update-packs") {
				throw new Error(usage);
			}
			const dir = getOpendmoDir();
			// update-packs works ON a joined layer (apply, then push --shared).
			// Running it elsewhere (e.g. on the hub host itself) used to fail
			// deeper with a misleading "re-provision" hint.
			if (!existsSync(join(dir, "me.md"))) {
				throw new Error(
					`no office layer at ${dir} — run update-packs from a JOINED machine (it updates the synced layer, then pushes via office sync --shared). Join first: opendmo employee create --join <office-join.yaml>.`,
				);
			}
			const packs = discoverPacks(resolvePacksDir());
			const plan = planPackUpdate(dir, packs);
			console.log(renderUpdatePlan(plan));
			if (plan.apply.length + plan.add.length === 0) {
				console.log("Hub content is current — nothing to apply.");
				return true;
			}
			let approved = flags.has("yes");
			if (!approved) {
				if (!process.stdin.isTTY) {
					throw new Error("Refusing to change hub content non-interactively — pass --yes.");
				}
				const answer = (await askField("Apply these updates and push to the hub", { note: "y/N" })).toLowerCase();
				approved = answer === "y" || answer === "yes";
			}
			if (!approved) {
				console.log("Nothing applied.");
				return true;
			}
			applyPackUpdate(dir, packs, plan);
			const result = syncRepo(dir, { shared: true });
			if (result.conflict) {
				console.error(`Applied locally, but sync stopped on a conflict:\n${result.conflict}`);
				process.exitCode = 1;
			} else {
				console.log(`Applied ${plan.apply.length + plan.add.length} file(s) and pushed to the hub.`);
			}
			return true;
		}
		throw new Error(usage);
	} catch (error) {
		console.error(failLine(error instanceof Error ? error.message : String(error)));
		process.exitCode = 1;
		return true;
	}
}

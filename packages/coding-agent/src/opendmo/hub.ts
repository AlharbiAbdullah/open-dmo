/**
 * The knowledge hub, from the hub machine's side: shared git plumbing,
 * `initHub` (scaffold + seed a hub from the bundled packs), and `createHub`
 * (`opendmo hub create` — the whole office-server setup that used to be
 * scripts/setup-hub.sh: working-tree repo, optional shared git-only office
 * key, the office-join.yaml employees join with).
 *
 * cli.ts imports from here (never the other way), so the command wrapper and
 * the client-side flows share one git helper without an import cycle.
 */

import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import spawn from "cross-spawn";
import { stringify } from "yaml";
import { ENV_REF_RE, loadOfficeLlm, resolvePacksDir } from "./config.ts";
import { ADMIN_DEPARTMENT, loadOffice } from "./office.ts";
import { composePacks, discoverPacks } from "./packs.ts";
import { restrictKeyToOwner, toPosixSlashes } from "./platform.ts";

// ---------------------------------------------------------------------------
// git plumbing (spawned system git — no git library)
// ---------------------------------------------------------------------------

export interface GitResult {
	ok: boolean;
	stdout: string;
	stderr: string;
}

export function git(cwd: string, ...args: string[]): GitResult {
	const result = spawn.sync("git", args, { cwd, encoding: "utf8" });
	return {
		ok: result.status === 0,
		stdout: (result.stdout ?? "").toString().trim(),
		stderr: (result.stderr ?? "").toString().trim(),
	};
}

export function gitOrThrow(cwd: string, ...args: string[]): GitResult {
	const result = git(cwd, ...args);
	if (!result.ok) {
		throw new Error(`git ${args.join(" ")} failed:\n${result.stderr || result.stdout}`);
	}
	return result;
}

// ---------------------------------------------------------------------------
// hub presence — is THIS machine (this account) the hub?
// ---------------------------------------------------------------------------

export interface HubPresence {
	hubDir: string;
	repoDir: string;
	joinFile: string;
}

/**
 * The hub layout on this machine (default ~/opendmo-hub), or undefined when
 * `opendmo hub create` never ran here. Presence IS the admin gate: the hub
 * lives in the creating account's $HOME with owner-only credentials, so
 * whoever can read this folder already owns the office — same trust model
 * the hub's git access rides on. No flag in the office data to fake.
 */
export function hubPresence(dir?: string): HubPresence | undefined {
	const hubDir = dir ?? join(homedir(), "opendmo-hub");
	const repoDir = join(hubDir, "office");
	if (!existsSync(join(repoDir, ".git"))) return undefined;
	// The hub's private files (join file, ssh keypair) live in system/, a
	// SIBLING of office/ — never inside the synced repo, where office-key
	// would reach every employee. A pre-system layout keeps its join file at
	// the hub root; fall back to it so old hubs still resolve.
	const systemJoin = join(hubDir, "system", "office-join.yaml");
	const legacyJoin = join(hubDir, "office-join.yaml");
	const joinFile = !existsSync(systemJoin) && existsSync(legacyJoin) ? legacyJoin : systemJoin;
	return { hubDir, repoDir, joinFile };
}

// ---------------------------------------------------------------------------
// initHub — hidden plumbing (first-join seeding, harnesses); no CLI form
// ---------------------------------------------------------------------------

/**
 * Scaffold a NEW knowledge hub from the bundled packs and push it to `target`.
 * A local path is created as a bare repo; anything else is used as a remote.
 * Returns the remote URL/path clients join against (`opendmo employee create`).
 */
export function initHub(
	target: string,
	options?: { packsDir?: string; workDir?: string; sshCommand?: string },
): string {
	const packsDir = options?.packsDir ?? resolvePacksDir();
	const isLocal = !/^[a-z+]+:\/\//.test(target) && !/^[^/\\]+@[^/\\]+:/.test(target);

	if (isLocal) {
		mkdirSync(target, { recursive: true });
		// Respect an existing repo — `opendmo hub create` makes the hub a
		// NON-bare, checked-out tree (receive.denyCurrentBranch=updateInstead)
		// and seeding must push into it, not re-init it. A fresh path still
		// gets a bare repo (standalone initHub-against-new-path
		// behavior, unchanged).
		// GIT_CEILING_DIRECTORIES pins discovery to the target itself —
		// rev-parse walks UP and would otherwise match a parent repo when
		// target is a plain dir inside one.
		const probe = spawn.sync("git", ["rev-parse", "--git-dir"], {
			cwd: target,
			encoding: "utf8",
			env: { ...process.env, GIT_CEILING_DIRECTORIES: dirname(resolve(target)) },
		});
		if (probe.status !== 0) {
			gitOrThrow(target, "init", "--bare", "--initial-branch=main", ".");
		}
	}

	const workDir = options?.workDir ?? mkdtempSync(join(tmpdir(), "opendmo-hub-seed-"));
	try {
		composePacks(discoverPacks(packsDir), workDir);
		gitOrThrow(workDir, "init", "--initial-branch=main", ".");
		if (options?.sshCommand) {
			gitOrThrow(workDir, "config", "core.sshCommand", options.sshCommand);
		}
		// The seed repo is thrown away right after the push; detached background
		// maintenance (gc --auto) would race the rmSync below and leave .git
		// half-deleted (ENOTEMPTY, seen on CI).
		gitOrThrow(workDir, "config", "gc.auto", "0");
		gitOrThrow(workDir, "config", "maintenance.auto", "false");
		gitOrThrow(workDir, "config", "user.name", "open-dmo hub");
		gitOrThrow(workDir, "config", "user.email", "hub@open-dmo.local");
		gitOrThrow(workDir, "add", "-A");
		gitOrThrow(workDir, "commit", "-m", "hub: initial seed");
		gitOrThrow(workDir, "remote", "add", "origin", target);
		gitOrThrow(workDir, "push", "origin", "main");
	} finally {
		// maxRetries absorbs a straggler process still touching the tree.
		rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
	}
	return target;
}

// ---------------------------------------------------------------------------
// hub admins (departments/opendmo-administration/employees.yaml)
// ---------------------------------------------------------------------------

export interface HubAdmin {
	id: string;
	name: string;
}

/**
 * Seed the hub's admin roster: write the typed admins into
 * departments/opendmo-administration/employees.yaml and commit. The first
 * admin becomes the department's manager, reporting to the office's root
 * manager(s) — the admin department hangs UNDER the org's root; the rest
 * report to the first admin. Refuses ids the office already uses (one home
 * department per person) and refuses to overwrite an already-seeded roster.
 */
export function seedHubAdmins(repoDir: string, rawAdmins: HubAdmin[]): void {
	// Normalize FIRST: a whitespace-only id or name must never reach the
	// roster file — the office would compose broken on the next command.
	const admins = rawAdmins.map((admin) => ({ id: admin.id.trim(), name: admin.name.trim() }));
	if (admins.length === 0) return;
	for (const admin of admins) {
		if (admin.id === "" || admin.name === "") {
			throw new Error("every admin needs a non-empty id and name.");
		}
	}
	const departmentDir = join(repoDir, "departments", ADMIN_DEPARTMENT);
	if (!existsSync(join(departmentDir, "department.yaml"))) {
		throw new Error(
			`no ${ADMIN_DEPARTMENT} department at ${departmentDir} — this hub predates it; run: opendmo hub update-packs`,
		);
	}
	// Admin rows derive from the roster (the root manager) and land as a
	// pathspec commit — deriving from a DIRTY tree could commit a reports_to
	// target whose rename was never committed. Same posture as the self-join.
	// This also makes a previously failed seeding loud on rerun (the written
	// roster sits uncommitted) instead of silently skipped.
	const dirty = git(repoDir, "status", "--porcelain").stdout;
	if (dirty !== "") {
		throw new Error(
			`the office at ${repoDir} has uncommitted edits — commit them first, then rerun: cd ${repoDir} && git add -A && git commit`,
		);
	}
	const office = loadOffice(repoDir);
	if ([...office.employees.keys()].some((id) => office.homeDepartment(id) === ADMIN_DEPARTMENT)) {
		throw new Error(
			`${ADMIN_DEPARTMENT} already has people — edit departments/${ADMIN_DEPARTMENT}/employees.yaml on the hub instead.`,
		);
	}
	const seen = new Set<string>();
	for (const admin of admins) {
		const taken = office.employees.get(admin.id);
		if (taken) {
			throw new Error(`employee id "${admin.id}" is already ${taken.name}'s — pick an unused id.`);
		}
		if (seen.has(admin.id)) {
			throw new Error(`employee id "${admin.id}" was entered twice — ids are office-wide unique.`);
		}
		seen.add(admin.id);
	}

	// Under the org's root: the admin manager reports to every root manager
	// (the shipped office has exactly one — the CDO). A degenerate office with
	// no managed root (all departments empty) leaves reports_to [] — with no
	// org to hang under, the admins ARE the top until a roster exists.
	const rootManagers = office
		.rootDepartments()
		.map((id) => office.managerOf(id)?.id)
		.filter((id): id is string => id !== undefined);
	// Plain rows, not Employee[]: typebox's mapped-literal union types
	// `authority` as never (same quirk renderHubEmployees works around).
	const rows = admins.map((admin, index) => ({
		id: admin.id,
		name: admin.name,
		title: "Hub Administrator",
		authority: index === 0 ? "manager" : "member",
		reports_to: index === 0 ? rootManagers : [admins[0].id],
		status: "active",
	}));

	const header = [
		"# The hub's administrators — seeded by `opendmo hub create`. People homed",
		"# HERE are the only ones who can run `opendmo hub ...` commands. Add or",
		"# remove admins like any other roster edit: change this file on the hub,",
		"# commit, run `opendmo hub doctor`.",
	].join("\n");
	// Atomic write (same-dir temp + rename): a crash mid-write must not leave
	// a truncated roster that fails composition on the next command.
	const rosterPath = join(departmentDir, "employees.yaml");
	const tmpPath = `${rosterPath}.opendmo-tmp`;
	writeFileSync(tmpPath, `${header}\n${stringify({ employees: rows })}`);
	renameSync(tmpPath, rosterPath);

	// Commit ONLY this file (pathspec commit) — an admin's unrelated staged
	// edits must survive. The committer identity rides `-c` flags: the
	// creating account may have no global git config, and a deliberate
	// repo-local identity must not be overwritten.
	const relPath = `departments/${ADMIN_DEPARTMENT}/employees.yaml`;
	gitOrThrow(repoDir, "add", "--", relPath);
	gitOrThrow(
		repoDir,
		"-c",
		"user.name=open-dmo hub",
		"-c",
		"user.email=hub@open-dmo.local",
		"commit",
		"-m",
		`hub: seed ${ADMIN_DEPARTMENT} (${admins.length} admin${admins.length === 1 ? "" : "s"})`,
		"--",
		relPath,
	);
}

// ---------------------------------------------------------------------------
// opendmo hub create
// ---------------------------------------------------------------------------

export interface CreateHubOptions {
	entity: string;
	/** OpenAI-compatible LLM endpoint the office uses. */
	endpoint: string;
	/** Model id at that endpoint. */
	model: string;
	/** API key for the endpoint (omit for keyless local endpoints). */
	apiKey?: string;
	/** Address employees reach this machine at (the CLI defaults it from `hostname -I`). */
	host: string;
	/** Hub home; default ~/opendmo-hub. */
	dir?: string;
	/** Generate + authorize a shared, git-only office key and embed it in the join file. */
	sharedKey?: boolean;
	/** Seed the office repo with the bundled packs when it has no main yet (default true). */
	seed?: boolean;
	packsDir?: string;
	/** Where authorized_keys lives; default ~/.ssh (tests point it at a tmpdir). */
	sshDir?: string;
}

export interface CreateHubResult {
	hubDir: string;
	repoDir: string;
	joinFile: string;
	hubUrl: string;
	seeded: boolean;
	/** system/llm.yaml was written (created or changed) and committed this run. */
	llmConfigured: boolean;
	keyGenerated: boolean;
	keyRevoked: boolean;
}

function keyRestrictions(officeGit: string): string {
	return `command="${officeGit}",no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty`;
}

/** Single-quote a string for embedding in a sh script (' → '\''). */
function shq(value: string): string {
	return `'${value.replace(/'/g, "'\\''")}'`;
}

/**
 * The forced command behind the shared office key. GIT-ONLY like the bare
 * git-shell it replaces, plus two receive-side guarantees the updateInstead
 * hub needs once many machines push at once:
 *   1. receives are serialized (flock, 120s wait) — racing pushes can
 *      interleave git's worktree update and strand the hub index;
 *   2. a push that moved the ref but left the index behind (the office-wide
 *      "Working directory has staged changes" wedge) is healed — detected by
 *      an in-flight receive marker that records pre-receive HEAD, plus a
 *      tree-equality signature (worktree hashes to exactly HEAD's tree).
 * The marker is what makes healing safe: an admin's state — even the
 * pathological index-only kind like `git rm --cached` where the worktree
 * still equals HEAD — never involves a receive marker or a receive-moved
 * ref, so the documented clean-tree push gate is preserved untouched.
 */
function writeOfficeGitWrapper(systemDir: string, repoDir: string): string {
	const wrapper = join(systemDir, "office-git");
	const script = `#!/bin/sh
# opendmo office-git — forced command for the shared office key.
# Written by \`opendmo hub create\`; edits are overwritten on the next run.
REPO=${shq(repoDir)}
LOCK=${shq(join(systemDir, "office-write.lock"))}
MARKER=${shq(join(systemDir, "office-receive.marker"))}

# Reset the index to HEAD iff the worktree ALREADY equals HEAD exactly
# (hash the worktree into a throwaway index and compare trees). Deliberately
# conservative: an untracked non-ignored file in the hub tree makes the
# comparison fail and healing SKIP — the wedge then persists (pushes stay
# rejected) rather than risking a wrong reset; the admin clears the stray
# file or commits.
heal_if_stale_index() {
	git -C "$REPO" diff --cached --quiet HEAD -- 2>/dev/null && return 0
	TMPIDX="$REPO/.git/opendmo-heal-index.$$"
	rm -f "$TMPIDX"
	if GIT_INDEX_FILE="$TMPIDX" git -C "$REPO" add -A 2>/dev/null &&
		[ "$(GIT_INDEX_FILE="$TMPIDX" git -C "$REPO" write-tree 2>/dev/null)" = "$(git -C "$REPO" rev-parse 'HEAD^{tree}' 2>/dev/null)" ]; then
		git -C "$REPO" reset -q
		echo "opendmo hub: healed a stale index left by an interrupted receive" >&2
	fi
	rm -f "$TMPIDX"
}

if [ "\${1:-}" = --locked ]; then
	PRE="$(git -C "$REPO" rev-parse HEAD 2>/dev/null || true)"
	# A marker from a receive that died mid-flight: heal only if that receive
	# had already moved the ref (HEAD differs from the recorded pre-HEAD).
	if [ -f "$MARKER" ]; then
		[ "$PRE" != "$(cat "$MARKER")" ] && heal_if_stale_index
		rm -f "$MARKER"
	fi
	printf '%s' "$PRE" >"$MARKER"
	git-shell -c "\${SSH_ORIGINAL_COMMAND:-}"
	RC=$?
	# Heal only when THIS receive moved the ref — a rejected push (admin
	# mid-edit gate) moves nothing and must leave the admin's state alone.
	POST="$(git -C "$REPO" rev-parse HEAD 2>/dev/null || true)"
	[ "$POST" != "$PRE" ] && heal_if_stale_index
	rm -f "$MARKER"
	exit $RC
fi
case "\${SSH_ORIGINAL_COMMAND:-}" in
"git-receive-pack "*)
	if command -v flock >/dev/null 2>&1; then
		flock -w 120 "$LOCK" "$0" --locked
		RC=$?
		[ $RC -eq 1 ] && echo "opendmo hub: receive failed (possible 120s lock-wait timeout under push contention)" >&2
		exit $RC
	fi
	echo "opendmo hub: flock not found — receives are NOT serialized (install util-linux)" >&2
	exec "$0" --locked
	;;
*)
	exec git-shell -c "\${SSH_ORIGINAL_COMMAND:-}"
	;;
esac
`;
	const tmp = `${wrapper}.opendmo-tmp`;
	rmSync(tmp, { force: true });
	writeFileSync(tmp, script, { mode: 0o755 });
	renameSync(tmp, wrapper);
	return wrapper;
}

/** The `type blob` prefix that identifies a key regardless of comment or options. */
function keyBlob(pubKeyText: string): string {
	return pubKeyText.trim().split(/\s+/).slice(0, 2).join(" ");
}

/**
 * Credential-bearing files are written owner-only FROM CREATION (no 0644
 * window under a default umask) and land atomically via a same-directory
 * temp file + rename — a crash mid-write must never leave authorized_keys
 * truncated or a join file half-written.
 */
function writePrivate(path: string, content: string): void {
	const tmp = `${path}.opendmo-tmp`;
	rmSync(tmp, { force: true });
	writeFileSync(tmp, content, { mode: 0o600 });
	renameSync(tmp, path);
}

/**
 * Stand up the office hub in ONE folder (default ~/opendmo-hub): the office
 * repo as a normal git repo WITH a checked-out tree (pushes land while the
 * tree is clean — receive.denyCurrentBranch=updateInstead), the join file the
 * manager sends employees, and (with `sharedKey`) a shared office key
 * authorized GIT-ONLY via a git-shell forced command. Everything is
 * idempotent — rerun to regenerate office-join.yaml; a rerun WITHOUT
 * `sharedKey` revokes a previously authorized key (a hub advertised as
 * ambient-auth must not keep the old key working).
 */
export function createHub(options: CreateHubOptions): CreateHubResult {
	const hubDir = options.dir ?? join(homedir(), "opendmo-hub");
	const repoDir = join(hubDir, "office");
	// The hub's private files live in system/ (a sibling of office/, NEVER the
	// synced repo — office-key is a private key). A rerun over a pre-system
	// hub migrates the loose root files in below.
	const systemDir = join(hubDir, "system");
	const keyFile = join(systemDir, "office-key");
	const joinFile = join(systemDir, "office-join.yaml");
	const sshDir = options.sshDir ?? join(homedir(), ".ssh");
	const authorizedKeys = join(sshDir, "authorized_keys");

	mkdirSync(hubDir, { recursive: true });
	mkdirSync(systemDir, { recursive: true });
	// Migrate a pre-system hub: move any loose root-level credential files
	// into system/ so a rerun does not regenerate keys or strand the old join.
	for (const name of ["office-key", "office-key.pub", "office-join.yaml"]) {
		const legacy = join(hubDir, name);
		const target = join(systemDir, name);
		if (existsSync(legacy) && !existsSync(target)) {
			renameSync(legacy, target);
		}
	}

	if (!existsSync(join(repoDir, ".git"))) {
		mkdirSync(repoDir, { recursive: true });
		gitOrThrow(repoDir, "init", "--initial-branch=main", ".");
	}
	// Set every rerun (cheap, idempotent): pushes update the checked-out tree
	// while it is clean; an admin mid-edit blocks pushes until they commit.
	gitOrThrow(repoDir, "config", "receive.denyCurrentBranch", "updateInstead");

	let keyGenerated = false;
	let keyRevoked = false;
	if (options.sharedKey) {
		if (!existsSync(keyFile)) {
			const keygen = spawn.sync("ssh-keygen", ["-t", "ed25519", "-N", "", "-C", "opendmo-office", "-f", keyFile], {
				encoding: "utf8",
			});
			if (keygen.status !== 0) {
				throw new Error(`ssh-keygen failed:\n${(keygen.stderr ?? keygen.stdout ?? "").toString().trim()}`);
			}
			keyGenerated = true;
		}
		restrictKeyToOwner(keyFile);

		// Authorize by key type + blob, not the whole line: a pre-existing
		// entry for the same key with a different comment or no restrictions
		// must not survive next to the restricted one (first match wins in
		// sshd). chmod the dir even when it already existed — sshd StrictModes
		// rejects authorized_keys under a group/world-writable ~/.ssh, which
		// would make this command "succeed" with a key that cannot log in.
		mkdirSync(sshDir, { recursive: true, mode: 0o700 });
		chmodSync(sshDir, 0o700);
		const officeGit = writeOfficeGitWrapper(systemDir, repoDir);
		const pubKey = readFileSync(`${keyFile}.pub`, "utf8").trim();
		const blob = keyBlob(pubKey);
		const existing = existsSync(authorizedKeys) ? readFileSync(authorizedKeys, "utf8").split("\n") : [];
		const kept = existing.filter((line) => line.trim() !== "" && !line.includes(blob));
		writePrivate(authorizedKeys, `${[...kept, `${keyRestrictions(officeGit)} ${pubKey}`].join("\n")}\n`);
	} else if (existsSync(`${keyFile}.pub`) && existsSync(authorizedKeys)) {
		// Downgrade path: an earlier run used sharedKey, this one does not.
		const blob = keyBlob(readFileSync(`${keyFile}.pub`, "utf8"));
		const existing = readFileSync(authorizedKeys, "utf8").split("\n");
		const kept = existing.filter((line) => line.trim() !== "" && !line.includes(blob));
		if (kept.length !== existing.filter((line) => line.trim() !== "").length) {
			writePrivate(authorizedKeys, kept.length ? `${kept.join("\n")}\n` : "");
			keyRevoked = true;
		}
	}

	// Seed the base pack so the hub ships filled (the binary is right here —
	// no waiting for a first joiner). `seed: false` preserves the empty-repo
	// behavior where the office's first join seeds it.
	let seeded = false;
	if (options.seed !== false && !git(repoDir, "rev-parse", "--verify", "main").ok) {
		initHub(repoDir, { packsDir: options.packsDir });
		seeded = true;
	}

	// The office LLM lives IN the tree: system/llm.yaml, synced to everyone
	// and edited like any office file. Written + committed whenever the given
	// VALUES differ from the (parsed) file — a rerun with a new key or model
	// propagates on each employee's next sync, no rejoin, no join-file resend;
	// a manually annotated file with the same values is left untouched. An
	// unborn (--no-seed) hub skips: the first join seeds the tree, the admin
	// fills the file after.
	let llmConfigured = false;
	if (git(repoDir, "rev-parse", "--verify", "main").ok) {
		// The same near-miss guard the CLI applies — a bad reference committed
		// here would throw on every employee's render until the next rotation.
		if (options.apiKey?.startsWith("env://") && !ENV_REF_RE.test(options.apiKey)) {
			throw new Error(
				`"${options.apiKey}" is not a valid env reference — use env://VAR (letters, digits, underscores; not starting with a digit).`,
			);
		}
		const llmPath = join(repoDir, "system", "llm.yaml");
		let current: { endpoint: string; model: string; api_key?: string } | undefined;
		let currentInvalid = false;
		try {
			current = loadOfficeLlm(repoDir)?.llm;
		} catch {
			currentInvalid = true; // malformed file — rewrite it (repair)
		}
		const sameValues =
			!currentInvalid &&
			current !== undefined &&
			current.endpoint === options.endpoint &&
			current.model === options.model &&
			(current.api_key ?? undefined) === (options.apiKey ?? undefined);
		// A leftover from a failed earlier commit must never read as "already
		// configured" — matching values only count when the file is committed.
		const llmPathDirty = git(repoDir, "status", "--porcelain", "--", "system/llm.yaml").stdout !== "";
		if (!sameValues || llmPathDirty) {
			const dirty = git(repoDir, "status", "--porcelain").stdout;
			if (dirty !== "") {
				throw new Error(
					`the office at ${repoDir} has uncommitted edits — commit them first, then rerun: cd ${repoDir} && git add -A && git commit`,
				);
			}
			const llmHeader = [
				"# The office LLM — ONE config for every employee, synced like all office",
				"# content. Edit here on the hub, commit; employees pick it up on their",
				"# next sync or session start. api_key: a literal key, or env://VAR",
				"# resolved from each machine's environment at call time (recommended —",
				"# the key itself never lands in a file). Personal BYOK: an llm block in",
				"# ~/.open-dmo/config.yaml overrides this file (a personal endpoint must",
				"# bring its own key; a model-only override rides the office endpoint).",
			].join("\n");
			const llmBody = `${llmHeader}\n${stringify({
				llm: {
					endpoint: options.endpoint,
					model: options.model,
					...(options.apiKey ? { api_key: options.apiKey } : {}),
				},
			})}`;
			mkdirSync(join(repoDir, "system"), { recursive: true });
			const llmTmp = `${llmPath}.opendmo-tmp`;
			writeFileSync(llmTmp, llmBody);
			renameSync(llmTmp, llmPath);
			gitOrThrow(repoDir, "add", "--", "system/llm.yaml");
			gitOrThrow(
				repoDir,
				"-c",
				"user.name=open-dmo hub",
				"-c",
				"user.email=hub@open-dmo.local",
				"commit",
				"-m",
				"hub: office LLM config",
				"--",
				"system/llm.yaml",
			);
			llmConfigured = true;
		}
	}

	// scp-style URL. Home-relative when the hub lives under $HOME (the normal
	// case — `user@host:opendmo-hub/office`), absolute otherwise. An IPv6
	// literal must be bracketed or ssh parses its colons as the path split.
	const hostPart = options.host.includes(":") ? `[${options.host}]` : options.host;
	const hubUrl = `${userInfo().username}@${hostPart}:${formatHubPath(homedir(), repoDir)}`;

	const comments: string[] = ["# open-dmo office join file — send this to every employee."];
	if (options.sharedKey) {
		comments.push(
			"# It embeds the shared office key (git-only): anyone holding this",
			"# file can pull and push the office. Share it the way you share",
			"# internal credentials.",
		);
	} else {
		comments.push(
			"# It carries no credential: each employee reaches the hub over the",
			"# git/ssh access they already have on this machine (ask IT).",
		);
	}
	// Real YAML serialization — a value containing ": ", "#", or a newline
	// must round-trip, not corrupt the file or truncate a credential.
	const joinDoc: Record<string, unknown> = {
		hub_url: hubUrl,
		entity: options.entity,
		llm: {
			endpoint: options.endpoint,
			model: options.model,
			...(options.apiKey ? { api_key: options.apiKey } : {}),
		},
		...(options.sharedKey ? { ssh_key: readFileSync(keyFile, "utf8") } : {}),
	};
	writePrivate(joinFile, `${comments.join("\n")}\n${stringify(joinDoc)}`);

	return { hubDir, repoDir, joinFile, hubUrl, seeded, llmConfigured, keyGenerated, keyRevoked };
}

/**
 * Format a hub repository path for an scp-style SSH URL: home-relative when
 * strictly inside `home`, absolute otherwise (including cross-drive Windows
 * paths where `relative()` returns an absolute path), always using POSIX `/`.
 */
export function formatHubPath(
	home: string,
	repoDir: string,
	pathApi: { relative: typeof relative; isAbsolute: typeof isAbsolute } = { relative, isAbsolute },
): string {
	const rel = pathApi.relative(home, repoDir);
	const pathPart = rel === "" || rel.startsWith("..") || pathApi.isAbsolute(rel) ? repoDir : rel;
	return toPosixSlashes(pathPart);
}

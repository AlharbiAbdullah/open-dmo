/**
 * The ONE place OS-specific behavior lives for the DMO layer. Everything else
 * calls these helpers and stays platform-blind — no `process.platform` checks
 * outside this file (mirrors sandbox.ts owning path policy).
 */

import { chmodSync, copyFileSync, symlinkSync } from "node:fs";
import { userInfo } from "node:os";
import { dirname, join } from "node:path";
import spawn from "cross-spawn";

/** Forward slashes only. Windows APIs accept them, and sh-parsed strings require them. */
export function toPosixSlashes(path: string): string {
	return path.replaceAll("\\", "/");
}

/** The one platform test other modules may branch on (keeps `process.platform` in this file). */
export const isWindows: boolean = process.platform === "win32";

/**
 * The ssh command stored in core.sshCommand / GIT_SSH_COMMAND for all layer
 * git ops. git hands this string to a POSIX shell on every platform (Git for
 * Windows bundles its own sh), so the key path must be quoted and
 * forward-slashed — backslashes are eaten as escapes, spaces split words.
 * ConnectTimeout: a dead hub must fail fast with a clear error, not hang on
 * kernel TCP timeouts (observed wedging a whole office bring-up).
 */
export function officeSshCommand(keyPath: string): string {
	return `ssh -i "${toPosixSlashes(keyPath)}" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10`;
}

/**
 * Restrict a private key file to the current user — OpenSSH refuses keys
 * other users can access. POSIX: chmod 600. Windows: POSIX modes are a
 * no-op; OpenSSH checks the ACL, so strip inheritance and grant only the
 * current user (the documented `icacls` pattern from Win32-OpenSSH).
 */
export function restrictKeyToOwner(keyPath: string): void {
	if (process.platform !== "win32") {
		chmodSync(keyPath, 0o600);
		return;
	}
	const user = process.env.USERNAME ?? userInfo().username;
	const result = spawn.sync("icacls", [keyPath, "/inheritance:r", "/grant:r", `${user}:F`], { encoding: "utf8" });
	if (result.status !== 0) {
		throw new Error(
			`Could not restrict ${keyPath} to user ${user} (ssh will refuse a key with an open ACL):\n${
				(result.stderr ?? result.stdout ?? "").toString().trim() || "icacls failed"
			}`,
		);
	}
}

/**
 * Point `linkPath` at its sibling file `targetName` — a relative symlink
 * where the OS allows it. Windows only grants symlinks to admins or
 * Developer Mode, so fall back to a copy there; callers must treat the
 * pointer as a reading convenience, never as the source of truth.
 */
export function pointAtSibling(linkPath: string, targetName: string): void {
	try {
		symlinkSync(targetName, linkPath);
	} catch (error) {
		if (process.platform !== "win32") throw error;
		copyFileSync(join(dirname(linkPath), targetName), linkPath);
	}
}

/** Doctor's fix-it hint when git is missing, in the platform's own words. */
export function gitInstallHint(): string {
	switch (process.platform) {
		case "win32":
			return "not found — install it: winget install --id Git.Git";
		case "darwin":
			return "not found — install it: xcode-select --install";
		default:
			return "not found — install it: sudo apt install git";
	}
}

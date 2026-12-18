#!/usr/bin/env node
// Assemble the two published npm packages from a built release payload:
//
//   opendmo             the launcher — a dependency-free bin shim that execs
//                       the platform package's compiled binary. Also carries
//                       install.sh so CDN mirrors of the npm package
//                       (cdn.jsdelivr.net/npm/opendmo/install.sh) serve the
//                       curl channel.
//   opendmo-linux-x64   the platform payload — Bun-compiled binary + runtime
//                       assets, published with os/cpu constraints.
//
// Usage:
//   ./scripts/build-binaries.sh          # produces the payload first
//   node scripts/build-npm-packages.mjs [--platform linux-x64]
//
// Output: packages/coding-agent/binaries/npm/<name>/ staging dirs + .tgz
// (via npm pack) ready for `npm publish <tgz> --access public` — platform
// package first, then the launcher.
//
// Publish-critical invariants:
// - The platform package.json keeps `version` and `appConfig` verbatim: the
//   compiled binary reads the package.json next to it at startup (VERSION,
//   APP_NAME, config dir).
// - The clipboard packages ship via dependencies + bundleDependencies: the
//   binary resolves @mariozechner/clipboard from node_modules NEXT TO the
//   executable, and `npm pack` drops node_modules unless bundled.

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const binariesDir = join(repoRoot, "packages", "coding-agent", "binaries");
const outDir = join(binariesDir, "npm");

const platformArg = process.argv.indexOf("--platform");
const platform = platformArg === -1 ? "linux-x64" : process.argv[platformArg + 1];
const PLATFORM_META = {
	"linux-x64": { os: "linux", cpu: "x64", binary: "opendmo" },
	"linux-arm64": { os: "linux", cpu: "arm64", binary: "opendmo" },
	"darwin-x64": { os: "darwin", cpu: "x64", binary: "opendmo" },
	"darwin-arm64": { os: "darwin", cpu: "arm64", binary: "opendmo" },
};
const meta = PLATFORM_META[platform];
if (!meta) {
	console.error(`unsupported --platform ${platform} (windows packaging is a later phase)`);
	process.exit(1);
}

const payloadDir = join(binariesDir, platform);
if (!existsSync(join(payloadDir, meta.binary))) {
	console.error(`no payload at ${payloadDir} — run ./scripts/build-binaries.sh first`);
	process.exit(1);
}

const payloadPkg = JSON.parse(readFileSync(join(payloadDir, "package.json"), "utf8"));
const version = payloadPkg.version;
const platformPkgName = `opendmo-${platform}`;
// A binary under the AGPL says where its source is. The payload's package.json
// owns the address.
const sourceUrl = payloadPkg.repository.url.replace(/^git\+/, "").replace(/\.git$/, "");
const licenseSection = `## License and source

AGPL-3.0-only, see LICENSE. The source of this version is at
${sourceUrl}/tree/v${version}.
Notices of the bundled open-source components are in THIRD-PARTY-NOTICES.md.`;

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

// --- platform package ------------------------------------------------------

const platformStaging = join(outDir, platformPkgName);
cpSync(payloadDir, platformStaging, { recursive: true });

// npm pack strips nested .gitignore files even with a root .npmignore. Guard
// against shipping a pack that relies on .gitignore instead of gitignore.template.
const stagedPacksDir = join(platformStaging, "packs");
const baseGitignoreTemplate = join(stagedPacksDir, "base", "gitignore.template");
if (!existsSync(baseGitignoreTemplate)) {
	console.error(`missing ${baseGitignoreTemplate} — packs/base must ship gitignore.template`);
	process.exit(1);
}
const findNestedGitignore = (dir) => {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const full = join(dir, entry.name);
		if (entry.isDirectory()) {
			findNestedGitignore(full);
		} else if (entry.name === ".gitignore") {
			console.error(`nested .gitignore found in payload packs at ${full} — npm pack drops it; use gitignore.template`);
			process.exit(1);
		}
	}
};
findNestedGitignore(stagedPacksDir);

const clipboardVersion = JSON.parse(
	readFileSync(join(payloadDir, "node_modules", "@mariozechner", "clipboard", "package.json"), "utf8"),
).version;
const clipboardNative = `@mariozechner/clipboard-${meta.os === "darwin" ? `darwin-${meta.cpu}` : `${meta.os}-${meta.cpu}-gnu`}`;
const bundled = {
	"@mariozechner/clipboard": clipboardVersion,
	[clipboardNative]: clipboardVersion,
};

writeFileSync(
	join(platformStaging, "package.json"),
	`${JSON.stringify(
		{
			name: platformPkgName,
			version,
			description: `open-dmo compiled binary for ${platform} (installed via the opendmo launcher package)`,
			appConfig: payloadPkg.appConfig,
			os: [meta.os],
			cpu: [meta.cpu],
			license: payloadPkg.license,
			repository: payloadPkg.repository,
			dependencies: bundled,
			bundleDependencies: Object.keys(bundled),
		},
		null,
		"\t",
	)}\n`,
);

// License terms travel in every artifact; the payload may predate the
// build-binaries.sh step that adds them, so copy from the repo root.
for (const f of ["LICENSE", "THIRD-PARTY-NOTICES.md"]) {
	cpSync(join(repoRoot, f), join(platformStaging, f));
}
// npm renders the tarball's README.md as the package page — replace the
// payload copy with text about THIS package, not the whole project.
writeFileSync(
	join(platformStaging, "README.md"),
	`# opendmo-linux-x64

The compiled open-dmo binary for Linux x86_64. You normally never install
this directly — it arrives through the \`opendmo\` launcher package
(\`npm i -g opendmo\`) or the curl installer
(\`curl -fsSL https://cdn.jsdelivr.net/npm/opendmo/install.sh | bash\`).

open-dmo is an aware AI DMO office in your terminal: it runs a data
management office as software on your own local LLM. No cloud, no telemetry,
no data leaves the entity.

${licenseSection}
`,
);
// No inherited ignore rules: publish exactly what is staged (plus the
// node_modules bundling rules above).
writeFileSync(join(platformStaging, ".npmignore"), "");

// --- launcher package ------------------------------------------------------

const launcherStaging = join(outDir, "opendmo");
mkdirSync(join(launcherStaging, "bin"), { recursive: true });

writeFileSync(
	join(launcherStaging, "package.json"),
	`${JSON.stringify(
		{
			name: "opendmo",
			version,
			description: "open-dmo — an aware AI DMO office in your terminal",
			bin: { opendmo: "bin/opendmo.js" },
			optionalDependencies: { [platformPkgName]: version },
			license: payloadPkg.license,
			repository: payloadPkg.repository,
			engines: { node: ">=18" },
			keywords: ["dmo", "data-management", "ai", "agent", "cli", "tui"],
		},
		null,
		"\t",
	)}\n`,
);

writeFileSync(
	join(launcherStaging, "bin", "opendmo.js"),
	`#!/usr/bin/env node
// opendmo launcher: resolves the platform binary package and execs it.
// The product itself ships as a compiled binary (AGPL-3.0-only, see LICENSE);
// this shim is the only JavaScript in the opendmo package.
const { spawnSync } = require("node:child_process");
const { dirname, join } = require("node:path");

const PLATFORM_PACKAGES = {
	"linux-x64": "opendmo-linux-x64",
};

const key = process.platform + "-" + process.arch;
const packageName = PLATFORM_PACKAGES[key];
if (!packageName) {
	console.error("opendmo: no prebuilt binary for " + key + " yet (linux-x64 only for now).");
	process.exit(1);
}

let packageJsonPath;
try {
	packageJsonPath = require.resolve(packageName + "/package.json");
} catch {
	console.error(
		"opendmo: the platform package " + packageName + " is not installed.\\n" +
		"Reinstall with:  npm i -g opendmo\\n" +
		"or use the installer:  curl -fsSL https://cdn.jsdelivr.net/npm/opendmo/install.sh | bash",
	);
	process.exit(1);
}

const binary = join(dirname(packageJsonPath), "opendmo");
const result = spawnSync(binary, process.argv.slice(2), { stdio: "inherit" });
if (result.error) {
	console.error("opendmo: failed to launch " + binary + ": " + result.error.message);
	process.exit(1);
}
process.exit(result.status === null ? 1 : result.status);
`,
);

writeFileSync(
	join(launcherStaging, "README.md"),
	`# open-dmo

An aware AI DMO office in your terminal: it runs a data management office as
software on your own local LLM. Work lives on a Board; every person in the
office is paired with a capability-backed agent. No cloud, no telemetry, no
data leaves the entity.

## Install

\`\`\`bash
npm i -g opendmo
# or, without Node:
curl -fsSL https://cdn.jsdelivr.net/npm/opendmo/install.sh | bash
\`\`\`

Then join your office (\`opendmo employee create\` — auto-finds office-join.yaml)
or stand up a new hub (\`opendmo hub create\`). Update with \`npm i -g opendmo@latest\`.

${licenseSection}

This package installs the compiled binary through the platform package
(\`opendmo-${platform}\`).
`,
);

for (const f of ["LICENSE", "THIRD-PARTY-NOTICES.md"]) {
	cpSync(join(repoRoot, f), join(launcherStaging, f));
}
cpSync(join(repoRoot, "scripts", "install.sh"), join(launcherStaging, "install.sh"));
writeFileSync(join(launcherStaging, ".npmignore"), "");

// --- pack both -------------------------------------------------------------

for (const staging of [platformStaging, launcherStaging]) {
	execFileSync("npm", ["pack", "--pack-destination", outDir], { cwd: staging, stdio: "inherit" });
}

console.log(`\nnpm packages staged in ${outDir}:`);
console.log(`  ${platformPkgName}-${version}.tgz  (publish FIRST)`);
console.log(`  opendmo-${version}.tgz             (publish second — its optionalDependency must resolve)`);

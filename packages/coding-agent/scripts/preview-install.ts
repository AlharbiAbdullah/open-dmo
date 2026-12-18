/**
 * Local preview for the installer vocabulary — a specimen page of every
 * term.ts primitive plus a composed `opendmo hub create` transcript, rendered
 * with the real functions so what you review is what the wizard prints.
 * Run from the package root:
 *
 *   node scripts/preview-install.ts
 */

import chalk from "chalk";
import {
	cmd,
	failLine,
	guideBox,
	kvLines,
	mast,
	note,
	ok,
	okLine,
	phase,
	rule,
	step,
	stepLine,
	warn,
	warnLine,
} from "../src/opendmo/term.ts";

function section(name: string): void {
	console.log(`\n\x1b[7m ${name} \x1b[0m`);
}

section("primitives");
console.log(stepLine("a step in progress"));
console.log(okLine("a completed step"));
console.log(warnLine("an advisory warning"));
console.log(failLine("a hard failure"));
console.log(`${chalk.cyan("?")} ${chalk.bold("A question")} ${chalk.dim("(Enter = default)")}: `);

section("composed: opendmo hub create");
mast("opendmo hub create", "standing up the office hub on this machine");
phase("[1/3]", "Office");
console.log(`${chalk.cyan("?")} ${chalk.bold("Office name")}: Example Authority`);
phase("[2/3]", "LLM");
note("e.g. http://llm.internal:11434/v1");
console.log(`${chalk.cyan("?")} ${chalk.bold("LLM endpoint")}: https://openrouter.ai/api/v1`);
console.log(`${chalk.cyan("?")} ${chalk.bold("Model id")}: deepseek/deepseek-v4-pro`);
note("Enter = none (local endpoints) · env://VAR reads an env var");
console.log(`${chalk.cyan("?")} ${chalk.bold("API key")}: ********`);
phase("[3/3]", "Hub admins");
note("only opendmo-administration members can run hub commands or work here");
console.log(`${chalk.cyan("?")} ${chalk.bold("Admin employee id")}: 4101`);
console.log("");
step("Creating the hub at ~/opendmo-hub");
step("Office seeded from the bundled packs");
step("system/llm.yaml written and committed");
console.log("");
ok("Hub ready");
console.log("");
console.log(
	kvLines([
		{ label: "entity", value: chalk.bold("Example Authority") },
		{ label: "hub url", value: "admin@10.0.0.5:~/opendmo-hub" },
		{ label: "office", value: "~/opendmo-hub", notes: ["seeded from the bundled packs"] },
		{ label: "join file", value: "~/opendmo-hub/office-join.yaml" },
		{
			label: "llm",
			value: "https://openrouter.ai/api/v1 · deepseek/deepseek-v4-pro",
			notes: ["system/llm.yaml · employees pick it up on sync · edit it there"],
		},
		{ label: "admins", value: "1 seeded into opendmo-administration" },
	]).join("\n"),
);
console.log("");
warn("Treat office-join.yaml like a credential: it embeds the office key.");
console.log("");
console.log(
	guideBox("next steps", [
		`1. Send ${chalk.bold("office-join.yaml")} to each employee.`,
		"2. Each employee installs and joins:",
		`     ${cmd("curl -fsSL https://cdn.jsdelivr.net/npm/opendmo/install.sh | bash")}`,
		`     ${cmd("opendmo employee create")}`,
		`3. Work here yourself: run ${cmd("opendmo")} and badge in with your admin id.`,
	]),
);
console.log("");
console.log(
	guideBox("edit the office", [
		cmd("cd ~/opendmo-hub"),
		`${cmd("opendmo hub doctor ~/opendmo-hub")}   ${chalk.dim("# every id must resolve")}`,
		`${cmd("git add -A && git commit")}   ${chalk.dim("# pushes are refused until you commit")}`,
	]),
);

section("composed: opendmo employee create (manual join)");
mast("opendmo employee create", "manual join · a manager's office-join.yaml skips these questions");
note("e.g. git@dmo-hub.internal:open-dmo.git");
console.log(`${chalk.cyan("?")} ${chalk.bold("Hub git remote")}: admin@10.0.0.5:~/opendmo-hub`);
console.log(`${chalk.cyan("?")} ${chalk.bold("Employee id")}: 4102`);
console.log(`${chalk.green("✓")} Welcome, ${chalk.bold("Yasser Example")} ${chalk.dim("· Hub Administrator")}`);
console.log(
	kvLines([
		{ label: "office", value: "Example Authority" },
		{ label: "home", value: "opendmo-administration" },
		{ label: "launch", value: cmd("opendmo") },
	]).join("\n"),
);

section("rule");
console.log(rule());

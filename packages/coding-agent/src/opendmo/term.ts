/**
 * The one terminal vocabulary for every opendmo CLI surface (hub create,
 * status pages, join flows, doctor). The palette is green + grey + white:
 * green is the ONE accent (commands you type, the prompt glyph, success),
 * grey (dim) carries labels, borders, and explanations, and values stay
 * plain white. Yellow and red never decorate — they exist only as state
 * signals (warn/fail lines). Bold names sections and the one key noun of a
 * line. Explanations never ride the value line — they get their own dim
 * line aligned to the value column — so lines stay inside 80-col SSH
 * terminals. chalk drops all color under NO_COLOR and on non-TTY output.
 */

import { homedir } from "node:os";
import { createInterface } from "node:readline";
import chalk from "chalk";

/** ~-shorten a home path for display (reports and hints, never error text). */
export function tilde(path: string): string {
	const home = homedir();
	return path === home || path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

// ---------------------------------------------------------------------------
// the field (the wizards share the welcome banner's full-width language)
// ---------------------------------------------------------------------------

/** The output field: terminal width capped to a readable measure — the same
 *  rule the TUI welcome banner uses, so both surfaces read as one system. */
function fieldWidth(): number {
	return Math.max(40, Math.min((process.stdout.columns || 80) - 2, 100));
}

/** Width as the terminal sees it: ANSI escapes take no columns. */
function visibleLength(text: string): number {
	return text.replace(/\x1b\[[0-9;]*m/g, "").length;
}

/** A dim rule spanning the field — closes mastheads, separates report from work. */
export function rule(): string {
	return chalk.dim("─".repeat(fieldWidth()));
}

/** A wizard masthead: bold command name, a dim purpose line, a field rule. */
export function mast(title: string, subtitle?: string): void {
	console.log(chalk.bold(title));
	if (subtitle) console.log(chalk.dim(subtitle));
	console.log(rule());
}

/**
 * A grey guide box, the welcome banner tip box's sibling: a dim border with
 * the title struck in, content lines inside. For next steps, remedies, and
 * every "what now" block that must not drown in dim scrollback. A line wider
 * than the field overflows past the right border rather than losing content.
 */
export function guideBox(title: string, lines: string[]): string {
	const inner = fieldWidth() - 2;
	const top = chalk.dim(`┌─ ${title} ${"─".repeat(Math.max(0, inner - title.length - 3))}┐`);
	const body = lines.map((line) => {
		const pad = inner - 1 - visibleLength(line);
		return pad >= 0 ? `${chalk.dim("│")} ${line}${" ".repeat(pad)}${chalk.dim("│")}` : `${chalk.dim("│")} ${line}`;
	});
	return [top, ...body, chalk.dim(`└${"─".repeat(inner)}┘`)].join("\n");
}

// ---------------------------------------------------------------------------
// line builders (pure — renderers that return strings compose these)
// ---------------------------------------------------------------------------

export function stepLine(text: string): string {
	return `${chalk.green("▸")} ${text}`;
}

export function okLine(text: string): string {
	return `${chalk.green("✓")} ${text}`;
}

export function warnLine(text: string): string {
	return `${chalk.yellow("!")} ${text}`;
}

export function failLine(text: string): string {
	return `${chalk.red("✗")} ${text}`;
}

/** A command the user should type — the one green accent besides the glyphs. */
export function cmd(text: string): string {
	return chalk.green(text);
}

export interface KvRow {
	label: string;
	value: string;
	/** Dim explanation lines rendered under the value, aligned to its column. */
	notes?: string[];
}

/**
 * A labeled block: two-space indent, dim lowercase labels padded to the
 * block's widest, values plain, notes dim under the value column.
 */
export function kvLines(rows: KvRow[]): string[] {
	const width = Math.max(0, ...rows.map((row) => row.label.length));
	const lines: string[] = [];
	for (const row of rows) {
		lines.push(`  ${chalk.dim(row.label.padEnd(width))}  ${row.value}`);
		for (const note of row.notes ?? []) {
			lines.push(`  ${" ".repeat(width)}  ${chalk.dim(note)}`);
		}
	}
	return lines;
}

// ---------------------------------------------------------------------------
// print helpers (the wizard surfaces log as they go)
// ---------------------------------------------------------------------------

export function step(text: string): void {
	console.log(stepLine(text));
}

export function ok(text: string): void {
	console.log(okLine(text));
}

export function warn(text: string): void {
	console.log(warnLine(text));
}

/** A wizard phase header: a dim [n/m] tag beside a bold title. */
export function phase(tag: string, title: string): void {
	console.log("");
	console.log(`${chalk.dim(tag)} ${chalk.bold(title)}`);
}

/** A dim explanation line at the two-space content indent. */
export function note(text: string): void {
	console.log(`  ${chalk.dim(text)}`);
}

// ---------------------------------------------------------------------------
// prompts
// ---------------------------------------------------------------------------

export async function ask(question: string): Promise<string> {
	const rl = createInterface({ input: process.stdin, output: process.stdout });
	try {
		return await new Promise<string>((resolvePrompt) => {
			rl.question(question, resolvePrompt);
		});
	} finally {
		rl.close();
	}
}

export interface AskOptions {
	/** Dim hint line printed above the prompt (examples, defaults). */
	hint?: string;
	/** Short dim parenthetical after the label ("Enter = done"). */
	note?: string;
}

function promptText(label: string, options?: AskOptions): string {
	const suffix = options?.note ? ` ${chalk.dim(`(${options.note})`)}` : "";
	return `${chalk.green("?")} ${chalk.bold(label)}${suffix}: `;
}

/** One question: optional dim hint line, then `? Label: `. */
export async function askField(label: string, options?: AskOptions): Promise<string> {
	if (options?.hint) console.log(`  ${chalk.dim(options.hint)}`);
	return (await ask(promptText(label, options))).trim();
}

/**
 * A masked question for secrets: raw-mode input echoed as `*`, so the
 * value never lands in the terminal or its scrollback. Callers gate on a
 * TTY (non-interactive runs pass flags instead).
 */
export async function askSecret(label: string, options?: AskOptions): Promise<string> {
	if (options?.hint) console.log(`  ${chalk.dim(options.hint)}`);
	process.stdout.write(promptText(label, options));
	const stdin = process.stdin;
	return await new Promise<string>((resolve) => {
		const wasRaw = stdin.isRaw;
		stdin.setRawMode(true);
		stdin.resume();
		let value = "";
		const finish = (result: string) => {
			stdin.off("data", onData);
			stdin.setRawMode(wasRaw);
			stdin.pause();
			process.stdout.write("\n");
			resolve(result);
		};
		const onData = (chunk: Buffer) => {
			for (const ch of chunk.toString("utf8")) {
				if (ch === "\r" || ch === "\n") {
					finish(value.trim());
					return;
				}
				if (ch === "\u0003") {
					// ctrl+c — restore the terminal before dying.
					stdin.off("data", onData);
					stdin.setRawMode(wasRaw);
					process.stdout.write("\n");
					process.exit(130);
				}
				if (ch === "\u007f" || ch === "\b") {
					if (value.length > 0) {
						value = value.slice(0, -1);
						process.stdout.write("\b \b");
					}
					continue;
				}
				if (ch >= " ") {
					value += ch;
					process.stdout.write("*");
				}
			}
		};
		stdin.on("data", onData);
	});
}

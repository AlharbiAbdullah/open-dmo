import { type Component, Loader, type TUI } from "@earendil-works/pi-tui";
import type { WorkingIndicatorOptions } from "../../../core/extensions/index.ts";
import { theme } from "../theme/theme.ts";
import { CountdownTimer } from "./countdown-timer.ts";
import { keyText } from "./keybinding-hints.ts";

export type StatusIndicatorKind = "working" | "retry" | "compaction" | "branchSummary";

// The working message shimmers: a soft white highlight sweeps the muted text
// left to right (a cosine window, the technique Codex's status line uses).
// The Loader re-calls its message color function on every spinner tick, so
// the sweep rides the existing 80ms frame timer — no extra state, no timer.
const SHIMMER_PERIOD_MS = 2000;
const SHIMMER_BAND = 5;
const SHIMMER_PAD = 10;
const SHIMMER_BASE = 0x80; // the theme's muted gray (#808080)
const SHIMMER_PEAK = 0xf0;

function shimmer(text: string): string {
	if (theme.getColorMode() !== "truecolor") return theme.fg("muted", text);
	const chars = Array.from(text);
	const phase = (Date.now() % SHIMMER_PERIOD_MS) / SHIMMER_PERIOD_MS;
	const sweep = phase * (chars.length + 2 * SHIMMER_PAD) - SHIMMER_PAD;
	let out = "";
	for (let i = 0; i < chars.length; i++) {
		const dist = Math.abs(i - sweep);
		const intensity = dist >= SHIMMER_BAND ? 0 : 0.5 * (1 + Math.cos((Math.PI * dist) / SHIMMER_BAND));
		const v = Math.round(SHIMMER_BASE + (SHIMMER_PEAK - SHIMMER_BASE) * intensity * 0.9);
		out += `\x1b[38;2;${v};${v};${v}m${chars[i]}`;
	}
	return `${out}\x1b[39m`;
}

export class StatusIndicator extends Loader {
	readonly kind: StatusIndicatorKind;

	constructor(
		kind: StatusIndicatorKind,
		ui: TUI,
		spinnerColorFn: (str: string) => string,
		messageColorFn: (str: string) => string,
		message: string,
		indicator?: WorkingIndicatorOptions,
	) {
		super(ui, spinnerColorFn, messageColorFn, message, indicator);
		this.kind = kind;
	}

	dispose(): void {
		this.stop();
	}
}

// The working line's verbs — the office at work. Rotated while a turn runs,
// from a random start, so the line reads hand-tended rather than mechanical.
const WORKING_VERBS = [
	"Working",
	"Thinking",
	"Pairing",
	"Cross-checking",
	"Drafting",
	"Filing",
	"Sorting the board",
	"Lining up dominoes",
];
const VERB_ROTATE_MS = 12_000;
/** The base message whose place the rotating verbs take. Custom messages
 *  (extensions narrating their own step) are shown verbatim instead. */
const DEFAULT_WORKING_BASE = "Working...";

/** Compact elapsed time, the status-line convention: 47s · 4m 07s · 1h 02m 09s. */
function formatElapsed(ms: number): string {
	const total = Math.floor(ms / 1000);
	const s = total % 60;
	const m = Math.floor(total / 60) % 60;
	const h = Math.floor(total / 3600);
	if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;
	if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
	return `${s}s`;
}

export class WorkingStatusIndicator extends StatusIndicator {
	private base: string;
	private readonly startedAt = Date.now();
	private readonly firstVerb = Math.floor(Math.random() * WORKING_VERBS.length);
	private clockId: NodeJS.Timeout | null = null;

	constructor(ui: TUI, message: string, indicator?: WorkingIndicatorOptions) {
		super(
			"working",
			ui,
			(spinner) => theme.fg("success", spinner),
			(text) => shimmer(text),
			message,
			indicator,
		);
		this.base = message;
		super.setMessage(this.decorate());
		// The elapsed clock: a whole-second cadence keeps the timer honest
		// while the shimmer rides the spinner's own faster tick in between.
		this.clockId = setInterval(() => super.setMessage(this.decorate()), 1000);
	}

	/** Callers set the BASE message; the verb rotation, elapsed clock, and
	 *  interrupt hint wrap whatever they set. */
	override setMessage(message: string): void {
		this.base = message;
		super.setMessage(this.decorate());
	}

	private decorate(): string {
		const elapsed = Date.now() - this.startedAt;
		const verb =
			this.base === DEFAULT_WORKING_BASE
				? `${WORKING_VERBS[(this.firstVerb + Math.floor(elapsed / VERB_ROTATE_MS)) % WORKING_VERBS.length]}...`
				: this.base;
		return `${verb} (${formatElapsed(elapsed)} · ${keyText("app.interrupt")} to interrupt)`;
	}

	override dispose(): void {
		if (this.clockId) {
			clearInterval(this.clockId);
			this.clockId = null;
		}
		super.dispose();
	}
}

export class RetryStatusIndicator extends StatusIndicator {
	private countdown: CountdownTimer | undefined;

	constructor(ui: TUI, attempt: number, maxAttempts: number, delayMs: number) {
		const retryMessage = (seconds: number) =>
			`Retrying (${attempt}/${maxAttempts}) in ${seconds}s... (${keyText("app.interrupt")} to cancel)`;
		super(
			"retry",
			ui,
			(spinner) => theme.fg("warning", spinner),
			(text) => theme.fg("muted", text),
			retryMessage(Math.ceil(delayMs / 1000)),
		);
		this.countdown = new CountdownTimer(
			delayMs,
			ui,
			(seconds) => {
				this.setMessage(retryMessage(seconds));
			},
			() => {
				this.countdown = undefined;
			},
		);
	}

	override dispose(): void {
		this.countdown?.dispose();
		this.countdown = undefined;
		super.dispose();
	}
}

export type CompactionStatusReason = "manual" | "threshold" | "overflow";

export class CompactionStatusIndicator extends StatusIndicator {
	constructor(ui: TUI, reason: CompactionStatusReason) {
		const cancelHint = `(${keyText("app.interrupt")} to cancel)`;
		const label =
			reason === "manual"
				? `Compacting context... ${cancelHint}`
				: `${reason === "overflow" ? "Context overflow detected, " : ""}Auto-compacting... ${cancelHint}`;
		super(
			"compaction",
			ui,
			(spinner) => theme.fg("success", spinner),
			(text) => theme.fg("muted", text),
			label,
		);
	}
}

export class BranchSummaryStatusIndicator extends StatusIndicator {
	constructor(ui: TUI) {
		super(
			"branchSummary",
			ui,
			(spinner) => theme.fg("success", spinner),
			(text) => theme.fg("muted", text),
			`Summarizing branch... (${keyText("app.interrupt")} to cancel)`,
		);
	}
}

export class IdleStatus implements Component {
	invalidate(): void {
		// No cached state to invalidate.
	}

	render(width: number): string[] {
		const emptyLine = " ".repeat(width);
		return [emptyLine, emptyLine];
	}
}

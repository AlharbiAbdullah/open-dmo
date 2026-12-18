/**
 * Startup banner: "Letterhead", one full-width field. The wordmark and
 * tagline head a masthead closed by a full-width rule (words only: the brand
 * mark stays out of the terminal by decision); below it the Human and Agent
 * panels sit as equal seats (same width and height, by construction), the
 * Board spans the whole field, and the tip lands in a muted grey box of the
 * same width. Panels are computed from plain text (borders and columns land
 * on the grid by construction, never by hand), then theme colors are applied
 * last, so the composition stays testable without an initialized theme.
 */

import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { type BoardSummary, boardSummary, loadBoardDeps } from "../../opendmo/board.ts";
import { loadCapabilities } from "../../opendmo/capabilities.ts";
import { getOpendmoDir, loadConfig, loadEntity, loadMe, resolveLlm } from "../../opendmo/config.ts";
import { loadOffice } from "../../opendmo/office.ts";
import { type ThemeColor, theme } from "./theme/theme.ts";

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

export interface WelcomeData {
	version: string;
	/** Employee name — from office/employees.yaml, me.md as a pre-sync fallback. */
	name?: string;
	/** Human job title, from the office employee record. */
	title?: string;
	/** Office (entity) name. */
	entity?: string;
	/** The active paired agent's capability, its display name. */
	agent?: string;
	model?: string;
	/** Dim suffix after the model: endpoint host or provider name. */
	modelSuffix?: string;
	mode: "ask" | "act";
	/** e.g. "synced 2m ago · main" or "main · not synced yet". */
	hub?: string;
	/** The board digest (counts only), present when the office + board load. */
	board?: BoardSummary;
}

/** Human-scale age for the hub row ("just now", "5m ago", "3h ago", "2d ago"). */
function age(thenMs: number): string {
	const seconds = Math.max(0, Math.floor((Date.now() - thenMs) / 1000));
	if (seconds < 90) return "just now";
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes}m ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 48) return `${hours}h ago`;
	return `${Math.floor(hours / 24)}d ago`;
}

/**
 * Gather everything the banner can know at startup. Every source is
 * best-effort: before `opendmo employee create` most fields stay undefined and the
 * banner degrades to face + greeting + first steps.
 */
export function collectWelcomeData(version: string): WelcomeData {
	const data: WelcomeData = {
		version,
		// Sessions always start in /ask; headless runs may pin /act via env.
		mode: process.env.OPENDMO_MODE === "act" ? "act" : "ask",
	};
	const dir = getOpendmoDir();

	let employeeId: string | undefined;
	let activeAgentId: string | undefined;
	try {
		const { me } = loadMe(dir);
		employeeId = me.employee_id;
		activeAgentId = me.active_agent_id;
		// me.md carries a name copy; the office record wins below when it loads.
		data.name = me.name;
	} catch {
		// pre-init: greet without a name
	}

	// Identity is office-owned: name + title come from employees.yaml, and the
	// active agent resolves to its capability's display name. Best-effort —
	// before the first hub sync there is no office/ yet.
	try {
		const office = loadOffice(dir);
		if (employeeId !== undefined) {
			const employee = office.employees.get(employeeId);
			if (employee) {
				data.name = employee.name;
				data.title = employee.title;
			}
		}
		if (activeAgentId !== undefined) {
			const capabilityId = office.agents.get(activeAgentId)?.capability_id;
			if (capabilityId !== undefined) {
				data.agent = loadCapabilities(dir).get(capabilityId)?.display_name ?? capabilityId;
			}
		}
	} catch {
		// no office/ yet, or a broken office — degrade to the me.md name
	}

	try {
		const match = /^Name \(EN\):\s*(.+?)\s*$/m.exec(loadEntity(dir)?.content ?? "");
		// The seed template ships placeholder values ("[string]", "FILL-ME") —
		// never show a template token as the office name.
		if (match && !match[1].startsWith("[") && !match[1].includes("FILL-ME")) data.entity = match[1];
	} catch {
		// entity.md is synced later; not having one is a valid state
	}
	// The model row shows the RESOLVED LLM — the same chain every session
	// uses (personal override > synced system/llm.yaml > join-file bootstrap).
	// Kernel defaults are NOT configuration; the row stays "not configured".
	try {
		const llm = resolveLlm(dir);
		if (llm.source !== "defaults") {
			data.model = llm.model;
			try {
				data.modelSuffix = new URL(llm.endpoint).host;
			} catch {
				// A non-URL endpoint — the model name alone carries the row.
			}
		}
	} catch {
		// a broken config must not block the banner
	}
	try {
		const config = loadConfig(dir);
		// The join file's office name backs up entity.md until the admin
		// fills it — FILL-ME never reaches the banner.
		if (!data.entity && config.entity) data.entity = config.entity;
		if (config.sync) {
			const branch = config.sync.branch ?? "main";
			const fetchHead = join(dir, ".git", "FETCH_HEAD");
			data.hub = existsSync(fetchHead)
				? `synced ${age(statSync(fetchHead).mtimeMs)} · ${branch}`
				: `${branch} · not synced yet`;
		}
	} catch {
		// no config.yaml yet
	}

	// The board digest: my plate plus the unpicked backlog. Its own best-effort
	// block so a task/workflow fault never blocks the identity boxes.
	if (employeeId !== undefined) {
		try {
			data.board = boardSummary(loadBoardDeps(dir), employeeId);
		} catch {
			// no tasks/ or workflows/ yet — the banner shows identity without a digest
		}
	}
	return data;
}

// ---------------------------------------------------------------------------
// Greeting
// ---------------------------------------------------------------------------

const GREETINGS = ["Welcome back", "Good to see you", "Ready when you are", "Back at it", "Ya hala"];

function today(): number {
	return Math.floor(Date.now() / 86_400_000);
}

function greeting(name: string | undefined): string {
	if (!name) return "The office is open.";
	return `${GREETINGS[today() % GREETINGS.length]}, ${name}.`;
}

// ---------------------------------------------------------------------------
// Segment layout
// ---------------------------------------------------------------------------

// A tone is any theme color, plus "bold" (weight, no color) and "text" (plain,
// so the plain renderer and colored renderer agree on width).
type Tone = ThemeColor | "bold" | "text";
interface Seg {
	tone: Tone;
	text: string;
}
type Line = Seg[];

function seg(tone: Tone, text: string): Seg {
	return { tone, text };
}

function lineWidth(line: Line): number {
	return line.reduce((total, s) => total + s.text.length, 0);
}

function padTo(line: Line, target: number): Line {
	const gap = target - lineWidth(line);
	return gap > 0 ? [...line, seg("text", " ".repeat(gap))] : line;
}

// ---------------------------------------------------------------------------
// The masthead: mark + lockup over a full-width rule (no box, no art)
// ---------------------------------------------------------------------------

const TAGLINE = "Every task, paired.";
const BUILT_BY = "Abdullah Alharbi";

/** The masthead: the wordmark and tagline over the "built by / version"
 *  ledger — closed by a rule spanning the whole field, which is what makes
 *  the banner read full-width even where the text is short. Words only:
 *  the brand mark stays out of the terminal by decision. */
function header(data: WelcomeData, width: number): Line[] {
	const labelW = "built by".length;
	return [
		[seg(GREEN, "open-dmo"), seg("text", "   "), seg("bold", TAGLINE)],
		[],
		[seg("dim", "built by".padEnd(labelW)), seg("text", "  "), seg("text", BUILT_BY)],
		[seg("dim", "version".padEnd(labelW)), seg("text", "  "), seg("text", data.version)],
		[seg("borderMuted", "─".repeat(width))],
	];
}

/** Two panel blocks side by side, tops aligned, one gutter apart. */
function sideBySide(a: Line[], b: Line[], gutter: number): Line[] {
	const leftWidth = Math.max(0, ...a.map(lineWidth));
	const spacer = seg("text", " ".repeat(gutter));
	const rows: Line[] = [];
	for (let i = 0; i < Math.max(a.length, b.length); i++) {
		const right = b[i] ?? [];
		rows.push(right.length > 0 ? [...padTo(a[i] ?? [], leftWidth), spacer, ...right] : (a[i] ?? []));
	}
	return rows;
}

// ---------------------------------------------------------------------------
// Panels: a title struck into a light top border, an aligned key column
// ---------------------------------------------------------------------------

interface Row {
	label: string;
	value: Line;
}
const LIGHT = { tl: "┌", tr: "┐", bl: "└", br: "┘", h: "─", v: "│" } as const;

function row(label: string, value: Line): Row {
	return { label, value };
}

/** The body lines of a panel: a bare value when the label is empty (tips),
 *  otherwise the key padded to the group's widest label, then the value. */
function panelBodies(rows: Row[], labelTone: Tone): Line[] {
	const keyWidth = Math.max(0, ...rows.map((r) => r.label.length));
	return rows.map((r) =>
		r.label === ""
			? [seg("text", " "), ...r.value]
			: [seg("text", " "), seg(labelTone, r.label.padEnd(keyWidth)), seg("text", "  "), ...r.value],
	);
}

/** Truncate a line to a width, closing with an ellipsis — a field-sized panel
 *  must never let a long value break its border. */
function clip(line: Line, max: number): Line {
	if (lineWidth(line) <= max) return line;
	const out: Line = [];
	let used = 0;
	for (const s of line) {
		if (used + s.text.length < max) {
			out.push(s);
			used += s.text.length;
			continue;
		}
		out.push(seg(s.tone, `${s.text.slice(0, Math.max(0, max - used - 1))}…`));
		break;
	}
	return out;
}

/** Draw one light square panel to a fixed inner width, its title struck into
 *  the top border near the left corner. The border and the title carry their
 *  own tones: structure stays neutral, identity lives in the title word. */
function panel(title: string, bodies: Line[], inner: number, borderTone: Tone, titleTone: Tone): Line[] {
	const lines: Line[] = [
		[
			seg(borderTone, `${LIGHT.tl}${LIGHT.h} `),
			seg(titleTone, title),
			seg(borderTone, ` ${LIGHT.h.repeat(inner - title.length - 3)}${LIGHT.tr}`),
		],
	];
	for (const body of bodies) {
		lines.push([seg(borderTone, LIGHT.v), ...padTo(clip(body, inner), inner), seg(borderTone, LIGHT.v)]);
	}
	lines.push([seg(borderTone, LIGHT.bl + LIGHT.h.repeat(inner) + LIGHT.br)]);
	return lines;
}

// ---------------------------------------------------------------------------
// Content: turn the collected data into panel rows
// ---------------------------------------------------------------------------

// The palette is green + grey + white: success green is the
// ONE identity color — panel titles, the wordmark, commands — grey carries
// structure and labels, values stay plain. Not "accent" (teal) and not
// "border" (blue): those tokens sit outside the palette. Yellow appears only
// as a state signal (pending, overdue, act mode), never as decoration.
const GREEN: Tone = "success";
const TIP_TONE: Tone = "muted";
const PANEL_BORDER: Tone = "borderMuted";

/** A rotating hint in place of a static command list; picked by the day so it
 *  changes but stays stable within a session. */
const TIPS: ReadonlyArray<string> = [
	"/pending lists your sign-offs.",
	"/switch to act as a role.",
	"shift+tab toggles ask / act.",
	"Ask mode is read-only.",
	"Sign only what has evidence.",
	"Ask open-dmo how it works.",
];

function tip(): string {
	return TIPS[today() % TIPS.length];
}

function modeValue(mode: WelcomeData["mode"]): Line {
	return mode === "ask"
		? [seg(GREEN, "ask"), seg("dim", " · read-only")]
		: [seg("warning", "act"), seg("dim", " · write tools on")];
}

/** Before onboarding the seat stays visible — the pair is incomplete, and the
 *  empty chair says so — with the join command as the seat's one content. */
function humanRows(data: WelcomeData): Row[] {
	if (!data.name) {
		return [
			row("", [seg("dim", "no one seated yet")]),
			row("", [seg("text", "run "), seg(GREEN, "opendmo employee create")]),
		];
	}
	const rows: Row[] = [row("Employee", [seg("text", data.name)])];
	if (data.title) rows.push(row("Title", [seg("text", data.title)]));
	if (data.entity) rows.push(row("Office", [seg("text", data.entity)]));
	return rows;
}

function agentRows(data: WelcomeData): Row[] {
	const rows: Row[] = [
		row("Agent", data.agent ? [seg("text", data.agent)] : [seg("dim", "not paired")]),
		row("Model", data.model ? [seg("text", data.model)] : [seg("dim", "not configured")]),
	];
	if (data.modelSuffix) rows.push(row("Host", [seg("text", data.modelSuffix)]));
	rows.push(row("Mode", modeValue(data.mode)));
	return rows;
}

/** The unpicked-backlog value: a count plus an urgent flag, or a quiet "none". */
function backlogValue(b: BoardSummary): Line {
	if (b.backlog === 0) return [seg("dim", "none unpicked")];
	const value: Line = [seg("text", `${b.backlog} unpicked`)];
	if (b.backlogUrgent > 0) value.push(seg("warning", ` · ${b.backlogUrgent} urgent`));
	return value;
}

/** Hub freshness, then the digest: what needs me, my load, my flags, the backlog. */
function boardRows(data: WelcomeData): Row[] {
	const rows: Row[] = [];
	if (data.hub) rows.push(row("Hub", [seg("text", data.hub)]));
	const b = data.board;
	if (b) {
		rows.push(row("Pending", b.pending > 0 ? [seg("warning", `${b.pending} need you`)] : [seg("dim", "clear")]));
		rows.push(row("Load", [seg("text", `${b.activeOwn} active`), seg("dim", ` · ${b.capacity} cap`)]));
		const flags: string[] = [];
		if (b.overdue > 0) flags.push(`${b.overdue} overdue`);
		if (b.blocked > 0) flags.push(`${b.blocked} blocked`);
		if (flags.length > 0) rows.push(row("Flagged", [seg("warning", flags.join(" · "))]));
		rows.push(row("Backlog", backlogValue(b)));
	}
	return rows;
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

const GUTTER = 3;
/** The field never grows past this, so a very wide terminal keeps a readable
 *  measure instead of panels stretched to absurd widths. */
const FIELD_MAX = 100;

/** Pad the shorter panel's body with blank rows so the two seats close on the
 *  same baseline. */
function equalizeHeights(a: Line[], b: Line[]): void {
	while (a.length < b.length) a.push([]);
	while (b.length < a.length) b.push([]);
}

/** The masthead, then Human and Agent as equal seats over a full-field Board,
 *  closed by the tip in its grey box. Every element spans the field; returns
 *  undefined when the halved field cannot hold the seats' content (the caller
 *  falls through to the compact ledger). */
function layoutFull(columns: number, data: WelcomeData): Line[] | undefined {
	const width = Math.min(columns - 2, FIELD_MAX);
	const humanBodies = panelBodies(humanRows(data), "dim");
	const agentBodies = panelBodies(agentRows(data), "dim");
	// Two equal seats: same inner width by construction, the division
	// remainder absorbed by the gutter so the pair still closes on the field.
	const inner = Math.floor((width - GUTTER - 4) / 2);
	const gutter = width - 2 * (inner + 2);
	const contentMin = Math.max(...[...humanBodies, ...agentBodies].map((b) => lineWidth(b) + 1), "Human".length + 4);
	if (inner < contentMin) return undefined;
	equalizeHeights(humanBodies, agentBodies);
	const seats = sideBySide(
		panel("Human", humanBodies, inner, PANEL_BORDER, GREEN),
		panel("Agent", agentBodies, inner, PANEL_BORDER, GREEN),
		gutter,
	);

	const lines: Line[] = [...header(data, width), [], ...seats];
	const board = boardRows(data);
	if (board.length > 0) {
		lines.push([], ...panel("Board", panelBodies(board, "dim"), width - 2, PANEL_BORDER, GREEN));
	}
	const tipBody = panelBodies([row("", [seg(TIP_TONE, tip())])], "dim");
	lines.push([], ...panel("tip", tipBody, width - 2, "borderMuted", TIP_TONE));
	return lines;
}

function labelSeg(label: string, width: number): Seg {
	return seg("dim", label + " ".repeat(width - label.length));
}

const COMPACT_LABEL_W = 9;

function compactRows(data: WelcomeData): Line[] {
	const rows: Line[] = [];
	if (data.title) rows.push([labelSeg("title", COMPACT_LABEL_W), seg("text", data.title)]);
	if (data.entity) rows.push([labelSeg("office", COMPACT_LABEL_W), seg("text", data.entity)]);
	if (data.agent) rows.push([labelSeg("agent", COMPACT_LABEL_W), seg("text", data.agent)]);
	rows.push([
		labelSeg("model", COMPACT_LABEL_W),
		...(data.model
			? [seg("text", data.model), ...(data.modelSuffix ? [seg("dim", ` · ${data.modelSuffix}`)] : [])]
			: [seg("dim", "not configured")]),
	]);
	rows.push([labelSeg("mode", COMPACT_LABEL_W), ...modeValue(data.mode)]);
	if (data.hub) rows.push([labelSeg("hub", COMPACT_LABEL_W), seg("text", data.hub)]);
	if (data.board) {
		const b = data.board;
		rows.push([
			labelSeg("pending", COMPACT_LABEL_W),
			b.pending > 0 ? seg("warning", `${b.pending} need you`) : seg("dim", "clear"),
		]);
		rows.push([labelSeg("backlog", COMPACT_LABEL_W), ...backlogValue(b)]);
	}
	return rows;
}

/** Compact: the wordmark and greeting, then a boxless key/value ledger. The
 *  mark, panels, and tip are dropped — words carry tight terminals. */
function layoutCompact(data: WelcomeData): Line[] {
	const baseline = data.title ?? (data.name ? "the office is open" : "run `opendmo employee create` to join");
	const face: Line[] = [
		[seg(GREEN, "open-dmo"), seg("dim", ` v${data.version}`)],
		[seg("bold", greeting(data.name))],
		[seg("dim", baseline)],
	];
	return [...face, [], ...compactRows(data)];
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function paint(s: Seg): string {
	if (s.tone === "text") return s.text;
	if (s.tone === "bold") return theme.bold(s.text);
	return theme.fg(s.tone, s.text);
}

function renderLines(lines: Line[], colored: boolean): string {
	return lines
		.map((line) => {
			const segs = [...line];
			while (segs.length > 0 && segs[segs.length - 1].text.trim() === "") segs.pop();
			if (segs.length > 0) {
				const last = segs[segs.length - 1];
				segs[segs.length - 1] = { ...last, text: last.text.trimEnd() };
			}
			return segs.map((s) => (colored ? paint(s) : s.text)).join("");
		})
		.join("\n");
}

function pickLayout(columns: number, data: WelcomeData): Line[] | undefined {
	for (const layout of [layoutFull(columns, data), layoutCompact(data)]) {
		if (layout && columns > Math.max(...layout.map(lineWidth))) return layout;
	}
	return undefined;
}

/**
 * The banner for the current terminal width, theme-colored, or undefined
 * when even the compact variant does not fit (caller falls back to the
 * plain "name vX.Y.Z" line).
 */
export function renderWelcomeBanner(columns: number, data: WelcomeData): string | undefined {
	const lines = pickLayout(columns, data);
	return lines ? renderLines(lines, true) : undefined;
}

/** Uncolored variant of renderWelcomeBanner — layout tests, no theme needed. */
export function renderWelcomeBannerPlain(columns: number, data: WelcomeData): string | undefined {
	const lines = pickLayout(columns, data);
	return lines ? renderLines(lines, false) : undefined;
}

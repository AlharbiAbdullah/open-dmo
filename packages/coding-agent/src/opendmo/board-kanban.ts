/**
 * The Board's kanban surface — a focused TUI component over the same pure
 * visibility the text board renders (board.ts). Columns are workflow STATES
 * (office vocabulary, never hardcoded), cards are boardCards() — own ∪
 * downstream ∪ claimable backlog. The interaction grammar is the classic
 * terminal-kanban one (taskell/kabmat): h/l or ←/→ across columns, j/k or
 * ↑/↓ within, enter opens the legal moves for the focused card, t takes a
 * backlog card, r reloads, q closes. Every move goes through the SAME
 * validated engine path (moveTask/takeTask) — the kanban is a renderer, it
 * holds no authority of its own; refusals land verbatim in the status line.
 *
 * Pure model (buildKanban) and component are split so tests cover both
 * without a terminal.
 */

import { type AnnotatedTask, type BoardDeps, boardCards } from "./board.ts";
import { DEFAULT_TASK_WORKFLOW } from "./tasks.ts";

// ---------------------------------------------------------------------------
// Pure model
// ---------------------------------------------------------------------------

export interface KanbanCard {
	id: string;
	title: string;
	/** The owner employee id, or undefined on a department backlog. */
	owner?: string;
	departmentId: string;
	capabilityId: string;
	state: string;
	overlays: string[];
	mine: boolean;
	backlog: boolean;
	/** Legal target states from here (any authority — the engine decides on execute). */
	targets: string[];
}

export interface KanbanColumn {
	state: string;
	cards: KanbanCard[];
}

export interface KanbanModel {
	columns: KanbanColumn[];
	brokenCount: number;
	total: number;
}

/** Column order: the default task workflow's states first, extra states appended sorted. */
export function buildKanban(deps: BoardDeps, employeeId: string): KanbanModel {
	const { cards, brokenCount } = boardCards(deps, employeeId);
	const order: string[] = [...(deps.workflows.get(DEFAULT_TASK_WORKFLOW)?.states ?? [])];
	for (const a of cards) {
		if (!order.includes(a.task.state)) order.push(a.task.state);
	}
	const toCard = (a: AnnotatedTask): KanbanCard => ({
		id: a.task.id,
		title: a.task.title,
		owner: a.task.owner_employee_id,
		departmentId: a.task.department_id,
		capabilityId: a.task.capability_id,
		state: a.task.state,
		overlays: a.overlays,
		mine: a.task.owner_employee_id === employeeId,
		backlog: a.task.owner_employee_id === undefined,
		targets: [...new Set((a.def?.transitions ?? []).filter((t) => t.from === a.task.state).map((t) => t.to))],
	});
	const columns = order.map((state) => ({
		state,
		cards: cards
			.filter((a) => a.task.state === state)
			.map(toCard)
			.sort((x, y) => x.id.localeCompare(y.id)),
	}));
	return { columns, brokenCount, total: cards.length };
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/** What the extension wires in: fresh data and the VALIDATED engine actions. */
export interface KanbanActions {
	load(): KanbanModel;
	/** Execute a state move; returns the engine's one-line result, throws teaching errors. */
	move(taskId: string, to: string): string;
	/** Self-assign a backlog card; returns the result line, throws teaching errors. */
	take(taskId: string): string;
	close(): void;
}

const ANSI = {
	reset: "\x1b[0m",
	bold: "\x1b[1m",
	dim: "\x1b[2m",
	inverse: "\x1b[7m",
	teal: "\x1b[36m",
	blue: "\x1b[34m",
	red: "\x1b[31m",
	amber: "\x1b[33m",
	green: "\x1b[32m",
};

const MIN_COLUMN_WIDTH = 18;
const MAX_CARD_ROWS = 8;

function clip(text: string, width: number): string {
	if (width <= 0) return "";
	return text.length > width ? `${text.slice(0, Math.max(0, width - 1))}…` : text;
}

function pad(text: string, width: number): string {
	return text.length >= width ? text : text + " ".repeat(width - text.length);
}

/** Overlay marker (blocked beats overdue beats approval), plain ASCII. */
function marker(overlays: string[]): string {
	if (overlays.includes("blocked")) return "x ";
	if (overlays.includes("overdue")) return "! ";
	if (overlays.includes("needs-approval")) return "* ";
	return "";
}

function cardColor(card: KanbanCard): string {
	if (card.overlays.includes("blocked")) return ANSI.red;
	if (card.overlays.includes("overdue")) return ANSI.amber;
	if (card.backlog) return ANSI.teal;
	if (card.mine) return "";
	return ANSI.blue;
}

export class KanbanBoardComponent {
	private model: KanbanModel;
	private column = 0;
	private row = 0;
	/** Scroll offset per column index (kept only for the focused column). */
	private scroll = 0;
	private status = "";
	private statusIsError = false;
	/** Open action strip for the focused card: the legal target states. */
	private actions?: { card: KanbanCard; targets: string[]; index: number };

	private readonly deps: KanbanActions;
	private readonly title: string;

	constructor(deps: KanbanActions, title: string) {
		this.deps = deps;
		this.title = title;
		this.model = deps.load();
		this.focusFirstCard();
	}

	// -- focus helpers --------------------------------------------------------

	private focusFirstCard(): void {
		this.column = Math.max(
			0,
			this.model.columns.findIndex((c) => c.cards.length > 0),
		);
		this.row = 0;
		this.scroll = 0;
	}

	private focusedColumn(): KanbanColumn | undefined {
		return this.model.columns[this.column];
	}

	private focusedCard(): KanbanCard | undefined {
		return this.focusedColumn()?.cards[this.row];
	}

	private clampFocus(): void {
		this.column = Math.min(Math.max(this.column, 0), Math.max(this.model.columns.length - 1, 0));
		const cards = this.focusedColumn()?.cards ?? [];
		this.row = Math.min(Math.max(this.row, 0), Math.max(cards.length - 1, 0));
		if (this.row < this.scroll) this.scroll = this.row;
		if (this.row >= this.scroll + MAX_CARD_ROWS) this.scroll = this.row - MAX_CARD_ROWS + 1;
	}

	private reload(keepStatus = false): void {
		this.model = this.deps.load();
		this.actions = undefined;
		if (!keepStatus) {
			this.status = "";
			this.statusIsError = false;
		}
		this.clampFocus();
	}

	// -- input ----------------------------------------------------------------

	handleInput(data: string): void {
		if (this.actions) {
			this.handleActionInput(data);
			return;
		}
		switch (data) {
			case "q":
			case "\x1b": // bare escape (arrow sequences are longer)
				this.deps.close();
				return;
			case "h":
			case "\x1b[D":
				this.column--;
				this.row = 0;
				this.scroll = 0;
				break;
			case "l":
			case "\x1b[C":
				this.column++;
				this.row = 0;
				this.scroll = 0;
				break;
			case "k":
			case "\x1b[A":
				this.row--;
				break;
			case "j":
			case "\x1b[B":
				this.row++;
				break;
			case "t": {
				const card = this.focusedCard();
				if (card === undefined) break;
				if (!card.backlog) {
					this.setStatus(`${card.id} already has an owner (${card.owner}) — enter shows its moves.`, true);
					break;
				}
				this.run(() => this.deps.take(card.id));
				return;
			}
			case "r":
				this.reload();
				return;
			case "\r":
			case "\n": {
				const card = this.focusedCard();
				if (card === undefined) break;
				if (card.targets.length === 0) {
					this.setStatus(`${card.id}: terminal state — no moves from "${card.state}".`, true);
					break;
				}
				this.actions = { card, targets: card.targets, index: 0 };
				break;
			}
			default:
				return;
		}
		this.clampFocus();
	}

	private handleActionInput(data: string): void {
		const open = this.actions;
		if (!open) return;
		switch (data) {
			case "\x1b":
			case "q":
				this.actions = undefined;
				return;
			case "j":
			case "\x1b[B":
			case "l":
			case "\x1b[C":
				open.index = (open.index + 1) % open.targets.length;
				return;
			case "k":
			case "\x1b[A":
			case "h":
			case "\x1b[D":
				open.index = (open.index - 1 + open.targets.length) % open.targets.length;
				return;
			case "\r":
			case "\n":
				this.run(() => this.deps.move(open.card.id, open.targets[open.index]));
				return;
			default: {
				// digit shortcut: 1..9 executes that target directly
				const digit = Number.parseInt(data, 10);
				if (Number.isInteger(digit) && digit >= 1 && digit <= open.targets.length) {
					this.run(() => this.deps.move(open.card.id, open.targets[digit - 1]));
				}
			}
		}
	}

	/** Execute a validated engine action; success reloads, refusal lands in the status line. */
	private run(action: () => string): void {
		try {
			const result = action();
			this.reload(true);
			this.setStatus(result, false);
		} catch (error) {
			this.actions = undefined;
			this.setStatus(error instanceof Error ? error.message : String(error), true);
		}
		this.clampFocus();
	}

	private setStatus(text: string, isError: boolean): void {
		this.status = text.replace(/\s+/g, " ").trim();
		this.statusIsError = isError;
	}

	// -- render ---------------------------------------------------------------

	render(width: number): string[] {
		const lines: string[] = [];
		lines.push(`${ANSI.bold}${clip(this.title, width)}${ANSI.reset}`);
		if (this.model.total === 0) {
			lines.push(`${ANSI.dim}Board is clear — nothing visible right now.${ANSI.reset}`);
			lines.push(...this.footer(width));
			return lines;
		}

		// Column window: as many as fit at MIN_COLUMN_WIDTH, focused kept visible.
		const gap = 1;
		const fit = Math.max(1, Math.floor((width + gap) / (MIN_COLUMN_WIDTH + gap)));
		const count = Math.min(fit, this.model.columns.length);
		let first = Math.min(Math.max(0, this.column - count + 1), this.model.columns.length - count);
		if (this.column < first) first = this.column;
		const visible = this.model.columns.slice(first, first + count);
		const columnWidth = Math.floor((width - gap * (count - 1)) / count);
		const inner = columnWidth - 2;

		const blocks = visible.map((column, i) => this.renderColumn(column, first + i, columnWidth, inner));
		const height = Math.max(...blocks.map((b) => b.length));
		for (let line = 0; line < height; line++) {
			lines.push(blocks.map((b) => b[line] ?? " ".repeat(columnWidth)).join(" ".repeat(gap)));
		}

		if (first > 0 || first + count < this.model.columns.length) {
			lines.push(
				`${ANSI.dim}${clip(`columns ${first + 1}-${first + count} of ${this.model.columns.length} (h/l to scroll)`, width)}${ANSI.reset}`,
			);
		}
		lines.push(...this.footer(width));
		return lines;
	}

	private renderColumn(column: KanbanColumn, index: number, columnWidth: number, inner: number): string[] {
		const focused = index === this.column;
		const head = clip(` ${column.state} (${column.cards.length}) `, columnWidth - 2);
		const rule = "─".repeat(Math.max(0, columnWidth - head.length - 2));
		const headerColor = focused ? ANSI.bold : ANSI.dim;
		const out: string[] = [`${headerColor}┌${head}${rule}┐${ANSI.reset}`];

		const from = focused ? this.scroll : 0;
		const shown = column.cards.slice(from, from + MAX_CARD_ROWS);
		for (const [i, card] of shown.entries()) {
			const isFocus = focused && from + i === this.row;
			const color = cardColor(card);
			const title = pad(clip(`${marker(card.overlays)}${card.title}`, inner), inner);
			const meta = pad(
				clip(card.backlog ? `backlog · ${card.departmentId}` : `${card.owner} · ${card.id}`, inner),
				inner,
			);
			const wrap = (text: string, extra: string) =>
				`${headerColor}│${ANSI.reset}${isFocus ? ANSI.inverse : color}${extra}${text}${ANSI.reset}${headerColor}│${ANSI.reset}`;
			out.push(wrap(title, ""));
			out.push(wrap(meta, ANSI.dim));
		}
		const hidden = column.cards.length - from - shown.length;
		if (hidden > 0 || from > 0) {
			const note = pad(clip(`… ${from > 0 ? `${from} above, ` : ""}${Math.max(hidden, 0)} more`, inner), inner);
			out.push(`${headerColor}│${ANSI.reset}${ANSI.dim}${note}${ANSI.reset}${headerColor}│${ANSI.reset}`);
		}
		out.push(`${headerColor}└${"─".repeat(Math.max(0, columnWidth - 2))}┘${ANSI.reset}`);
		return out;
	}

	private footer(width: number): string[] {
		if (this.actions) {
			const { card, targets, index } = this.actions;
			const strip = targets
				.map((to, i) =>
					i === index
						? `${ANSI.inverse} ${i + 1} ${to} ${ANSI.reset}`
						: `${ANSI.dim} ${i + 1} ${to} ${ANSI.reset}`,
				)
				.join(" ");
			return [
				clipAnsiLine(
					`${ANSI.bold}move ${card.id} →${ANSI.reset}  ${strip}  ${ANSI.dim}enter/digit: move · esc: back${ANSI.reset}`,
					width,
				),
			];
		}
		const lines: string[] = [];
		if (this.status) {
			lines.push(`${this.statusIsError ? ANSI.red : ANSI.green}${clip(this.status, width)}${ANSI.reset}`);
		}
		const broken = this.model.brokenCount > 0 ? ` · ${this.model.brokenCount} need re-own (/board text)` : "";
		lines.push(
			`${ANSI.dim}${clip(`↑↓←→/hjkl: focus · enter: move · t: take · r: reload · q: close${broken}`, width)}${ANSI.reset}`,
		);
		return lines;
	}

	invalidate(): void {
		// Stateless per-render; nothing cached.
	}
}

/** Clip a line that already carries ANSI codes to a max VISIBLE width (coarse: only used for the footer). */
function clipAnsiLine(line: string, width: number): string {
	const visible = line.replace(/\x1b\[[0-9;]*m/g, "");
	if (visible.length <= width) return line;
	// Too narrow: fall back to the plain clipped text (drop styling rather than break mid-code).
	return clip(visible, width);
}

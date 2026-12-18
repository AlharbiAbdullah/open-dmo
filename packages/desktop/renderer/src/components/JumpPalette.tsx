import { Building2, FileCheck, Languages, MessageSquare, Moon, Plus, Settings, SquareKanban } from "lucide-react";
import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/transport.ts";
import { useMessages } from "../i18n/index.ts";
import type { DeliverableSummaryDto, TaskDto } from "../protocol.ts";
import { useBoard } from "../stores/board.ts";
import { usePrefs } from "../stores/prefs.ts";
import { useSession } from "../stores/session.ts";
import { Kbd } from "../ui/Kbd.tsx";
import styles from "./JumpPalette.module.css";

interface JumpItem {
	key: string;
	label: string;
	icon?: "desk" | "board" | "deliverable" | "office" | "settings" | "new" | "theme" | "language";
	hint?: string;
	run(): void;
}

const ICONS = {
	desk: MessageSquare,
	board: SquareKanban,
	deliverable: FileCheck,
	office: Building2,
	settings: Settings,
	new: Plus,
	theme: Moon,
	language: Languages,
} as const;

/** Subsequence match: every query char appears in order (case-folded). */
function fuzzy(label: string, query: string): boolean {
	const hay = label.toLowerCase();
	let at = 0;
	for (const char of query.toLowerCase()) {
		at = hay.indexOf(char, at);
		if (at === -1) return false;
		at += 1;
	}
	return true;
}

/** ⌘K "Jump": one launcher over destinations, work objects, and actions. */
export function JumpPalette({ open, onClose }: { open: boolean; onClose(): void }) {
	const m = useMessages();
	const navigate = useNavigate();
	const [query, setQuery] = useState("");
	const [active, setActive] = useState(0);
	const [deliverables, setDeliverables] = useState<DeliverableSummaryDto[]>([]);
	const inputRef = useRef<HTMLInputElement>(null);
	const board = useBoard((s) => s.board);
	const pending = useBoard((s) => s.pending);
	const sessionList = useSession((s) => s.sessionList);
	const prefs = usePrefs();

	useEffect(() => {
		if (!open) return;
		setQuery("");
		setActive(0);
		requestAnimationFrame(() => inputRef.current?.focus());
		api.deliverables()
			.then((result) => setDeliverables(result.items))
			.catch(() => setDeliverables([]));
	}, [open]);

	const items = useMemo<JumpItem[]>(() => {
		const go = (to: string) => () => {
			navigate(to);
		};
		const tasks = new Map<string, TaskDto>();
		for (const task of pending) tasks.set(task.id, task);
		for (const bucket of Object.values(board?.buckets ?? {})) {
			for (const task of bucket) tasks.set(task.id, task);
		}
		return [
			{ key: "nav-desk", label: m.nav.chat, icon: "desk" as const, hint: "g c", run: go("/chat") },
			{ key: "nav-board", label: m.nav.board, icon: "board" as const, hint: "g b", run: go("/board") },
			{ key: "nav-office", label: m.nav.office, icon: "office" as const, run: go("/chat?dialog=office") },
			{ key: "nav-settings", label: m.nav.settings, icon: "settings" as const, run: go("/chat?dialog=settings") },
			{
				key: "act-new",
				label: m.chat.newConversation,
				icon: "new" as const,
				run: () => void useSession.getState().newConversation(),
			},
			{
				key: "act-theme",
				label: `${m.common.theme}: ${prefs.theme === "dark" ? m.common.themeLight : m.common.themeDark}`,
				icon: "theme" as const,
				run: () => prefs.setTheme(prefs.theme === "dark" ? "light" : "dark"),
			},
			{
				key: "act-language",
				label: prefs.locale === "ar" ? m.common.languageNameEn : m.common.languageNameAr,
				icon: "language" as const,
				run: () => prefs.setLocale(prefs.locale === "ar" ? "en" : "ar"),
			},
			...sessionList.map((session) => ({
				key: `session-${session.sessionId}`,
				label: session.title ?? session.sessionId,
				icon: "desk" as const,
				run: () => void useSession.getState().switchTo(session.sessionId),
			})),
			...[...tasks.values()].map((task) => ({
				key: `task-${task.id}`,
				label: task.title,
				icon: "board" as const,
				run: go(`/chat?peek=task:${encodeURIComponent(task.id)}`),
			})),
			...deliverables.map((deliverable) => ({
				key: `deliverable-${deliverable.id}`,
				label: deliverable.id,
				icon: "deliverable" as const,
				run: go(`/chat?peek=deliverable:${encodeURIComponent(deliverable.id)}`),
			})),
		];
	}, [m, navigate, prefs, sessionList, board, pending, deliverables]);

	const matches = useMemo(() => {
		const filtered = query === "" ? items : items.filter((item) => fuzzy(item.label, query));
		return filtered.slice(0, 12);
	}, [items, query]);

	if (!open) return null;

	const pick = (item: JumpItem | undefined) => {
		if (!item) return;
		onClose();
		item.run();
	};

	const onKeyDown = (event: ReactKeyboardEvent) => {
		if (event.key === "ArrowDown") {
			event.preventDefault();
			setActive((current) => Math.min(current + 1, matches.length - 1));
		}
		if (event.key === "ArrowUp") {
			event.preventDefault();
			setActive((current) => Math.max(current - 1, 0));
		}
		if (event.key === "Enter") {
			event.preventDefault();
			pick(matches[active]);
		}
		if (event.key === "Escape") {
			event.preventDefault();
			onClose();
		}
	};

	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: backdrop click-to-close for the launcher overlay
		<div
			className={styles.overlay}
			onMouseDown={(event) => {
				if (event.target === event.currentTarget) onClose();
			}}
		>
			<div className={styles.panel} role="dialog" aria-modal="true" aria-label={m.jump.placeholder}>
				<input
					ref={inputRef}
					className={styles.input}
					value={query}
					placeholder={m.jump.placeholder}
					onChange={(event) => {
						setQuery(event.target.value);
						setActive(0);
					}}
					onKeyDown={onKeyDown}
					dir="auto"
				/>
				<div className={styles.list}>
					{matches.map((item, index) => {
						const Icon = item.icon ? ICONS[item.icon] : undefined;
						return (
							<button
								key={item.key}
								type="button"
								className={index === active ? `${styles.row} ${styles.rowActive}` : styles.row}
								onMouseEnter={() => setActive(index)}
								onClick={() => pick(item)}
							>
								{Icon && <Icon size={16} strokeWidth={1.75} aria-hidden="true" />}
								<span className={styles.label} dir="auto">
									{item.label}
								</span>
								{item.hint && <Kbd>{item.hint}</Kbd>}
							</button>
						);
					})}
				</div>
			</div>
		</div>
	);
}

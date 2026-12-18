import { Building2, MessageSquare, Settings, SquareKanban } from "lucide-react";
import { useEffect, useState } from "react";
import {
	Navigate,
	NavLink,
	Route,
	Routes,
	useLocation,
	useNavigate,
	useParams,
	useSearchParams,
} from "react-router-dom";
import styles from "./app.module.css";
import { Mark } from "./brand/Mark.tsx";
import { AttentionInbox } from "./components/AttentionInbox.tsx";
import { ContextPanel, type PanelTab, type Peek } from "./components/ContextPanel.tsx";
import { JumpPalette } from "./components/JumpPalette.tsx";
import { SessionsRail } from "./components/SessionsRail.tsx";
import { BoardScreen } from "./features/board/BoardScreen.tsx";
import { ChatScreen } from "./features/chat/ChatScreen.tsx";
import { OfficeScreen } from "./features/office/OfficeScreen.tsx";
import { SettingsScreen } from "./features/settings/SettingsScreen.tsx";
import { useMessages } from "./i18n/index.ts";
import { useBoard } from "./stores/board.ts";
import { useDialogs } from "./stores/dialogs.ts";
import { useMe } from "./stores/me.ts";
import { usePrefs } from "./stores/prefs.ts";
import { IconButton } from "./ui/Button.tsx";
import { Dialog } from "./ui/Dialog.tsx";
import { ToastRegion } from "./ui/ToastRegion.tsx";

/** One attention number everywhere: agent dialogs waiting + Board items waiting on me. */
function useAttention(): { dialogs: number; total: number } {
	const dialogCount = useDialogs((s) => s.queue.length);
	const pendingCount = useBoard((s) => s.pending.length);
	return { dialogs: dialogCount, total: dialogCount + pendingCount };
}

/**
 * Tab title prefix + favicon ownership contract: the static /favicon.svg owns
 * the tab at rest; a canvas-drawn mark with an amber dot takes over only
 * while something needs the human, and the static icon is restored at zero.
 */
function useAttentionChrome(count: number): void {
	useEffect(() => {
		document.title = count > 0 ? `(${count}) open-dmo` : "open-dmo";
		let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
		if (!link) {
			link = document.createElement("link");
			link.rel = "icon";
			document.head.appendChild(link);
		}
		if (count === 0) {
			link.href = "/favicon.svg";
			return;
		}
		const canvas = document.createElement("canvas");
		canvas.width = 32;
		canvas.height = 32;
		const draw = canvas.getContext("2d");
		if (!draw) return;
		const dark = typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: dark)").matches;
		// Bowl + stem from assets/brand/glyph-kit/open-dmo-glyph.svg, 1000 -> 32;
		// the fall-lines do not survive favicon size.
		const s = 32 / 1000;
		draw.fillStyle = dark ? "#f2f2f2" : "#0c0c0c";
		draw.beginPath();
		draw.arc(205 * s, 635 * s, 170 * s, 0, Math.PI * 2);
		draw.fill();
		draw.fillRect(365 * s, 190 * s, 165 * s, 615 * s);
		draw.clearRect(420 * s, 245 * s, 55 * s, 505 * s);
		draw.fillStyle = "#f0c674";
		draw.beginPath();
		draw.arc(25, 7, 7, 0, Math.PI * 2);
		draw.fill();
		link.href = canvas.toDataURL("image/png");
	}, [count]);
}

function TaskRedirect() {
	const { taskId = "" } = useParams();
	return <Navigate to={`/chat?peek=task:${encodeURIComponent(taskId)}`} replace />;
}

function DeliverableRedirect() {
	const { deliverableId = "" } = useParams();
	return <Navigate to={`/chat?peek=deliverable:${encodeURIComponent(deliverableId)}`} replace />;
}

function parsePeek(raw: string | null): Peek | undefined {
	// A malformed percent escape in the hash must reject the peek, not take
	// the whole shell down mid-render.
	try {
		if (raw?.startsWith("task:")) return { kind: "task", id: decodeURIComponent(raw.slice(5)) };
		if (raw?.startsWith("deliverable:")) return { kind: "deliverable", id: decodeURIComponent(raw.slice(12)) };
	} catch {
		return undefined;
	}
	return undefined;
}

export function App() {
	const m = useMessages();
	const me = useMe();
	const attention = useAttention();
	const location = useLocation();
	const navigate = useNavigate();
	const [searchParams, setSearchParams] = useSearchParams();
	const [jumpOpen, setJumpOpen] = useState(false);
	useAttentionChrome(attention.total);

	useEffect(() => {
		void useMe.getState().bootstrap();
	}, []);

	// The keyboard layer: ⌘K launcher, / focuses the composer, g-then-b/c
	// go-tos. Single-letter keys never fire while typing.
	useEffect(() => {
		let pendingG = false;
		let gTimer: ReturnType<typeof setTimeout> | undefined;
		const onKey = (event: KeyboardEvent) => {
			if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
				event.preventDefault();
				setJumpOpen((current) => !current);
				return;
			}
			const target = event.target as HTMLElement | null;
			const typing =
				target !== null &&
				(target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
			if (typing || event.ctrlKey || event.metaKey || event.altKey) return;
			if (event.key === "/") {
				const composer = document.querySelector<HTMLTextAreaElement>("[data-opendmo-composer]");
				if (composer) {
					event.preventDefault();
					composer.focus();
				}
				return;
			}
			if (pendingG) {
				pendingG = false;
				if (gTimer) clearTimeout(gTimer);
				if (event.key === "b") navigate("/board");
				if (event.key === "c") navigate("/chat");
				return;
			}
			if (event.key === "g") {
				pendingG = true;
				gTimer = setTimeout(() => {
					pendingG = false;
				}, 800);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [navigate]);

	if (me.status === "loading") {
		return (
			<output className={styles.loading} aria-busy="true" aria-label={m.common.loading}>
				<Mark size={48} animate="metronome" />
			</output>
		);
	}
	if (me.status !== "ready") {
		return <JoinGuidance unjoined={me.status === "unjoined"} detail={me.error} />;
	}

	const peek = parsePeek(searchParams.get("peek"));
	const panelParam = searchParams.get("panel");
	const panelTab: PanelTab = panelParam === "deliverables" || panelParam === "activity" ? panelParam : "work";
	const dialogParam = searchParams.get("dialog");
	const isBoard = location.pathname === "/board";

	const setParam = (key: string, value?: string) => {
		const next = new URLSearchParams(searchParams);
		if (value === undefined) next.delete(key);
		else next.set(key, value);
		setSearchParams(next);
	};

	return (
		<div className={styles.shell}>
			{/* The routes only translate old deep links into shell state. */}
			<Routes>
				<Route path="/" element={<Navigate to="/chat" replace />} />
				<Route path="/home" element={<Navigate to="/chat" replace />} />
				<Route path="/activity" element={<Navigate to="/chat?panel=activity" replace />} />
				<Route path="/deliverables" element={<Navigate to="/chat?panel=deliverables" replace />} />
				<Route path="/office" element={<Navigate to="/chat?dialog=office" replace />} />
				<Route path="/settings" element={<Navigate to="/chat?dialog=settings" replace />} />
				<Route path="/tasks/:taskId" element={<TaskRedirect />} />
				<Route path="/deliverables/:deliverableId" element={<DeliverableRedirect />} />
				<Route path="/chat" element={null} />
				<Route path="/board" element={null} />
				<Route path="*" element={<Navigate to="/chat" replace />} />
			</Routes>
			<aside className={styles.rail}>
				<div className={styles.brand}>
					<Mark size={24} />
					<span className={styles.wordmark}>{m.appName}</span>
				</div>
				<nav className={styles.nav}>
					<NavLink
						to="/chat"
						className={({ isActive }) =>
							isActive ? `${styles.navItem} ${styles.navItemActive}` : styles.navItem
						}
					>
						<span className={styles.navLabel}>
							<MessageSquare size={16} strokeWidth={1.75} aria-hidden="true" />
							{m.nav.chat}
						</span>
						{attention.dialogs > 0 && <span className={styles.navBadge}>{attention.dialogs}</span>}
					</NavLink>
					<NavLink
						to="/board"
						className={({ isActive }) =>
							isActive ? `${styles.navItem} ${styles.navItemActive}` : styles.navItem
						}
					>
						<span className={styles.navLabel}>
							<SquareKanban size={16} strokeWidth={1.75} aria-hidden="true" />
							{m.nav.board}
						</span>
					</NavLink>
				</nav>
				<SessionsRail />
				<AttentionInbox />
				<div className={styles.railSpacer} />
				<div className={styles.footer}>
					<span className={styles.meName} dir="auto">
						{me.me?.name}
					</span>
					<div className={styles.footerRow}>
						<IconButton
							aria-label={m.nav.office}
							title={m.nav.office}
							onClick={() => setParam("dialog", "office")}
						>
							<Building2 size={16} strokeWidth={1.75} aria-hidden="true" />
						</IconButton>
						<IconButton
							aria-label={m.nav.settings}
							title={m.nav.settings}
							onClick={() => setParam("dialog", "settings")}
						>
							<Settings size={16} strokeWidth={1.75} aria-hidden="true" />
						</IconButton>
						<LanguageToggle />
					</div>
				</div>
			</aside>
			<div className={styles.main}>
				{/* The desk never unmounts: transcript scroll + composer state survive. */}
				<div className={styles.desk} hidden={isBoard}>
					<ChatScreen />
				</div>
				{!isBoard && (
					<ContextPanel
						tab={panelTab}
						onTabChange={(tab) => setParam("panel", tab === "work" ? undefined : tab)}
						peek={peek}
						onClosePeek={() => setParam("peek", undefined)}
					/>
				)}
				{isBoard && (
					<main className={styles.fullView}>
						<BoardScreen />
					</main>
				)}
			</div>
			{dialogParam === "office" && (
				<Dialog open onClose={() => setParam("dialog", undefined)} title={m.nav.office} width={720}>
					<OfficeScreen />
				</Dialog>
			)}
			{dialogParam === "settings" && (
				<Dialog open onClose={() => setParam("dialog", undefined)} title={m.nav.settings} width={640}>
					<SettingsScreen />
				</Dialog>
			)}
			<JumpPalette open={jumpOpen} onClose={() => setJumpOpen(false)} />
			<ToastRegion />
		</div>
	);
}

/** The unjoined / broken-layer screen: brand mark + the one CLI move. */
function JoinGuidance({ unjoined, detail }: { unjoined: boolean; detail?: string }) {
	const m = useMessages();
	const [copied, setCopied] = useState(false);
	const command = "opendmo employee create";
	return (
		<div className={styles.loading}>
			<div className={styles.joinCard}>
				<Mark size={48} />
				<h1 className={styles.joinTitle}>{unjoined ? m.join.title : m.join.errorTitle}</h1>
				<LanguageToggle />
				{unjoined ? (
					<>
						<p className={styles.joinBody}>{m.join.body}</p>
						<code className={styles.joinCommand} dir="ltr">
							{command}
						</code>
						<div className={styles.joinActions}>
							<button
								type="button"
								className={styles.langToggle}
								onClick={() => {
									void navigator.clipboard?.writeText(command).then(() => {
										setCopied(true);
										setTimeout(() => setCopied(false), 1500);
									});
								}}
							>
								{copied ? m.join.copied : m.join.copyCommand}
							</button>
						</div>
						<p className={styles.joinBody}>{m.join.commandHint}</p>
					</>
				) : (
					<>
						{detail && (
							<p className={styles.joinBody} dir="ltr">
								{detail}
							</p>
						)}
						<button type="button" className={styles.langToggle} onClick={() => void useMe.getState().bootstrap()}>
							{m.join.retry}
						</button>
					</>
				)}
			</div>
		</div>
	);
}

function LanguageToggle() {
	const m = useMessages();
	const locale = usePrefs((s) => s.locale);
	const setLocale = usePrefs((s) => s.setLocale);
	const next = locale === "ar" ? "en" : "ar";
	const label = locale === "ar" ? m.common.languageNameEn : m.common.languageNameAr;
	return (
		<button type="button" className={styles.langToggle} onClick={() => setLocale(next)}>
			{label}
		</button>
	);
}

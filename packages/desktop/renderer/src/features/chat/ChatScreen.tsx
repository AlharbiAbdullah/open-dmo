import { useVirtualizer } from "@tanstack/react-virtual";
import { Check, ChevronDown, Copy, EllipsisVertical, LoaderCircle, X } from "lucide-react";
import { Fragment, memo, type KeyboardEvent as ReactKeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Mark } from "../../brand/Mark.tsx";
import { Markdown } from "../../components/Markdown.tsx";
import { Bdi } from "../../i18n/bidi.tsx";
import { useLocale, useMessages } from "../../i18n/index.ts";
import { dualCalendarDate } from "../../lib/dates.ts";
import { deliverableOf, toolActionLabel, toolLine } from "../../lib/presentation/tools.ts";
import { tierLabel } from "../../lib/presentation/vocabulary.ts";
import { useDialogs } from "../../stores/dialogs.ts";
import { useMe } from "../../stores/me.ts";
import { type TranscriptItem, useActiveSlice, useSession } from "../../stores/session.ts";
import { Menu } from "../../ui/Menu.tsx";
import { SegmentedControl } from "../../ui/SegmentedControl.tsx";
import styles from "./ChatScreen.module.css";
import { DialogCard } from "./DialogCard.tsx";

/** HH:MM in Latin digits — timestamps are technical furniture, per the digit policy. */
function timeOf(ts: number): string {
	const date = new Date(ts);
	return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

type ToolItem = TranscriptItem & { kind: "tool" };

type RenderNode =
	| { type: "row"; item: TranscriptItem; showLabel: boolean }
	| { type: "tools"; key: string; tools: ToolItem[] };

function itemTs(item: TranscriptItem | undefined): number | undefined {
	if (!item) return undefined;
	return item.kind === "tool" ? (item.endTs ?? item.startTs) : item.ts;
}

/** Group consecutive tool items into one activity block; decide gutter labels. */
function toRenderNodes(items: TranscriptItem[]): RenderNode[] {
	const nodes: RenderNode[] = [];
	let previous: TranscriptItem | undefined;
	for (const item of items) {
		if (item.kind === "tool") {
			const last = nodes.at(-1);
			if (last?.type === "tools") last.tools.push(item);
			else nodes.push({ type: "tools", key: item.key, tools: [item] });
		} else {
			const ts = itemTs(item);
			const previousTs = itemTs(previous);
			const gap = ts !== undefined && previousTs !== undefined ? ts - previousTs : Number.POSITIVE_INFINITY;
			const showLabel = previous?.kind !== item.kind || gap > 3 * 60_000;
			nodes.push({ type: "row", item, showLabel });
		}
		previous = item;
	}
	return nodes;
}

export function ChatScreen() {
	const m = useMessages();
	const slice = useActiveSlice();
	const dialogs = useDialogs();
	const activeSessionId = useSession((s) => s.activeSessionId);
	const bottom = useRef<HTMLDivElement>(null);
	const transcriptRef = useRef<HTMLDivElement>(null);
	// Follow the stream only while the reader is at (or near) the bottom;
	// scrolling up to reread must never be yanked back down.
	const pinned = useRef(true);
	const [showJump, setShowJump] = useState(false);

	useEffect(() => {
		useDialogs.getState().wire();
		void useSession.getState().start();
	}, []);

	const onTranscriptScroll = () => {
		const el = transcriptRef.current;
		if (!el) return;
		pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 80;
		setShowJump(!pinned.current);
	};

	// biome-ignore lint/correctness/useExhaustiveDependencies: scroll follows new content
	useEffect(() => {
		if (pinned.current) bottom.current?.scrollIntoView({ block: "end" });
	}, [slice.items, slice.live, dialogs.queue]);

	// The engine's own rule is the safety floor; this guard just stops an
	// accidental tab close while an approval or a turn is in flight.
	useEffect(() => {
		const guard = (event: BeforeUnloadEvent) => {
			const state = useSession.getState();
			const active = state.activeSessionId ? state.sessions[state.activeSessionId] : undefined;
			if (useDialogs.getState().queue.length > 0 || active?.streaming) {
				event.preventDefault();
			}
		};
		window.addEventListener("beforeunload", guard);
		return () => window.removeEventListener("beforeunload", guard);
	}, []);

	const jumpToLatest = () => {
		pinned.current = true;
		setShowJump(false);
		bottom.current?.scrollIntoView({ block: "end" });
	};

	// Same-process IPC has no connection state; the only banner-worthy signals
	// are per-session: the child exited, or the session failed to start.
	const banner =
		slice.error === "session-exited" ? m.chat.sessionExited : slice.error ? m.chat.startFailed : undefined;

	const sessionQueue = dialogs.queue.filter((dialog) => dialog.sessionId === activeSessionId);
	const activeDialog = sessionQueue[0];
	const nodes = useMemo(() => toRenderNodes(slice.items), [slice.items]);
	const isEmpty = slice.items.length === 0 && !slice.live && !slice.streaming && !activeDialog;

	// Windowed history: only the visible transcript rows render; the live
	// message, working line, and approval card flow after the window.
	const virtualizer = useVirtualizer({
		count: nodes.length,
		getScrollElement: () => transcriptRef.current,
		estimateSize: () => 96,
		overscan: 10,
	});

	return (
		<div className={styles.screen}>
			<SessionHeader
				streaming={slice.streaming}
				startedAt={slice.startedAt}
				needsYou={sessionQueue.length > 0}
				modeStatus={slice.modeStatus}
				modePending={slice.modePending}
			/>
			{banner && (
				<output className={styles.banner}>
					{banner}
					{/* A dead session is never a dead end: restart in place. */}
					<button
						type="button"
						className={styles.bannerAction}
						onClick={() => void useSession.getState().newConversation()}
					>
						{m.chat.newConversation}
					</button>
				</output>
			)}
			<div className={styles.transcript} ref={transcriptRef} onScroll={onTranscriptScroll}>
				{isEmpty && <EmptyState />}
				{nodes.length > 0 && (
					<div className={styles.virtualSpace} style={{ blockSize: virtualizer.getTotalSize() }}>
						{virtualizer.getVirtualItems().map((virtualRow) => {
							const node = nodes[virtualRow.index];
							return (
								<div
									key={node.type === "tools" ? node.key : node.item.key}
									data-index={virtualRow.index}
									ref={virtualizer.measureElement}
									className={styles.virtualRow}
									style={{ transform: `translateY(${virtualRow.start}px)` }}
								>
									{node.type === "tools" ? (
										<ToolGroup tools={node.tools} />
									) : (
										<TranscriptRow item={node.item} showLabel={node.showLabel} />
									)}
								</div>
							);
						})}
					</div>
				)}
				{slice.live && <LiveRow />}
				{slice.streaming && <WorkingLine startedAt={slice.startedAt} items={slice.items} />}
				{activeDialog && (
					<DialogCard key={activeDialog.payload.id} dialog={activeDialog} queueDepth={sessionQueue.length} />
				)}
				<div ref={bottom} />
			</div>
			{showJump && (
				<button
					type="button"
					className={sessionQueue.length > 0 ? `${styles.jump} ${styles.jumpAttention}` : styles.jump}
					onClick={jumpToLatest}
				>
					<ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" />
					{m.chat.jumpToLatest}
				</button>
			)}
			{slice.steerQueue.length > 0 && (
				<div className={styles.steerRow} title={m.chat.queuedSteer}>
					{slice.steerQueue.map((text, index) => (
						<span key={`${index}-${text.slice(0, 16)}`} className={styles.steerChip} dir="auto">
							{text}
						</span>
					))}
				</div>
			)}
			<Composer sessionId={activeSessionId} streaming={slice.streaming} locked={activeDialog !== undefined} />
		</div>
	);
}

function SessionHeader({
	streaming,
	startedAt,
	needsYou,
	modeStatus,
	modePending,
}: {
	streaming: boolean;
	startedAt?: number;
	needsYou: boolean;
	modeStatus: string;
	modePending: boolean;
}) {
	const m = useMessages();
	const locale = useLocale();
	const me = useMe((s) => s.me);
	const setMode = useSession((s) => s.setMode);
	const agent = me?.agents[0];
	const isAct = modeStatus.startsWith("act");
	// "act · balanced (policy ceiling)" -> localized tier chip text.
	const tierRaw = modeStatus.split("·")[1]?.trim() ?? "";
	const clamped = tierRaw.endsWith("(policy ceiling)");
	const tierName = tierRaw.replace("(policy ceiling)", "").trim();
	const tierText = tierName ? `${tierLabel(tierName, locale)}${clamped ? ` (${m.mode.policyCeiling})` : ""}` : "";

	return (
		<div className={styles.header}>
			<div className={styles.identity}>
				<span className={styles.agentName} dir="auto">
					{m.nav.chat}
				</span>
				{agent && (
					<span className={styles.agentMeta}>
						<Bdi>{agent.capabilityName ?? agent.capabilityId}</Bdi>
						{agent.departmentName ? ` · ${agent.departmentName}` : ""}
					</span>
				)}
			</div>
			<div className={styles.statusChip}>
				{needsYou ? (
					<span className={styles.statusNeedsYou}>{m.agentStatus.needsYou}</span>
				) : streaming ? (
					<span className={styles.statusWorking}>
						{m.agentStatus.working}
						{startedAt !== undefined && <ElapsedClock since={startedAt} />}
					</span>
				) : (
					<span className={styles.statusIdle}>{m.agentStatus.idle}</span>
				)}
			</div>
			<div className={styles.headerEnd}>
				{isAct && tierText && (
					<span className={styles.tierChip} title={m.mode.actHint} dir="auto">
						{tierText}
					</span>
				)}
				<SegmentedControl
					value={isAct ? "act" : "ask"}
					disabled={streaming || modePending}
					onChange={(mode) => setMode(mode)}
					options={[
						{ value: "ask", label: m.mode.ask },
						{ value: "act", label: m.mode.act },
					]}
				/>
				<Menu
					ariaLabel={m.chat.newConversation}
					trigger={<EllipsisVertical size={16} strokeWidth={1.75} aria-hidden="true" />}
					items={[
						{
							key: "new",
							label: m.chat.newConversation,
							onSelect: () => void useSession.getState().newConversation(),
						},
					]}
				/>
			</div>
		</div>
	);
}

function ElapsedClock({ since }: { since: number }) {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, []);
	const seconds = Math.max(0, Math.floor((now - since) / 1000));
	const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
	const ss = String(seconds % 60).padStart(2, "0");
	return (
		<span className={styles.elapsed} dir="ltr">
			{mm}:{ss}
		</span>
	);
}

function EmptyState() {
	const m = useMessages();
	const locale = useLocale();
	const me = useMe((s) => s.me);
	const sendPrompt = useSession((s) => s.sendPrompt);
	const today = dualCalendarDate(locale, new Date());
	return (
		<div className={styles.empty}>
			<div className={styles.emptyMark} aria-hidden="true">
				<Mark size={280} />
			</div>
			<div className={styles.letterhead}>
				<div className={styles.letterheadRule} />
				{me && (
					<h2 className={styles.greeting} dir="auto">
						{me.name}
					</h2>
				)}
				<p className={styles.date}>
					{today.primary}
					<span className={styles.hijri}> · {today.secondary}</span>
				</p>
				<h3 className={styles.emptyTitle}>{m.chat.emptyTitle}</h3>
				<p className={styles.emptyBody}>{m.chat.emptyBody}</p>
				<div className={styles.starters}>
					{[m.chat.starter1, m.chat.starter2, m.chat.starter3].map((starter) => (
						<button key={starter} type="button" className={styles.starter} onClick={() => sendPrompt(starter)}>
							{starter}
						</button>
					))}
				</div>
			</div>
		</div>
	);
}

/** The one streaming message — sole subscriber of the token flood. */
function LiveRow() {
	const live = useSession((s) => (s.activeSessionId ? s.sessions[s.activeSessionId]?.live : undefined));
	if (!live) return null;
	return (
		<div className={styles.agentBlock} dir="auto">
			<div className={styles.prose}>
				<Markdown text={live.text} />
				<span className={styles.caret} aria-hidden="true" />
			</div>
		</div>
	);
}

function WorkingLine({ startedAt, items }: { startedAt?: number; items: TranscriptItem[] }) {
	const m = useMessages();
	const locale = useLocale();
	const stop = useSession((s) => s.stop);
	const running = [...items].reverse().find((item) => item.kind === "tool" && item.status === "running");
	const verb = running?.kind === "tool" ? toolLine(locale, running.toolName, running.args) : m.chat.working;
	return (
		<div className={styles.workingLine}>
			<span className={styles.workingVerb}>{verb}</span>
			{startedAt !== undefined && <ElapsedClock since={startedAt} />}
			<button type="button" className={styles.workingStop} onClick={stop}>
				{m.chat.stop}
			</button>
		</div>
	);
}

const TranscriptRow = memo(function TranscriptRow({ item, showLabel }: { item: TranscriptItem; showLabel: boolean }) {
	const m = useMessages();
	const locale = useLocale();
	switch (item.kind) {
		case "user":
			return (
				<div className={styles.userBlock} dir="auto">
					{showLabel && (
						<span className={styles.gutter}>
							{m.chat.you}
							{item.ts !== undefined && <span className={styles.rowTime}>{timeOf(item.ts)}</span>}
						</span>
					)}
					<div className={styles.userText}>{item.text}</div>
				</div>
			);
		case "assistant":
			return (
				<div className={styles.agentBlock} dir="auto">
					{showLabel && (
						<span className={styles.gutter}>
							{m.nav.chat}
							{item.ts !== undefined && <span className={styles.rowTime}>{timeOf(item.ts)}</span>}
						</span>
					)}
					<div className={styles.prose}>
						<Markdown text={item.text} />
					</div>
					<CopyAction text={item.text} />
				</div>
			);
		case "system": {
			const toneClass =
				item.tone === "warning" ? styles.systemWarning : item.tone === "error" ? styles.systemError : "";
			return (
				<div className={toneClass ? `${styles.systemLine} ${toneClass}` : styles.systemLine} dir="auto">
					{item.text}
				</div>
			);
		}
		case "dialogRecord": {
			const action = item.toolName ? toolActionLabel(locale, item.toolName) : "";
			const label =
				item.outcome === "allowed"
					? `${m.dialogs.allowed} ${action}`
					: item.outcome === "denied"
						? `${m.dialogs.denied} ${action}`
						: m.dialogs.expired;
			return (
				<div className={styles.dialogRecord}>
					{label}
					{item.ts !== undefined && <span className={styles.rowTime}>{timeOf(item.ts)}</span>}
				</div>
			);
		}
		default:
			return null;
	}
});

function CopyAction({ text }: { text: string }) {
	const m = useMessages();
	const [copied, setCopied] = useState(false);
	return (
		<button
			type="button"
			className={styles.copy}
			onClick={() => {
				void navigator.clipboard?.writeText(text).then(() => {
					setCopied(true);
					setTimeout(() => setCopied(false), 1500);
				});
			}}
		>
			{copied ? (
				<Check size={13} strokeWidth={1.75} aria-hidden="true" />
			) : (
				<Copy size={13} strokeWidth={1.75} aria-hidden="true" />
			)}
			{copied ? m.chat.copied : m.chat.copy}
		</button>
	);
}

/** Mono target token for a tool chip (path, query, id) — LTR island. */
function toolTarget(args?: Record<string, unknown>): string | undefined {
	for (const key of ["path", "query", "id", "task", "view"]) {
		const value = args?.[key];
		if (typeof value === "string" && value.length > 0) return value;
	}
	return undefined;
}

const ToolGroup = memo(function ToolGroup({ tools }: { tools: ToolItem[] }) {
	const locale = useLocale();
	const anyRunning = tools.some((tool) => tool.status === "running");
	const [expanded, setExpanded] = useState(false);
	const open = anyRunning || expanded || tools.length === 1;
	const done = tools.filter((tool) => tool.status !== "running").length;
	const seconds =
		tools.length > 0 && tools[0].startTs !== undefined
			? Math.max(...tools.map((tool) => tool.endTs ?? tool.startTs ?? 0)) - tools[0].startTs
			: undefined;

	if (!open) {
		return (
			<button type="button" className={styles.toolSummary} aria-expanded="false" onClick={() => setExpanded(true)}>
				<Check size={14} strokeWidth={1.75} aria-hidden="true" />
				<span className={styles.toolSummaryText} dir="ltr">
					{done} · {seconds !== undefined ? `${Math.max(1, Math.round(seconds / 1000))}s` : ""}
				</span>
				<ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" />
			</button>
		);
	}
	return (
		<div className={styles.toolGroup}>
			{tools.length > 1 && !anyRunning && (
				<button
					type="button"
					className={styles.toolCollapse}
					aria-expanded="true"
					onClick={() => setExpanded(false)}
				>
					<ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" className={styles.chevronOpen} />
				</button>
			)}
			{tools.map((tool) => (
				<ToolChip key={tool.key} tool={tool} locale={locale} />
			))}
		</div>
	);
});

function ToolChip({ tool, locale }: { tool: ToolItem; locale: ReturnType<typeof useLocale> }) {
	const [open, setOpen] = useState(false);
	const target = toolTarget(tool.args);
	const seconds =
		tool.startTs !== undefined && tool.endTs !== undefined
			? `${Math.max(0.1, (tool.endTs - tool.startTs) / 1000).toFixed(1)}s`
			: undefined;
	const mark =
		tool.status === "running" ? (
			<LoaderCircle size={14} strokeWidth={1.75} className={styles.spin} aria-hidden="true" />
		) : tool.status === "ok" ? (
			<Check size={14} strokeWidth={1.75} aria-hidden="true" />
		) : (
			<X size={14} strokeWidth={1.75} aria-hidden="true" />
		);
	return (
		<div className={tool.status === "error" ? `${styles.tool} ${styles.toolError}` : styles.tool}>
			<button type="button" className={styles.toolLine} aria-expanded={open} onClick={() => setOpen(!open)}>
				<span className={styles.toolMark}>{mark}</span>
				<span className={styles.toolNarration}>{toolLine(locale, tool.toolName, tool.args)}</span>
				{target && (
					<span className={styles.toolTarget} dir="ltr">
						{target}
					</span>
				)}
				{seconds && (
					<span className={styles.toolElapsed} dir="ltr">
						{seconds}
					</span>
				)}
			</button>
			{open && <ToolDetail tool={tool} />}
		</div>
	);
}

function ToolDetail({ tool }: { tool: ToolItem }) {
	const content = typeof tool.args?.content === "string" ? tool.args.content : undefined;
	const preview = content?.split("\n") ?? [];
	const argEntries = Object.entries(tool.args ?? {}).filter(([key]) => key !== "content");
	const deliverable =
		tool.toolName === "filesystem.write" && typeof tool.args?.path === "string"
			? deliverableOf(tool.args.path)
			: undefined;
	return (
		<div className={styles.toolDetail} dir="ltr">
			{argEntries.length > 0 && (
				<dl className={styles.toolArgs}>
					{argEntries.map(([key, value]) => (
						<Fragment key={key}>
							<dt>{key}</dt>
							<dd>{typeof value === "string" ? value : JSON.stringify(value)}</dd>
						</Fragment>
					))}
				</dl>
			)}
			{content !== undefined && (
				<pre className={styles.toolPane}>
					{preview.slice(0, 8).join("\n")}
					{preview.length > 8 ? `\n… (${preview.length})` : ""}
				</pre>
			)}
			{tool.resultText && <pre className={styles.toolPane}>{tool.resultText}</pre>}
			{deliverable && (
				<Link className={styles.toolLink} to={`/chat?peek=deliverable:${encodeURIComponent(deliverable)}`}>
					{deliverable}
				</Link>
			)}
		</div>
	);
}

function Composer({ sessionId, streaming, locked }: { sessionId?: string; streaming: boolean; locked: boolean }) {
	const m = useMessages();
	const [draft, setDraft] = useState("");
	const areaRef = useRef<HTMLTextAreaElement>(null);
	const sendPrompt = useSession((s) => s.sendPrompt);
	const stop = useSession((s) => s.stop);

	const draftKey = sessionId ? `opendmo-draft-${sessionId}` : undefined;

	useEffect(() => {
		if (!draftKey) return;
		try {
			setDraft(localStorage.getItem(draftKey) ?? "");
		} catch {
			setDraft("");
		}
	}, [draftKey]);

	const persist = (value: string) => {
		setDraft(value);
		if (!draftKey) return;
		try {
			if (value === "") localStorage.removeItem(draftKey);
			else localStorage.setItem(draftKey, value);
		} catch {
			// storage unavailable — the draft lives in memory only
		}
	};

	const autoSize = () => {
		const el = areaRef.current;
		if (!el) return;
		el.style.blockSize = "auto";
		el.style.blockSize = `${Math.min(el.scrollHeight, 200)}px`;
	};

	const submit = () => {
		const text = draft.trim();
		if (!text || !sessionId || locked) return;
		// The store sends first and reports; a frame that never left keeps the
		// draft in the composer instead of silently vanishing.
		if (!sendPrompt(text)) return;
		persist("");
		requestAnimationFrame(autoSize);
	};

	const onKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
		if (event.key === "Enter" && !event.shiftKey) {
			event.preventDefault();
			submit();
		}
	};

	const showStop = streaming && draft.trim() === "";
	return (
		<form
			className={styles.composer}
			onSubmit={(event) => {
				event.preventDefault();
				submit();
			}}
		>
			<textarea
				ref={areaRef}
				data-opendmo-composer
				className={styles.input}
				value={draft}
				rows={1}
				onChange={(event) => {
					persist(event.target.value);
					autoSize();
				}}
				onKeyDown={onKeyDown}
				placeholder={locked ? m.dialogs.leaveGuard : m.chat.composerPlaceholder}
				disabled={sessionId === undefined || locked}
				dir="auto"
			/>
			{showStop ? (
				<button type="button" className={styles.stop} onClick={stop}>
					{m.chat.stop}
				</button>
			) : (
				<button
					type="submit"
					className={styles.send}
					disabled={sessionId === undefined || locked || draft.trim() === ""}
				>
					{m.chat.send}
				</button>
			)}
		</form>
	);
}

import { diffLines } from "diff";
import { type FormEvent, type KeyboardEvent as ReactKeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useMessages } from "../../i18n/index.ts";
import { toolActionLabel } from "../../lib/presentation/tools.ts";
import type { QueuedDialog } from "../../stores/dialogs.ts";
import { useDialogs } from "../../stores/dialogs.ts";
import { Kbd } from "../../ui/Kbd.tsx";
import styles from "./DialogCard.module.css";

/**
 * One blocking dialog from the agent side, rendered as a stationery card in
 * the chat flow: confirm (the approval), select, input, editor. Destructive
 * confirms wear the heavy variant: red band, explicit note, Deny-first focus,
 * and a short enable delay so the dangerous button cannot be clicked by
 * reflex. Confirms answer to the A / D keys; resolution drops a permanent
 * audit row into the transcript (dialogs store).
 */
export function DialogCard({ dialog, queueDepth = 1 }: { dialog: QueuedDialog; queueDepth?: number }) {
	const m = useMessages();
	const locale = useLocale();
	const answer = useDialogs((s) => s.answer);
	const destructive = dialog.meta?.destructive === true;
	const [armed, setArmed] = useState(!destructive);
	const [value, setValue] = useState(dialog.payload.method === "editor" ? (dialog.payload.prefill ?? "") : "");
	const [showDetails, setShowDetails] = useState(false);
	const cardRef = useRef<HTMLElement>(null);
	const denyRef = useRef<HTMLButtonElement>(null);

	useEffect(() => {
		if (armed) return;
		const timer = setTimeout(() => setArmed(true), 600);
		return () => clearTimeout(timer);
	}, [armed]);

	// The card is the workplace: focus lands on it (Deny first when
	// destructive) so the A / D accelerators work immediately.
	useEffect(() => {
		if (destructive) denyRef.current?.focus();
		else cardRef.current?.focus();
	}, [destructive]);

	const payload = dialog.payload;
	const isConfirm = payload.method === "confirm";
	const title =
		isConfirm && dialog.meta?.reasonCode
			? m.dialogs.agentWants({ action: toolActionLabel(locale, dialog.meta.reasonCode) })
			: "title" in payload
				? payload.title
				: m.dialogs.agentNeedsYou;
	const prose = dialog.meta?.prose ?? (isConfirm ? payload.message : undefined);
	const tier = dialog.meta?.params?.tier;
	const sentence = prose?.split("\n")[0];
	const evidence = dialog.meta?.payload;
	const evidenceContent = typeof evidence?.content === "string" ? evidence.content : undefined;
	const evidenceRows = Object.entries(evidence ?? {}).filter(
		([key, value]) => key !== "content" && typeof value === "string",
	) as Array<[string, string]>;

	const allow = () => {
		if (!armed) return;
		answer(dialog, { id: payload.id, confirmed: true });
	};
	const deny = () => answer(dialog, { id: payload.id, confirmed: false });

	const onKeyDown = (event: ReactKeyboardEvent) => {
		if (!isConfirm) return;
		const target = event.target as HTMLElement;
		if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") return;
		if (event.key === "a" || event.key === "A") {
			event.preventDefault();
			allow();
		}
		if (event.key === "d" || event.key === "D") {
			event.preventDefault();
			deny();
		}
	};

	const submitValue = (event: FormEvent) => {
		event.preventDefault();
		answer(dialog, { id: payload.id, value });
	};

	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: A/D keyboard accelerators for the focused approval card
		<section
			ref={cardRef}
			className={destructive ? `${styles.card} ${styles.destructive}` : styles.card}
			aria-live="polite"
			tabIndex={-1}
			onKeyDown={onKeyDown}
		>
			<div className={styles.kicker}>
				<span className={destructive ? `${styles.tag} ${styles.tagDanger}` : styles.tag}>{m.dialogs.approval}</span>
				{tier && (
					<span className={styles.tierChip} dir="ltr">
						{tier}
					</span>
				)}
				{queueDepth > 1 && (
					<span className={styles.queuePosition} dir="ltr">
						1 / {queueDepth}
					</span>
				)}
			</div>
			<h3 className={styles.title} dir="auto">
				{title}
			</h3>
			{sentence && sentence !== title && (
				<p className={styles.sentence} dir="auto">
					{sentence}
				</p>
			)}
			{destructive && <p className={styles.destructiveNote}>{m.dialogs.destructiveNote}</p>}
			{tier === "balanced" && <p className={styles.consequence}>{m.dialogs.wontAskAgain}</p>}

			{isConfirm && evidenceRows.length > 0 && (
				<dl className={styles.evidenceRows} dir="ltr">
					{evidenceRows.map(([key, value]) => (
						<EvidenceRow key={key} name={key} value={value} />
					))}
				</dl>
			)}
			{isConfirm && evidenceContent !== undefined && (
				<>
					<WriteDiff before={dialog.meta?.before} after={evidenceContent} />
					{(dialog.meta?.beforeTruncated === true || dialog.meta?.payloadTruncated?.includes("content")) && (
						<p className={styles.expires}>{m.dialogs.evidenceTruncated}</p>
					)}
					{dialog.meta?.beforeUnavailable === true && (
						<p className={styles.expires}>{m.dialogs.beforeUnavailable}</p>
					)}
				</>
			)}
			{isConfirm && dialog.expiresAt !== undefined && <ExpiresIn at={dialog.expiresAt} />}

			{isConfirm && (
				<div className={styles.buttons}>
					<button ref={denyRef} type="button" className={styles.deny} onClick={deny}>
						{m.dialogs.deny}
						<Kbd>D</Kbd>
					</button>
					<button
						type="button"
						className={destructive ? styles.allowDestructive : styles.allow}
						disabled={!armed}
						onClick={allow}
					>
						{destructive ? m.dialogs.destructiveAllow : m.dialogs.allow}
						<Kbd>A</Kbd>
					</button>
				</div>
			)}

			{payload.method === "select" && (
				<div className={styles.options}>
					{payload.options.map((option) => (
						<button
							key={option}
							type="button"
							className={styles.option}
							onClick={() => answer(dialog, { id: payload.id, value: option })}
						>
							{option}
						</button>
					))}
					<button
						type="button"
						className={styles.deny}
						onClick={() => answer(dialog, { id: payload.id, cancelled: true })}
					>
						{m.task.cancel}
					</button>
				</div>
			)}

			{(payload.method === "input" || payload.method === "editor") && (
				<form className={styles.inputForm} onSubmit={submitValue}>
					{payload.method === "input" ? (
						<input
							className={styles.input}
							value={value}
							onChange={(e) => setValue(e.target.value)}
							placeholder={payload.method === "input" ? payload.placeholder : undefined}
							dir="auto"
						/>
					) : (
						<textarea
							className={styles.textarea}
							value={value}
							onChange={(e) => setValue(e.target.value)}
							rows={8}
							dir="auto"
						/>
					)}
					<div className={styles.buttons}>
						<button
							type="button"
							className={styles.deny}
							onClick={() => answer(dialog, { id: payload.id, cancelled: true })}
						>
							{m.task.cancel}
						</button>
						<button type="submit" className={styles.allow}>
							{m.dialogs.inputSubmit}
						</button>
					</div>
				</form>
			)}

			{prose && (
				<div className={styles.details}>
					<button type="button" className={styles.detailsToggle} onClick={() => setShowDetails(!showDetails)}>
						{m.dialogs.details}
					</button>
					{showDetails && <pre className={styles.detailsBody}>{prose}</pre>}
				</div>
			)}
		</section>
	);
}

function EvidenceRow({ name, value }: { name: string; value: string }) {
	return (
		<>
			<dt>{name}</dt>
			<dd>{value}</dd>
		</>
	);
}

/** Line diff of the proposed write. No `before` → a "new file" all-added view. */
function WriteDiff({ before, after }: { before?: string; after: string }) {
	const parts = useMemo(() => diffLines(before ?? "", after), [before, after]);
	return (
		<pre className={styles.diff} dir="ltr">
			{parts.map((part, index) => (
				<span
					// biome-ignore lint/suspicious/noArrayIndexKey: diff parts have no stable identity
					key={index}
					className={part.added ? styles.diffAdded : part.removed ? styles.diffRemoved : undefined}
				>
					{part.value}
				</span>
			))}
		</pre>
	);
}

/** Countdown to the server's deny-on-timeout deadline. */
function ExpiresIn({ at }: { at: number }) {
	const m = useMessages();
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, []);
	const left = Math.max(0, Math.floor((at - now) / 1000));
	const mm = String(Math.floor(left / 60)).padStart(2, "0");
	const ss = String(left % 60).padStart(2, "0");
	return <p className={styles.expires}>{m.dialogs.expiresIn({ time: `${mm}:${ss}` })}</p>;
}

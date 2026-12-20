import { diffWords } from "diff";
import { useCallback, useEffect, useState } from "react";
import { api } from "../../api/transport.ts";
import { Mark } from "../../brand/Mark.tsx";
import { Markdown } from "../../components/Markdown.tsx";
import { Skeleton } from "../../components/Skeleton.tsx";
import { Bdi } from "../../i18n/bidi.tsx";
import { useLocale, useMessages } from "../../i18n/index.ts";
import { formatDate } from "../../lib/dates.ts";
import type { DeliverableDetailDto } from "../../protocol.ts";
import { useMe } from "../../stores/me.ts";
import { useSession } from "../../stores/session.ts";
import { Button } from "../../ui/Button.tsx";
import { Dialog, DialogButtons } from "../../ui/Dialog.tsx";
import { statusLabel } from "./DeliverablesScreen.tsx";
import styles from "./DeliverableViewer.module.css";

export function DeliverableViewer({ deliverableId }: { deliverableId: string }) {
	const m = useMessages();
	const locale = useLocale();
	const me = useMe((s) => s.me);
	const [detail, setDetail] = useState<DeliverableDetailDto | null>(null);
	const [previousBody, setPreviousBody] = useState<string>();
	const [showDiff, setShowDiff] = useState(false);
	const [signOpen, setSignOpen] = useState(false);
	const [changesOpen, setChangesOpen] = useState(false);
	const [changesDraft, setChangesDraft] = useState("");
	const [failure, setFailure] = useState<string>();
	const [busy, setBusy] = useState(false);
	const [missing, setMissing] = useState(false);
	const [justSigned, setJustSigned] = useState(false);

	const load = useCallback(
		async (version?: number) => {
			// Only the PRIMARY fetch decides "missing" — and success resets it.
			// A previous-version failure just disables the diff toggle; it must
			// never hide the whole deliverable behind "not found".
			let fresh: DeliverableDetailDto;
			try {
				fresh = await api.deliverable(deliverableId, version);
			} catch {
				setMissing(true);
				return;
			}
			setDetail(fresh);
			setMissing(false);
			setShowDiff(false);
			if (fresh.version > 1) {
				try {
					const prev = await api.deliverable(deliverableId, fresh.version - 1);
					setPreviousBody(prev.body);
				} catch {
					setPreviousBody(undefined);
				}
			} else {
				setPreviousBody(undefined);
			}
		},
		[deliverableId],
	);

	useEffect(() => {
		void load();
	}, [load]);

	if (missing) return <p className={styles.missing}>{m.task.notFound}</p>;
	if (!detail) return <Skeleton rows={5} />;

	const { summary } = detail;
	const signed = summary.status === "signed";
	const current = detail.versions.find((candidate) => candidate.version === detail.version);

	const sign = async () => {
		setBusy(true);
		setFailure(undefined);
		try {
			await api.deliverableSign(deliverableId, detail.version);
			setSignOpen(false);
			setJustSigned(true);
			await load();
		} catch (error) {
			setFailure(error instanceof Error ? error.message : String(error));
		}
		setBusy(false);
	};

	const sendChanges = () => {
		const text = changesDraft.trim();
		if (!text) return;
		// The desk sits right next to this peek — the request lands in the
		// adjacent conversation, no navigation.
		useSession.getState().sendPrompt(`${m.deliverables.requestChangesTitle} (${deliverableId}): ${text}`);
		setChangesOpen(false);
		setChangesDraft("");
	};

	return (
		<div className={styles.screen}>
			<header className={styles.header}>
				<h1 className={styles.title}>
					<Bdi>{deliverableId}</Bdi>
				</h1>
				<div className={signed ? `${styles.banner} ${styles.bannerSigned}` : styles.banner}>
					{signed && (
						<Mark size={28} className={justSigned ? `${styles.stampMark} ${styles.stampIn}` : styles.stampMark} />
					)}
					<span>{statusLabel(m, summary.status ?? undefined)}</span>
					{signed && summary.signedBy && summary.signedAt && (
						<span>
							{m.deliverables.signedLine({
								by: summary.signedBy,
								date: formatDate(
									locale,
									summary.signedAt.includes("T") ? new Date(summary.signedAt) : summary.signedAt,
								),
							})}
						</span>
					)}
					{!signed && current && <span>{m.deliverables.authoredBy({ by: current.authoredBy })}</span>}
				</div>
			</header>

			{failure && <output className={styles.failure}>{failure}</output>}

			{detail.versions.length > 0 && (
				<div className={styles.versionRail}>
					<span className={styles.railLabel}>{m.deliverables.versions}</span>
					{detail.versions.map((candidate) => (
						<button
							key={candidate.version}
							type="button"
							className={
								candidate.version === detail.version
									? `${styles.versionChip} ${styles.versionActive}`
									: styles.versionChip
							}
							title={`${m.deliverables.authoredBy({ by: candidate.authoredBy })} · ${statusLabel(m, candidate.status)}`}
							onClick={() => void load(candidate.version)}
						>
							{m.deliverables.version({ n: candidate.version })}
						</button>
					))}
					{previousBody !== undefined && (
						<button type="button" className={styles.diffToggle} onClick={() => setShowDiff(!showDiff)}>
							{showDiff ? m.deliverables.hideDiff : m.deliverables.showDiff}
						</button>
					)}
				</div>
			)}

			<article className={styles.body} dir="auto">
				{detail.body === "" ? (
					<p className={styles.missing}>{m.deliverables.notDrafted}</p>
				) : showDiff && previousBody !== undefined ? (
					<VersionDiff before={previousBody} after={detail.body} />
				) : (
					<Markdown text={detail.body} />
				)}
			</article>

			{detail.citations !== undefined && (
				<section>
					<h2 className={styles.sectionTitle}>{m.deliverables.citations}</h2>
					<Citations value={detail.citations} />
				</section>
			)}

			<div className={styles.actions}>
				{summary.canSign && !signed && detail.body !== "" && (
					<button type="button" className={styles.signButton} onClick={() => setSignOpen(true)}>
						{m.deliverables.sign}
					</button>
				)}
				{detail.body !== "" && (
					<button type="button" className={styles.secondary} onClick={() => setChangesOpen(true)}>
						{m.deliverables.requestChanges}
					</button>
				)}
			</div>

			{signOpen && (
				<Dialog
					open
					locked
					onClose={() => setSignOpen(false)}
					title={m.deliverables.signTitle({ id: deliverableId })}
				>
					<dl className={styles.attest}>
						<dt>{m.deliverables.attestDocument}</dt>
						<dd>
							<Bdi>{deliverableId}</Bdi> · {m.deliverables.version({ n: detail.version })}
						</dd>
						<dt>{m.deliverables.attestSigner}</dt>
						<dd dir="auto">{me?.name}</dd>
						<dt>{m.deliverables.attestDate}</dt>
						<dd>{formatDate(locale, new Date())}</dd>
					</dl>
					<p className={styles.modalBody}>{m.deliverables.signBody}</p>
					<DialogButtons>
						<Button onClick={() => setSignOpen(false)} disabled={busy}>
							{m.task.cancel}
						</Button>
						<Button variant="primary" onClick={() => void sign()} disabled={busy}>
							{m.deliverables.signConfirm}
						</Button>
					</DialogButtons>
				</Dialog>
			)}

			{changesOpen && (
				<Dialog open onClose={() => setChangesOpen(false)} title={m.deliverables.requestChangesTitle}>
					<textarea
						className={styles.textarea}
						rows={6}
						value={changesDraft}
						onChange={(e) => setChangesDraft(e.target.value)}
						placeholder={m.deliverables.requestChangesPlaceholder}
						dir="auto"
					/>
					<DialogButtons>
						<Button onClick={() => setChangesOpen(false)}>{m.task.cancel}</Button>
						<Button variant="primary" onClick={sendChanges} disabled={changesDraft.trim() === ""}>
							{m.deliverables.requestChangesSend}
						</Button>
					</DialogButtons>
				</Dialog>
			)}
		</div>
	);
}

function VersionDiff({ before, after }: { before: string; after: string }) {
	const parts = diffWords(before, after);
	return (
		<pre className={styles.diff}>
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

/** Structured citations: array-of-objects renders as labeled rows; anything
 * else falls back to mono text (never raw JSON.stringify of unknown depth). */
function Citations({ value }: { value: unknown }) {
	if (Array.isArray(value) && value.every((row) => typeof row === "object" && row !== null)) {
		return (
			<div className={styles.citationList}>
				{value.map((row) => {
					const record = row as Record<string, unknown>;
					const rowKey = JSON.stringify(record);
					return (
						<div key={rowKey} className={styles.citationRow}>
							{Object.entries(record).map(([field, fieldValue]) => (
								<span key={field} className={styles.citationField}>
									<span className={styles.citationKey}>{field}</span> <Bdi>{String(fieldValue)}</Bdi>
								</span>
							))}
						</div>
					);
				})}
			</div>
		);
	}
	return <pre className={styles.citations}>{typeof value === "string" ? value : JSON.stringify(value, null, 2)}</pre>;
}

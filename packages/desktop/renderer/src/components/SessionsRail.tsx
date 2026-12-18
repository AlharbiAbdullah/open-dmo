import { Plus } from "lucide-react";
import { useEffect } from "react";
import { Bdi } from "../i18n/bidi.tsx";
import { useMessages } from "../i18n/index.ts";
import { useDialogs } from "../stores/dialogs.ts";
import { useSession } from "../stores/session.ts";
import { IconButton } from "../ui/Button.tsx";
import styles from "./SessionsRail.module.css";

const MAX_ROWS = 8;

/** The rail's conversations list: newest first, live status dots, attention
 * badges, new-conversation button. Rows switch the desk's active session. */
export function SessionsRail() {
	const m = useMessages();
	const list = useSession((s) => s.sessionList);
	const activeId = useSession((s) => s.activeSessionId);
	const sessions = useSession((s) => s.sessions);
	const dialogQueue = useDialogs((s) => s.queue);

	useEffect(() => {
		void useSession.getState().syncSessions();
		const timer = setInterval(() => void useSession.getState().syncSessions(), 30_000);
		return () => clearInterval(timer);
	}, []);

	const rows = [...list].sort((a, b) => (b.lastActiveTs ?? 0) - (a.lastActiveTs ?? 0)).slice(0, MAX_ROWS);
	if (rows.length === 0) return null;

	return (
		<div className={styles.section}>
			<div className={styles.head}>
				<span className={styles.headLabel}>{m.chat.sessionsTitle}</span>
				<IconButton
					aria-label={m.chat.newConversation}
					title={m.chat.newConversation}
					onClick={() => void useSession.getState().newConversation()}
				>
					<Plus size={14} strokeWidth={1.75} aria-hidden="true" />
				</IconButton>
			</div>
			<div className={styles.list}>
				{rows.map((row) => {
					const slice = sessions[row.sessionId];
					const pending =
						dialogQueue.filter((dialog) => dialog.sessionId === row.sessionId).length || row.pendingDialogCount;
					const streaming = slice?.streaming ?? false;
					const isActive = row.sessionId === activeId;
					const dotClass = pending > 0 ? styles.dotAttention : streaming ? styles.dotWorking : styles.dotIdle;
					return (
						<button
							key={row.sessionId}
							type="button"
							className={isActive ? `${styles.row} ${styles.rowActive}` : styles.row}
							onClick={() => void useSession.getState().switchTo(row.sessionId)}
						>
							<span className={`${styles.dot} ${dotClass}`} aria-hidden="true" />
							<span className={styles.title} dir="auto">
								{row.title ?? <Bdi>{row.sessionId}</Bdi>}
							</span>
							{pending > 0 && <span className={styles.badge}>{pending}</span>}
						</button>
					);
				})}
			</div>
		</div>
	);
}

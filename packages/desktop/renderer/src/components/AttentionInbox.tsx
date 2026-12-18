import { Inbox } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useMessages } from "../i18n/index.ts";
import { useBoard } from "../stores/board.ts";
import { useDialogs } from "../stores/dialogs.ts";
import { Popover } from "../ui/Popover.tsx";
import styles from "./AttentionInbox.module.css";

/** The rail's one attention number: pending approvals + Board items waiting
 * on the human, as a popover inbox. Rows jump to the owning surface. */
export function AttentionInbox() {
	const m = useMessages();
	const navigate = useNavigate();
	const pending = useBoard((state) => state.pending);
	const dialogCount = useDialogs((state) => state.queue.length);
	const total = pending.length + dialogCount;

	return (
		<Popover
			ariaLabel={m.home.needsYou}
			triggerClassName={styles.trigger}
			trigger={
				<>
					<Inbox size={16} strokeWidth={1.75} aria-hidden="true" />
					<span className={styles.triggerLabel}>{m.home.needsYou}</span>
					{total > 0 && <span className={styles.count}>{total}</span>}
				</>
			}
		>
			{(close) => (
				<div className={styles.inbox}>
					{dialogCount > 0 && (
						<button
							type="button"
							className={`${styles.row} ${styles.dialogRow}`}
							onClick={() => {
								close();
								navigate("/chat");
							}}
						>
							{m.dialogs.agentNeedsYou}
						</button>
					)}
					{pending.map((task) => (
						<button
							key={task.id}
							type="button"
							className={styles.row}
							onClick={() => {
								close();
								navigate(`/chat?peek=task:${encodeURIComponent(task.id)}`);
							}}
							dir="auto"
						>
							{task.title}
						</button>
					))}
					{total === 0 && <p className={styles.quiet}>{m.home.needsYouEmpty}</p>}
				</div>
			)}
		</Popover>
	);
}

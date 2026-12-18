import { Link } from "react-router-dom";
import { Bdi } from "../../i18n/bidi.tsx";
import { useLocale, useMessages } from "../../i18n/index.ts";
import { formatDate } from "../../lib/dates.ts";
import { overlayLabel, stateLabel } from "../../lib/presentation/vocabulary.ts";
import type { TaskDto } from "../../protocol.ts";
import styles from "./TaskListItem.module.css";

export function TaskListItem({ task }: { task: TaskDto }) {
	const m = useMessages();
	const locale = useLocale();
	return (
		<Link to={`/tasks/${encodeURIComponent(task.id)}`} className={styles.row}>
			<div className={styles.main}>
				<span className={styles.title} dir="auto">
					{task.title}
				</span>
				<span className={styles.meta}>
					<Bdi>{task.ownerEmployeeId ?? m.board.backlogOwner}</Bdi>
					{" · "}
					<Bdi>{task.id}</Bdi>
				</span>
			</div>
			<div className={styles.side}>
				<span className={styles.state}>{stateLabel(task.state, locale)}</span>
				{task.priority === "urgent" && <span className={`${styles.chip} ${styles.urgent}`}>!</span>}
				{task.overlays.map((overlay) => (
					<span
						key={overlay}
						className={`${styles.chip} ${overlay === "blocked" ? styles.blockedChip : overlay === "overdue" ? styles.overdueChip : styles.neutralChip}`}
					>
						{overlayLabel(overlay, locale)}
					</span>
				))}
				{task.due && <span className={styles.due}>{m.board.due({ date: formatDate(locale, task.due) })}</span>}
			</div>
		</Link>
	);
}

import { useEffect } from "react";
import { Link } from "react-router-dom";
import { FallLines } from "../../brand/Mark.tsx";
import { Skeleton } from "../../components/Skeleton.tsx";
import { useLocale, useMessages } from "../../i18n/index.ts";
import { formatNumber } from "../../lib/numbers.ts";
import { bucketLabel, stateLabel } from "../../lib/presentation/vocabulary.ts";
import { useBoard } from "../../stores/board.ts";
import styles from "./BoardScreen.module.css";
import { TaskListItem } from "./TaskListItem.tsx";

/** Bucket color name (view data) → the token class the section header wears.
 * Columns are monochrome; only the signal hues survive (amber = waiting on a
 * human, red = blocked/broken). Rainbow kanban is an admin-template tell. */
const COLOR_CLASS: Record<string, string> = {
	red: "colorRed",
	amber: "colorAmber",
};

export function BoardScreen() {
	const m = useMessages();
	const locale = useLocale();
	const { board, error } = useBoard();

	useEffect(() => {
		void useBoard.getState().refresh();
	}, []);

	if (error) return <output className={styles.error}>{m.board.loadFailed}</output>;
	if (!board) return <Skeleton rows={6} />;

	const sections = board.view.show
		.map((key) => ({ key, tasks: board.buckets[key] ?? [] }))
		.filter((section) => section.key === "upstream" || section.tasks.length > 0);
	const total = Object.values(board.buckets).reduce((sum, bucket) => sum + bucket.length, 0);

	return (
		<div className={styles.screen}>
			{total === 0 && board.broken.length === 0 && (
				<div className={styles.emptyState}>
					<FallLines width={128} faint />
					<p>{m.board.empty}</p>
					<Link to="/chat" className={styles.emptyAction}>
						{m.dialogs.openChat}
					</Link>
				</div>
			)}
			<div className={styles.columns}>
				{sections.map((section) => {
					if (section.key === "upstream") {
						if (board.upstream.length === 0) return null;
						return (
							<section key="upstream" className={styles.section}>
								<h2
									className={`${styles.heading} ${styles[COLOR_CLASS[board.view.colors.upstream] ?? ""] ?? ""}`}
								>
									{bucketLabel("upstream", locale)}
									<span className={styles.note}>{m.board.upstreamNote}</span>
								</h2>
								<div className={styles.list}>
									{board.upstream.map((headline) => (
										<div key={headline.departmentId} className={styles.upstreamRow}>
											<span>{headline.departmentId}</span>
											<span className={styles.upstreamCounts}>
												{Object.entries(headline.counts)
													.sort(([a], [b]) => a.localeCompare(b))
													.map(
														([state, count]) =>
															`${stateLabel(state, locale)} ${formatNumber(locale, count)}`,
													)
													.join(" · ")}
											</span>
										</div>
									))}
								</div>
							</section>
						);
					}
					return (
						<section key={section.key} className={styles.section}>
							<h2
								className={`${styles.heading} ${styles[COLOR_CLASS[board.view.colors[section.key]] ?? ""] ?? ""}`}
							>
								{bucketLabel(section.key, locale)}
								<span className={styles.count}>{formatNumber(locale, section.tasks.length)}</span>
							</h2>
							<div className={styles.list}>
								{section.tasks.map((task) => (
									<TaskListItem key={task.id} task={task} />
								))}
							</div>
						</section>
					);
				})}
				{board.broken.length > 0 && (
					<section className={styles.section}>
						<h2 className={`${styles.heading} ${styles.colorRed}`}>{m.board.broken}</h2>
						<div className={styles.list}>
							{board.broken.map((task) => (
								<TaskListItem key={task.id} task={task} />
							))}
						</div>
					</section>
				)}
			</div>
		</div>
	);
}

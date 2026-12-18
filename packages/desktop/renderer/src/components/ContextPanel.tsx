import { useEffect } from "react";
import { ActivityScreen } from "../features/activity/ActivityScreen.tsx";
import { TaskListItem } from "../features/board/TaskListItem.tsx";
import { DeliverablesScreen } from "../features/deliverables/DeliverablesScreen.tsx";
import { DeliverableViewer } from "../features/deliverables/DeliverableViewer.tsx";
import { TaskDetailScreen } from "../features/tasks/TaskDetailScreen.tsx";
import { useMessages } from "../i18n/index.ts";
import { useBoard } from "../stores/board.ts";
import { Tabs } from "../ui/Tabs.tsx";
import styles from "./ContextPanel.module.css";
import { PeekPanel } from "./PeekPanel.tsx";

export type PanelTab = "work" | "deliverables" | "activity";

export interface Peek {
	kind: "task" | "deliverable";
	id: string;
}

/**
 * The desk's context panel: My Work / Deliverables / Activity tabs, replaced
 * by an object peek when `?peek=` is set. Widens for deliverable reading.
 */
export function ContextPanel({
	tab,
	onTabChange,
	peek,
	onClosePeek,
}: {
	tab: PanelTab;
	onTabChange: (tab: PanelTab) => void;
	peek?: Peek;
	onClosePeek: () => void;
}) {
	const m = useMessages();
	const board = useBoard((state) => state.board);
	const pending = useBoard((state) => state.pending);

	useEffect(() => {
		void useBoard.getState().refresh();
	}, []);

	const own = board?.buckets.own ?? [];

	return (
		<aside className={peek?.kind === "deliverable" ? `${styles.panel} ${styles.wide}` : styles.panel}>
			{peek ? (
				<PeekPanel label={peek.id} onClose={onClosePeek}>
					{peek.kind === "task" ? (
						<TaskDetailScreen taskId={peek.id} />
					) : (
						<DeliverableViewer deliverableId={peek.id} />
					)}
				</PeekPanel>
			) : (
				<>
					<div className={styles.tabsWrap}>
						<Tabs
							value={tab}
							onChange={onTabChange}
							tabs={[
								{ value: "work", label: m.panel.myWork, badge: pending.length },
								{ value: "deliverables", label: m.nav.deliverables },
								{ value: "activity", label: m.nav.activity },
							]}
						/>
					</div>
					<div className={styles.body}>
						{tab === "work" && (
							<div className={styles.work}>
								<h2 className={styles.sectionTitle}>{m.home.needsYou}</h2>
								{pending.length === 0 ? (
									<p className={styles.quiet}>{m.home.needsYouEmpty}</p>
								) : (
									<div className={styles.list}>
										{pending.map((task) => (
											<TaskListItem key={task.id} task={task} />
										))}
									</div>
								)}
								<h2 className={styles.sectionTitle}>{m.home.myTasks}</h2>
								{own.length === 0 ? (
									<p className={styles.quiet}>{m.home.myTasksEmpty}</p>
								) : (
									<div className={styles.list}>
										{own.map((task) => (
											<TaskListItem key={task.id} task={task} />
										))}
									</div>
								)}
							</div>
						)}
						{tab === "deliverables" && <DeliverablesScreen />}
						{tab === "activity" && <ActivityScreen />}
					</div>
				</>
			)}
		</aside>
	);
}

import { type FormEvent, useEffect, useState } from "react";
import { api } from "../../api/transport.ts";
import { Skeleton } from "../../components/Skeleton.tsx";
import { Bdi } from "../../i18n/bidi.tsx";
import { useLocale, useMessages } from "../../i18n/index.ts";
import { formatDate, formatTime } from "../../lib/dates.ts";
import { actionLine } from "../../lib/presentation/actions.ts";
import { actionLabel, overlayLabel, stateLabel } from "../../lib/presentation/vocabulary.ts";
import type { ActivityEntryDto, OfficeDto, TaskDto } from "../../protocol.ts";
import { useBoard } from "../../stores/board.ts";
import { Button } from "../../ui/Button.tsx";
import { Dialog, DialogButtons } from "../../ui/Dialog.tsx";
import styles from "./TaskDetailScreen.module.css";

export function TaskDetailScreen({ taskId }: { taskId: string }) {
	const m = useMessages();
	const locale = useLocale();
	const [task, setTask] = useState<TaskDto | null>(null);
	const [history, setHistory] = useState<ActivityEntryDto[]>([]);
	const [missing, setMissing] = useState(false);
	const [notice, setNotice] = useState<string>();
	const [failure, setFailure] = useState<string>();
	const [handoffOpen, setHandoffOpen] = useState(false);
	const [busy, setBusy] = useState(false);

	const load = async () => {
		// The task fetch alone decides "missing"; a history failure only leaves
		// the log empty — it must never hide an existing task.
		let fresh: TaskDto;
		try {
			fresh = await api.task(taskId);
		} catch {
			setMissing(true);
			return;
		}
		setTask(fresh);
		setMissing(false);
		try {
			const activity = await api.activity({ task: taskId, limit: 200 });
			setHistory(activity.items);
		} catch {
			setHistory([]);
		}
	};

	// biome-ignore lint/correctness/useExhaustiveDependencies: reload per task id
	useEffect(() => {
		void load();
	}, [taskId]);

	if (missing) return <p className={styles.missing}>{m.task.notFound}</p>;
	if (!task) return <Skeleton rows={5} />;

	const act = async (verb: string, body?: Record<string, string>): Promise<boolean> => {
		setBusy(true);
		setFailure(undefined);
		let ok = true;
		try {
			const result = await useBoard.getState().act(taskId, verb, body);
			setNotice(m.task.actionDone({ result }));
			await load();
		} catch (error) {
			setFailure(error instanceof Error ? error.message : String(error));
			ok = false;
		}
		setBusy(false);
		return ok;
	};

	const buttonFor = (transition: TaskDto["allowedTransitions"][number]) => {
		const label = actionLabel(transition.action, locale);
		if (task.ownerEmployeeId === undefined && transition.action === "pickup") {
			return (
				<button key="take" type="button" className={styles.action} disabled={busy} onClick={() => void act("take")}>
					{label}
				</button>
			);
		}
		return (
			<button
				key={`${transition.action}-${transition.to}`}
				type="button"
				className={transition.human ? `${styles.action} ${styles.humanAction}` : styles.action}
				disabled={busy}
				onClick={() => void act("move", { to: transition.to })}
			>
				{label}
			</button>
		);
	};

	return (
		<div className={styles.screen}>
			<header className={styles.header}>
				<h1 className={styles.title} dir="auto">
					{task.title}
				</h1>
				<div className={styles.chips}>
					<span className={styles.stateChip}>{stateLabel(task.state, locale)}</span>
					{task.overlays.map((overlay) => (
						<span key={overlay} className={styles.overlayChip}>
							{overlayLabel(overlay, locale)}
						</span>
					))}
				</div>
			</header>

			{notice && <output className={styles.notice}>{notice}</output>}
			{failure && <output className={styles.failure}>{failure}</output>}
			{task.broken && <p className={styles.failure}>{task.broken}</p>}

			<dl className={styles.meta}>
				<dt>{m.task.owner}</dt>
				<dd>
					<Bdi>{task.ownerEmployeeId ?? m.board.backlogOwner}</Bdi>
				</dd>
				<dt>{m.task.department}</dt>
				<dd>
					<Bdi>{task.departmentId}</Bdi>
				</dd>
				<dt>{m.task.capability}</dt>
				<dd>
					<Bdi>{task.capabilityId}</Bdi>
				</dd>
				<dt>{m.task.created}</dt>
				<dd>{formatDate(locale, task.createdTs.slice(0, 10))}</dd>
			</dl>

			<section>
				<h2 className={styles.sectionTitle}>{m.task.actions}</h2>
				<div className={styles.actions}>
					{task.allowedTransitions.map(buttonFor)}
					<button type="button" className={styles.secondary} disabled={busy} onClick={() => setHandoffOpen(true)}>
						{m.task.handoff}
					</button>
				</div>
			</section>

			<section>
				<h2 className={styles.sectionTitle}>{m.task.history}</h2>
				{history.length === 0 ? (
					<p className={styles.historyEmpty}>{m.task.historyEmpty}</p>
				) : (
					<ol className={styles.history}>
						{history.map(({ entry, ref }) => (
							<li key={ref} className={styles.historyRow}>
								<span className={styles.historyWhen}>
									{formatDate(locale, new Date(entry.ts))} {formatTime(locale, entry.ts)}
								</span>
								<span dir="auto">
									<Bdi>{entry.actor}</Bdi> · {actionLine(locale, entry)}
								</span>
							</li>
						))}
					</ol>
				)}
			</section>

			{handoffOpen && (
				<HandoffModal
					busy={busy}
					onClose={() => setHandoffOpen(false)}
					onSubmit={async (fields) => {
						// Close only on success: a failed handoff keeps the modal (and
						// the employee's selections) so they can retry.
						if (await act("handoff", fields)) setHandoffOpen(false);
					}}
				/>
			)}
		</div>
	);
}

function HandoffModal({
	busy,
	onClose,
	onSubmit,
}: {
	busy: boolean;
	onClose: () => void;
	onSubmit: (fields: { employeeId: string; departmentId: string; capabilityId: string }) => Promise<void>;
}) {
	const m = useMessages();
	const [office, setOffice] = useState<OfficeDto | null>(null);
	const [departmentId, setDepartmentId] = useState("");
	const [employeeId, setEmployeeId] = useState("");
	const [capabilityId, setCapabilityId] = useState("");

	const [officeFailed, setOfficeFailed] = useState(false);

	useEffect(() => {
		void api
			.office()
			.then(setOffice)
			.catch(() => setOfficeFailed(true));
	}, []);

	const agentsInDepartment = office?.agents.filter((agent) => agent.departmentId === departmentId) ?? [];
	const employees = [...new Set(agentsInDepartment.map((agent) => agent.employeeId))];
	const capabilities = [
		...new Set(agentsInDepartment.filter((a) => a.employeeId === employeeId).map((a) => a.capabilityId)),
	];

	const submit = (event: FormEvent) => {
		event.preventDefault();
		if (employeeId && departmentId && capabilityId) {
			void onSubmit({ employeeId, departmentId, capabilityId });
		}
	};

	return (
		<Dialog open onClose={onClose} title={m.task.handoffTitle}>
			<form className={styles.modalForm} onSubmit={submit}>
				{officeFailed && <p className={styles.failure}>{m.common.loadFailed}</p>}
				<label className={styles.field}>
					<span>{m.task.handoffDepartment}</span>
					<select
						value={departmentId}
						onChange={(e) => {
							setDepartmentId(e.target.value);
							setEmployeeId("");
							setCapabilityId("");
						}}
						required
					>
						<option value="" />
						{office?.departments.map((department) => (
							<option key={department.id} value={department.id}>
								{department.name}
							</option>
						))}
					</select>
				</label>
				<label className={styles.field}>
					<span>{m.task.handoffEmployee}</span>
					<select
						value={employeeId}
						onChange={(e) => {
							setEmployeeId(e.target.value);
							setCapabilityId("");
						}}
						required
						disabled={!departmentId}
					>
						<option value="" />
						{employees.map((id) => (
							<option key={id} value={id}>
								{office?.people.find((person) => person.id === id)?.name ?? id}
							</option>
						))}
					</select>
				</label>
				<label className={styles.field}>
					<span>{m.task.handoffCapability}</span>
					<select
						value={capabilityId}
						onChange={(e) => setCapabilityId(e.target.value)}
						required
						disabled={!employeeId}
					>
						<option value="" />
						{capabilities.map((id) => (
							<option key={id} value={id}>
								{id}
							</option>
						))}
					</select>
				</label>
				<DialogButtons>
					<Button onClick={onClose} disabled={busy}>
						{m.task.cancel}
					</Button>
					<Button type="submit" variant="primary" disabled={busy || !capabilityId}>
						{m.task.handoffSubmit}
					</Button>
				</DialogButtons>
			</form>
		</Dialog>
	);
}

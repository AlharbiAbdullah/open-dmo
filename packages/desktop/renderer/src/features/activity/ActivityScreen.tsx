import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, transport } from "../../api/transport.ts";
import { FallLines } from "../../brand/Mark.tsx";
import { Skeleton } from "../../components/Skeleton.tsx";
import { Bdi } from "../../i18n/bidi.tsx";
import { useLocale, useMessages } from "../../i18n/index.ts";
import { formatDate, formatTime, localDayKey } from "../../lib/dates.ts";
import { actionLine } from "../../lib/presentation/actions.ts";
import type { ActivityEntryDto } from "../../protocol.ts";
import { useMe } from "../../stores/me.ts";
import styles from "./ActivityScreen.module.css";

type Filter = "all" | "mine" | "deliverables";

type ActivityRow = { kind: "day"; key: string; label: string } | { kind: "entry"; key: string; item: ActivityEntryDto };

export function ActivityScreen() {
	const m = useMessages();
	const locale = useLocale();
	const me = useMe((s) => s.me);
	const [items, setItems] = useState<ActivityEntryDto[] | null>(null);
	const [failed, setFailed] = useState(false);
	const [filter, setFilter] = useState<Filter>("all");
	const [openRef, setOpenRef] = useState<string>();
	const scrollRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const load = () =>
			void api
				.activity({ limit: 500 })
				.then((result) => {
					setItems([...result.items].reverse());
					setFailed(false);
				})
				.catch(() => setFailed(true));
		load();
		return transport().onFrame((frame) => {
			if (frame.type === "office_changed") load();
		});
	}, []);

	const rows: ActivityRow[] = useMemo(() => {
		const filtered = (items ?? []).filter(({ entry }) => {
			if (filter === "mine") {
				return entry.employee === me?.employeeId || entry.human_approver === me?.name || entry.actor === me?.name;
			}
			if (filter === "deliverables") return entry.tags?.includes("deliverable") ?? false;
			return true;
		});
		const out: ActivityRow[] = [];
		let lastDay = "";
		for (const item of filtered) {
			// Group by the LOCAL day, matching the local times shown per row.
			const day = localDayKey(item.entry.ts);
			if (day !== lastDay) {
				lastDay = day;
				out.push({ kind: "day", key: `day-${day}`, label: formatDate(locale, new Date(item.entry.ts)) });
			}
			out.push({ kind: "entry", key: item.ref, item });
		}
		return out;
	}, [items, filter, me, locale]);

	const virtualizer = useVirtualizer({
		count: rows.length,
		getScrollElement: () => scrollRef.current,
		estimateSize: () => 44,
		overscan: 10,
	});

	if (failed && !items) {
		return (
			<div className={styles.emptyState}>
				<FallLines width={128} faint />
				<p>{m.common.loadFailed}</p>
			</div>
		);
	}
	if (!items) return <Skeleton rows={8} />;

	return (
		<div className={styles.screen}>
			<div className={styles.filters}>
				{(
					[
						["all", m.activity.filterAll],
						["mine", m.activity.filterMine],
						["deliverables", m.activity.filterDeliverables],
					] as const
				).map(([key, label]) => (
					<button
						key={key}
						type="button"
						className={filter === key ? `${styles.filter} ${styles.filterActive}` : styles.filter}
						onClick={() => setFilter(key)}
					>
						{label}
					</button>
				))}
			</div>
			{rows.length === 0 && (
				<div className={styles.emptyState}>
					<FallLines width={128} faint />
					<p>{m.activity.empty}</p>
				</div>
			)}
			<div className={styles.scroller} ref={scrollRef}>
				<div className={styles.virtualSpace} style={{ blockSize: virtualizer.getTotalSize() }}>
					{virtualizer.getVirtualItems().map((virtualRow) => {
						const row = rows[virtualRow.index];
						return (
							<div
								key={row.key}
								data-index={virtualRow.index}
								ref={virtualizer.measureElement}
								className={styles.virtualRow}
								style={{ transform: `translateY(${virtualRow.start}px)` }}
							>
								{row.kind === "day" ? (
									<h2 className={styles.dayHeading}>{row.label}</h2>
								) : (
									<div className={styles.row}>
										<button
											type="button"
											className={styles.rowMain}
											onClick={() => setOpenRef(openRef === row.item.ref ? undefined : row.item.ref)}
										>
											<span className={styles.when}>{formatTime(locale, row.item.entry.ts)}</span>
											<span className={styles.text} dir="auto">
												<Bdi>{row.item.entry.actor}</Bdi> · {actionLine(locale, row.item.entry)}
											</span>
										</button>
										{openRef === row.item.ref && (
											<dl className={styles.detailRows}>
												{Object.entries(row.item.entry)
													.filter(([, value]) => value !== undefined && value !== null)
													.map(([field, value]) => (
														<EntryField key={field} field={field} value={value} />
													))}
											</dl>
										)}
									</div>
								)}
							</div>
						);
					})}
				</div>
			</div>
		</div>
	);
}

function EntryField({ field, value }: { field: string; value: unknown }) {
	const text = Array.isArray(value) ? value.join(", ") : String(value);
	return (
		<>
			<dt>{field}</dt>
			<dd>
				<Bdi>{text}</Bdi>
			</dd>
		</>
	);
}

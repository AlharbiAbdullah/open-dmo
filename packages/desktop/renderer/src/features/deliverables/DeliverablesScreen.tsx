import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/transport.ts";
import { FallLines } from "../../brand/Mark.tsx";
import { Skeleton } from "../../components/Skeleton.tsx";
import { Bdi } from "../../i18n/bidi.tsx";
import { useLocale, useMessages } from "../../i18n/index.ts";
import { formatNumber } from "../../lib/numbers.ts";
import type { DeliverableSummaryDto } from "../../protocol.ts";
import styles from "./DeliverablesScreen.module.css";

export function statusLabel(m: ReturnType<typeof useMessages>, status?: string): string {
	switch (status) {
		case "draft":
			return m.deliverables.statusDraft;
		case "reviewed":
			return m.deliverables.statusReviewed;
		case "signed":
			return m.deliverables.statusSigned;
		case "rejected":
			return m.deliverables.statusRejected;
		default:
			return status ?? "";
	}
}

export function DeliverablesScreen() {
	const m = useMessages();
	const locale = useLocale();
	const [items, setItems] = useState<DeliverableSummaryDto[] | null>(null);
	const [failed, setFailed] = useState(false);

	useEffect(() => {
		void api
			.deliverables()
			.then((result) => {
				setItems(result.items);
				setFailed(false);
			})
			.catch(() => setFailed(true));
	}, []);

	if (failed && !items) {
		return (
			<div className={styles.emptyState}>
				<FallLines width={128} faint />
				<p>{m.common.loadFailed}</p>
			</div>
		);
	}
	if (!items) return <Skeleton rows={5} />;
	if (items.length === 0) {
		return (
			<div className={styles.emptyState}>
				<FallLines width={128} faint />
				<p>{m.deliverables.empty}</p>
				<Link to="/chat" className={styles.emptyAction}>
					{m.dialogs.openChat}
				</Link>
			</div>
		);
	}

	return (
		<div className={styles.list}>
			{items.map((item) => (
				<Link key={item.id} to={`/deliverables/${encodeURIComponent(item.id)}`} className={styles.row}>
					<div className={styles.main}>
						<span className={styles.id}>
							<Bdi>{item.id}</Bdi>
						</span>
						{item.openReviewFiles > 0 && (
							<span className={styles.reviews}>{m.deliverables.openReviews({ n: item.openReviewFiles })}</span>
						)}
					</div>
					<div className={styles.side}>
						{item.currentVersion !== undefined ? (
							<>
								<span className={styles.version}>{m.deliverables.version({ n: item.currentVersion })}</span>
								<span
									className={item.status === "signed" ? `${styles.status} ${styles.signed}` : styles.status}
								>
									{statusLabel(m, item.status)}
								</span>
							</>
						) : (
							<span className={styles.notDrafted}>{m.deliverables.notDrafted}</span>
						)}
						{item.approvers.length > 0 && (
							<span className={styles.approvers}>
								{formatNumber(locale, item.approvers.length)} <Bdi>{item.approvers.join(", ")}</Bdi>
							</span>
						)}
					</div>
				</Link>
			))}
		</div>
	);
}

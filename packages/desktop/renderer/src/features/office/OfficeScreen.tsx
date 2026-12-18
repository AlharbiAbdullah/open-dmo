import { useEffect, useState } from "react";
import { api } from "../../api/transport.ts";
import { Skeleton } from "../../components/Skeleton.tsx";
import { Bdi } from "../../i18n/bidi.tsx";
import { useLocale, useMessages } from "../../i18n/index.ts";
import { formatNumber } from "../../lib/numbers.ts";
import { agentStatusLabel } from "../../lib/presentation/vocabulary.ts";
import type { OfficeDto } from "../../protocol.ts";
import styles from "./OfficeScreen.module.css";

export function OfficeScreen() {
	const m = useMessages();
	const locale = useLocale();
	const [office, setOffice] = useState<OfficeDto | null>(null);
	const [failed, setFailed] = useState(false);
	const [open, setOpen] = useState<string>();

	useEffect(() => {
		void api
			.office()
			.then((result) => {
				setOffice(result);
				setFailed(false);
			})
			.catch(() => setFailed(true));
	}, []);

	if (failed && !office) return <p className={styles.totals}>{m.common.loadFailed}</p>;
	if (!office) return <Skeleton rows={6} />;

	const authorityLabel = (authority: string) =>
		authority === "manager"
			? m.office.authorityManager
			: authority === "lead"
				? m.office.authorityLead
				: m.office.authorityMember;

	return (
		<div className={styles.grid}>
			{office.departments.map((department) => {
				const expanded = open === department.id;
				const people = office.people.filter((person) => person.homeDepartmentId === department.id);
				const agents = office.agents.filter((agent) => agent.departmentId === department.id);
				const assets = office.assets.filter((asset) => asset.departmentId === department.id);
				return (
					<section key={department.id} className={styles.card}>
						<button
							type="button"
							className={styles.cardHeader}
							onClick={() => setOpen(expanded ? undefined : department.id)}
						>
							<span className={styles.cardTitle}>{department.name}</span>
							<span className={styles.cardMeta}>
								{department.managerName && `${m.office.manager}: ${department.managerName} · `}
								{m.office.members({ n: department.memberCount })}
								{department.assetCount > 0 && ` · ${m.office.assets({ n: department.assetCount })}`}
							</span>
						</button>
						{expanded && (
							<div className={styles.cardBody}>
								<p className={styles.purpose} dir="auto">
									{department.purpose}
								</p>
								<h3 className={styles.subTitle}>{m.office.roster}</h3>
								<ul className={styles.list}>
									{people.map((person) => (
										<li key={person.id} className={styles.person}>
											<span>
												{person.name}
												{person.title ? ` · ${person.title}` : ""}
											</span>
											<span className={styles.authority}>{authorityLabel(person.authority)}</span>
										</li>
									))}
								</ul>
								<h3 className={styles.subTitle}>{m.office.agents}</h3>
								<ul className={styles.list}>
									{agents.map((agent) => (
										<li key={agent.id}>
											<Bdi>{agent.employeeId}</Bdi> · <Bdi>{agent.capabilityId}</Bdi>
											<span className={styles.agentStatus}> · {agentStatusLabel(agent.status, locale)}</span>
										</li>
									))}
								</ul>
								{assets.length > 0 && (
									<>
										<h3 className={styles.subTitle}>{m.office.assetsTitle}</h3>
										<ul className={styles.list}>
											{assets.map((asset) => (
												<li key={asset.id}>
													{asset.name} ({asset.type}) · <Bdi>{asset.ownerEmployeeId}</Bdi>
												</li>
											))}
										</ul>
									</>
								)}
							</div>
						)}
					</section>
				);
			})}
			<p className={styles.totals}>
				{formatNumber(locale, office.people.length)} / {formatNumber(locale, office.agents.length)} /{" "}
				{formatNumber(locale, office.departments.length)}
			</p>
		</div>
	);
}

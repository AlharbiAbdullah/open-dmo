import { Bdi } from "../../i18n/bidi.tsx";
import { useLocale, useMessages } from "../../i18n/index.ts";
import { agentStatusLabel } from "../../lib/presentation/vocabulary.ts";
import { useMe } from "../../stores/me.ts";
import { type ThemePref, usePrefs } from "../../stores/prefs.ts";
import styles from "./SettingsScreen.module.css";

export function SettingsScreen() {
	const m = useMessages();
	const locale = useLocale();
	const me = useMe((s) => s.me);
	const prefs = usePrefs();

	return (
		<div className={styles.screen}>
			<section className={styles.section}>
				<h2 className={styles.title}>{m.settings.language}</h2>
				<div className={styles.choices}>
					<Choice
						active={prefs.locale === "ar"}
						label={m.common.languageNameAr}
						onPick={() => prefs.setLocale("ar")}
					/>
					<Choice
						active={prefs.locale === "en"}
						label={m.common.languageNameEn}
						onPick={() => prefs.setLocale("en")}
					/>
				</div>
			</section>

			<section className={styles.section}>
				<h2 className={styles.title}>{m.settings.theme}</h2>
				<div className={styles.choices}>
					{(
						[
							["light", m.common.themeLight],
							["dark", m.common.themeDark],
							["system", m.common.themeSystem],
						] as Array<[ThemePref, string]>
					).map(([value, label]) => (
						<Choice
							key={value}
							active={prefs.theme === value}
							label={label}
							onPick={() => prefs.setTheme(value)}
						/>
					))}
				</div>
			</section>

			<section className={styles.section}>
				<h2 className={styles.title}>{m.settings.notifications}</h2>
				{/* Native notifications ride the shell — nothing to grant in-app. */}
				<p className={styles.note}>{m.settings.notificationsGranted}</p>
			</section>

			<section className={styles.section}>
				<h2 className={styles.title}>{m.settings.myAgents}</h2>
				<ul className={styles.agents}>
					{me?.agents.map((agent) => (
						<li key={agent.id} className={styles.agentRow}>
							<span>
								<Bdi>{agent.capabilityId}</Bdi> · {agent.departmentName}
							</span>
							<span className={styles.agentStatus}>{agentStatusLabel(agent.status, locale)}</span>
						</li>
					))}
				</ul>
			</section>
		</div>
	);
}

function Choice({ active, label, onPick }: { active: boolean; label: string; onPick: () => void }) {
	return (
		<button
			type="button"
			className={active ? `${styles.choice} ${styles.choiceActive}` : styles.choice}
			onClick={onPick}
		>
			{label}
		</button>
	);
}

import styles from "./Tabs.module.css";

/** Flat tab strip (context panel). Roving tabindex, arrow-key navigation. */
export function Tabs<T extends string>({
	value,
	tabs,
	onChange,
}: {
	value: T;
	tabs: Array<{ value: T; label: string; badge?: number }>;
	onChange: (value: T) => void;
}) {
	const move = (offset: number) => {
		const index = tabs.findIndex((tab) => tab.value === value);
		const next = tabs[(index + offset + tabs.length) % tabs.length];
		if (next) onChange(next.value);
	};
	return (
		<div
			role="tablist"
			className={styles.strip}
			onKeyDown={(event) => {
				// Horizontal arrows follow reading direction: in RTL the strip
				// lays out right-to-left, so ArrowLeft advances and ArrowRight
				// goes back. Vertical arrows are direction-free.
				const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
				const forward = rtl ? "ArrowLeft" : "ArrowRight";
				const backward = rtl ? "ArrowRight" : "ArrowLeft";
				if (event.key === forward || event.key === "ArrowDown") {
					event.preventDefault();
					move(1);
				}
				if (event.key === backward || event.key === "ArrowUp") {
					event.preventDefault();
					move(-1);
				}
			}}
		>
			{tabs.map((tab) => (
				<button
					key={tab.value}
					type="button"
					role="tab"
					aria-selected={tab.value === value}
					tabIndex={tab.value === value ? 0 : -1}
					className={tab.value === value ? `${styles.tab} ${styles.active}` : styles.tab}
					onClick={() => onChange(tab.value)}
				>
					{tab.label}
					{tab.badge !== undefined && tab.badge > 0 && <span className={styles.badge}>{tab.badge}</span>}
				</button>
			))}
		</div>
	);
}

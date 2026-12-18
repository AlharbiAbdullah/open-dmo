import styles from "./SegmentedControl.module.css";

/** Fused toggle group (Ask/Act, filters). Options render as pressed toggles. */
export function SegmentedControl<T extends string>({
	value,
	options,
	onChange,
	disabled = false,
}: {
	value: T;
	options: Array<{ value: T; label: string }>;
	onChange: (value: T) => void;
	disabled?: boolean;
}) {
	return (
		<div className={styles.group}>
			{options.map((option) => (
				<button
					key={option.value}
					type="button"
					aria-pressed={option.value === value}
					className={option.value === value ? `${styles.segment} ${styles.active}` : styles.segment}
					disabled={disabled}
					onClick={() => onChange(option.value)}
				>
					{option.label}
				</button>
			))}
		</div>
	);
}

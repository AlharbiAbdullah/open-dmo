import type { CSSProperties } from "react";
import styles from "./Skeleton.module.css";

/** Ghost rows in the final list-group geometry; replaces text-only loading. */

const GHOST_WIDTHS = [44, 58, 32, 50, 62, 38, 46, 54] as const;

export function Skeleton({ rows = 4 }: { rows?: number }) {
	return (
		<output className={styles.group} aria-busy="true">
			{GHOST_WIDTHS.slice(0, rows).map((width) => (
				<div key={width} className={styles.row} style={{ "--ghost-width": `${width}%` } as CSSProperties} />
			))}
		</output>
	);
}

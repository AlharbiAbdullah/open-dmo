import type { ReactNode } from "react";
import styles from "./Kbd.module.css";

/** Keycap hint. Always LTR — shortcuts read the same in Arabic UI. */
export function Kbd({ children }: { children: ReactNode }) {
	return (
		<kbd className={styles.kbd} dir="ltr">
			{children}
		</kbd>
	);
}

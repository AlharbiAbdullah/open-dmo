import { X } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { Bdi } from "../i18n/bidi.tsx";
import { useMessages } from "../i18n/index.ts";
import { IconButton } from "../ui/Button.tsx";
import styles from "./PeekPanel.module.css";

/** Object peek inside the context panel: bar (id + close) over a scroll body.
 * Escape closes; deep links land here via `?peek=` search params. */
export function PeekPanel({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
	const m = useMessages();

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape" && !event.defaultPrevented) onClose();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [onClose]);

	return (
		<div className={styles.peek}>
			<div className={styles.bar}>
				<span className={styles.label}>
					<Bdi>{label}</Bdi>
				</span>
				<IconButton aria-label={m.common.close} onClick={onClose}>
					<X size={16} strokeWidth={1.75} aria-hidden="true" />
				</IconButton>
			</div>
			<div className={styles.body}>{children}</div>
		</div>
	);
}

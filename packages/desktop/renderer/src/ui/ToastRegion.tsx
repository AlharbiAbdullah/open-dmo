import { X } from "lucide-react";
import styles from "./ToastRegion.module.css";
import { useToasts } from "./toast-store.ts";

/** Fixed bottom-center stack of transient notices. Mount once in the shell. */
export function ToastRegion() {
	const toasts = useToasts((state) => state.toasts);
	const dismiss = useToasts((state) => state.dismiss);
	if (toasts.length === 0) return null;
	return (
		<output className={styles.region}>
			{toasts.map((toast) => (
				<div key={toast.id} className={toast.tone === "danger" ? `${styles.toast} ${styles.danger}` : styles.toast}>
					<span className={styles.text}>{toast.text}</span>
					<button type="button" className={styles.close} onClick={() => dismiss(toast.id)} aria-label="dismiss">
						<X size={14} strokeWidth={1.75} aria-hidden="true" />
					</button>
				</div>
			))}
		</output>
	);
}

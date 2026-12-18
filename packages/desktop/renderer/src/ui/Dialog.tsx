import {
	FloatingFocusManager,
	FloatingOverlay,
	FloatingPortal,
	useDismiss,
	useFloating,
	useInteractions,
	useRole,
} from "@floating-ui/react";
import type { ReactNode } from "react";
import styles from "./Dialog.module.css";

/**
 * Modal dialog on the floating-ui primitives: portal, scrim, focus trap,
 * scroll lock, aria-modal, Escape + backdrop dismiss. `locked` suppresses
 * both dismissals for ceremonies that must resolve explicitly (signing).
 */
export function Dialog({
	open,
	onClose,
	title,
	children,
	locked = false,
	width = 460,
}: {
	open: boolean;
	onClose: () => void;
	title?: ReactNode;
	children: ReactNode;
	locked?: boolean;
	width?: number;
}) {
	const { refs, context } = useFloating({
		open,
		onOpenChange: (next) => {
			if (!next) onClose();
		},
	});
	const dismiss = useDismiss(context, { enabled: !locked, outsidePressEvent: "mousedown" });
	const role = useRole(context);
	const { getFloatingProps } = useInteractions([dismiss, role]);
	if (!open) return null;
	return (
		<FloatingPortal>
			<FloatingOverlay className={styles.overlay} lockScroll>
				<FloatingFocusManager context={context} initialFocus={refs.floating}>
					<div
						ref={refs.setFloating}
						className={styles.dialog}
						style={{ maxInlineSize: width }}
						role="dialog"
						aria-modal="true"
						{...getFloatingProps()}
					>
						{title !== undefined && <h2 className={styles.title}>{title}</h2>}
						{children}
					</div>
				</FloatingFocusManager>
			</FloatingOverlay>
		</FloatingPortal>
	);
}

/** Right-aligned (inline-end) button row for dialog footers. */
export function DialogButtons({ children }: { children: ReactNode }) {
	return <div className={styles.buttons}>{children}</div>;
}

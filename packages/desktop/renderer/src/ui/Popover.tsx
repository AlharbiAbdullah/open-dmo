import {
	FloatingFocusManager,
	FloatingPortal,
	useClick,
	useDismiss,
	useFloating,
	useInteractions,
	useRole,
} from "@floating-ui/react";
import type { ReactNode } from "react";
import { useState } from "react";
import styles from "./Popover.module.css";

/** Click-anchored floating panel (attention inbox, pickers). */
export function Popover({
	trigger,
	children,
	ariaLabel,
	triggerClassName,
}: {
	trigger: ReactNode;
	children: ReactNode | ((close: () => void) => ReactNode);
	ariaLabel: string;
	triggerClassName?: string;
}) {
	const [open, setOpen] = useState(false);
	const { refs, floatingStyles, context } = useFloating({
		open,
		onOpenChange: setOpen,
		placement: "bottom-start",
	});
	const click = useClick(context);
	const dismiss = useDismiss(context);
	const role = useRole(context, { role: "dialog" });
	const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss, role]);
	const close = () => setOpen(false);
	return (
		<>
			<button
				type="button"
				ref={refs.setReference}
				className={triggerClassName ?? styles.trigger}
				aria-label={ariaLabel}
				{...getReferenceProps()}
			>
				{trigger}
			</button>
			{open && (
				<FloatingPortal>
					<FloatingFocusManager context={context}>
						<div ref={refs.setFloating} style={floatingStyles} className={styles.panel} {...getFloatingProps()}>
							{typeof children === "function" ? children(close) : children}
						</div>
					</FloatingFocusManager>
				</FloatingPortal>
			)}
		</>
	);
}

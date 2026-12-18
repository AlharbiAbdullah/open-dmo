import {
	FloatingPortal,
	useDismiss,
	useFloating,
	useFocus,
	useHover,
	useInteractions,
	useRole,
} from "@floating-ui/react";
import { cloneElement, isValidElement, type ReactElement, type Ref, useState } from "react";
import styles from "./Tooltip.module.css";

/** Hover/focus tooltip (500ms open delay). The child must accept a ref. */
export function Tooltip({ label, children }: { label: string; children: ReactElement }) {
	const [open, setOpen] = useState(false);
	const { refs, floatingStyles, context } = useFloating({
		open,
		onOpenChange: setOpen,
		placement: "bottom",
	});
	const hover = useHover(context, { delay: { open: 500 } });
	const focus = useFocus(context);
	const dismiss = useDismiss(context);
	const role = useRole(context, { role: "tooltip" });
	const { getReferenceProps, getFloatingProps } = useInteractions([hover, focus, dismiss, role]);
	if (!isValidElement(children)) return children;
	const child = children as ReactElement & { props: Record<string, unknown> };
	return (
		<>
			{cloneElement(child, {
				...getReferenceProps(child.props),
				ref: refs.setReference as Ref<unknown>,
			})}
			{open && (
				<FloatingPortal>
					<div ref={refs.setFloating} style={floatingStyles} className={styles.tip} {...getFloatingProps()}>
						{label}
					</div>
				</FloatingPortal>
			)}
		</>
	);
}

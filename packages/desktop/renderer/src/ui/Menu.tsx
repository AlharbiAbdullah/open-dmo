import {
	FloatingFocusManager,
	FloatingPortal,
	useClick,
	useDismiss,
	useFloating,
	useInteractions,
	useListNavigation,
	useRole,
} from "@floating-ui/react";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import styles from "./Menu.module.css";

export interface MenuItem {
	key: string;
	label: ReactNode;
	onSelect: () => void;
	danger?: boolean;
	disabled?: boolean;
}

/** Dropdown menu: click trigger, arrow-key navigation, Escape/outside close. */
export function Menu({ trigger, items, ariaLabel }: { trigger: ReactNode; items: MenuItem[]; ariaLabel: string }) {
	const [open, setOpen] = useState(false);
	const [activeIndex, setActiveIndex] = useState<number | null>(null);
	const listRef = useRef<Array<HTMLButtonElement | null>>([]);
	const { refs, floatingStyles, context } = useFloating({
		open,
		onOpenChange: setOpen,
		placement: "bottom-end",
	});
	const click = useClick(context);
	const dismiss = useDismiss(context);
	const role = useRole(context, { role: "menu" });
	const listNav = useListNavigation(context, {
		listRef,
		activeIndex,
		onNavigate: setActiveIndex,
	});
	const { getReferenceProps, getFloatingProps, getItemProps } = useInteractions([click, dismiss, role, listNav]);
	return (
		<>
			<button
				type="button"
				ref={refs.setReference}
				className={styles.trigger}
				aria-label={ariaLabel}
				{...getReferenceProps()}
			>
				{trigger}
			</button>
			{open && (
				<FloatingPortal>
					<FloatingFocusManager context={context} initialFocus={0}>
						<div ref={refs.setFloating} style={floatingStyles} className={styles.menu} {...getFloatingProps()}>
							{items.map((item, index) => (
								<button
									key={item.key}
									type="button"
									ref={(node) => {
										listRef.current[index] = node;
									}}
									className={item.danger ? `${styles.item} ${styles.danger}` : styles.item}
									disabled={item.disabled}
									tabIndex={activeIndex === index ? 0 : -1}
									{...getItemProps({
										onClick: () => {
											setOpen(false);
											item.onSelect();
										},
									})}
								>
									{item.label}
								</button>
							))}
						</div>
					</FloatingFocusManager>
				</FloatingPortal>
			)}
		</>
	);
}

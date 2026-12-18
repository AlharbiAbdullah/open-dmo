import type { ButtonHTMLAttributes } from "react";
import styles from "./Button.module.css";

/** The kit button. Variants map to the palette roles; screens may extend via
 * className (screen CSS is unlayered and wins over the kit). */

type Variant = "primary" | "secondary" | "ghost" | "danger";

export function Button({
	variant = "secondary",
	className,
	...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
	const cls = className ? `${styles.button} ${styles[variant]} ${className}` : `${styles.button} ${styles[variant]}`;
	return <button type="button" {...rest} className={cls} />;
}

/** Square icon-only button; pass aria-label. */
export function IconButton({ className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { "aria-label": string }) {
	const cls = className
		? `${styles.button} ${styles.ghost} ${styles.icon} ${className}`
		: `${styles.button} ${styles.ghost} ${styles.icon}`;
	return <button type="button" {...rest} className={cls} />;
}

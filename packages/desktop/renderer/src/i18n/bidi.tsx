import type { ReactNode } from "react";

/**
 * Bidi isolation for Latin tokens inside Arabic prose (task ids, control ids,
 * emails, slugs). Mandatory wherever data interpolates into translated text:
 * this is the #1 Arabic-UI defect class, so it is a component, not a habit.
 */
export function Bdi({ children }: { children: ReactNode }) {
	return <bdi>{children}</bdi>;
}

import type { CSSProperties } from "react";
import styles from "./Mark.module.css";

/**
 * The open-dmo mark, transcribed from assets/brand/open-dmo-mark.svg — that
 * file is the canonical geometry; keep the two in sync. Solid bowl (the
 * human), open stem (the agent), six fall-lines fading as they drop. Renders
 * in currentColor. Never mirror in RTL: the fall topples the same way in both
 * directions.
 */

export const FALL_PIVOT = { x: 35, y: 42 } as const;

export const FALL_LINES = [
	{ x2: 42.28, y2: 7.76, width: 1.2, opacity: 0.5 },
	{ x2: 49.24, y2: 10.03, width: 1.13, opacity: 0.422 },
	{ x2: 55.57, y2: 13.68, width: 1.06, opacity: 0.344 },
	{ x2: 61.01, y2: 18.58, width: 0.99, opacity: 0.266 },
	{ x2: 65.31, y2: 24.5, width: 0.92, opacity: 0.188 },
	{ x2: 68.29, y2: 31.18, width: 0.85, opacity: 0.11 },
] as const;

type MarkAnimation = "topple" | "metronome";

function lineStyle(index: number, x2: number, y2: number): CSSProperties {
	return {
		"--i": index,
		"--len": Math.hypot(x2 - FALL_PIVOT.x, y2 - FALL_PIVOT.y),
	} as CSSProperties;
}

export function Mark({
	size = 24,
	animate,
	className,
}: {
	size?: number;
	animate?: MarkAnimation;
	className?: string;
}) {
	const animClass = animate === "topple" ? styles.topple : animate === "metronome" ? styles.metronome : "";
	return (
		<svg
			viewBox="0 0 74 48"
			height={size}
			width={(size * 74) / 48}
			className={className ? `${animClass} ${className}`.trim() : animClass}
			aria-hidden="true"
			focusable="false"
		>
			<g fill="none" stroke="currentColor" strokeLinecap="round">
				{FALL_LINES.map((line, index) => (
					<line
						key={line.x2}
						className={styles.line}
						style={lineStyle(index, line.x2, line.y2)}
						x1={FALL_PIVOT.x}
						y1={FALL_PIVOT.y}
						x2={line.x2}
						y2={line.y2}
						strokeWidth={line.width}
						opacity={line.opacity}
					/>
				))}
			</g>
			<rect x="29" y="6" width="6" height="36" fill="none" stroke="currentColor" strokeWidth="2.8" />
			<circle cx="17" cy="32.8" r="10.6" fill="currentColor" />
		</svg>
	);
}

/** The six fall-lines alone — the decorative fan for empty states. */
export function FallLines({
	width = 128,
	faint = false,
	className,
}: {
	width?: number;
	faint?: boolean;
	className?: string;
}) {
	return (
		<svg
			viewBox="0 0 74 48"
			width={width}
			height={(width * 48) / 74}
			className={className}
			aria-hidden="true"
			focusable="false"
		>
			<g fill="none" stroke="currentColor" strokeLinecap="round">
				{FALL_LINES.map((line) => (
					<line
						key={line.x2}
						x1={FALL_PIVOT.x}
						y1={FALL_PIVOT.y}
						x2={line.x2}
						y2={line.y2}
						strokeWidth={line.width}
						opacity={faint ? line.opacity / 2 : line.opacity}
					/>
				))}
			</g>
		</svg>
	);
}

/**
 * Local preview for the welcome banner — render every layout and data state
 * at chosen widths without publishing or joining a hub. Run from the package
 * root:
 *
 *   node scripts/preview-welcome.ts               # all states, current tty width + 100 + 80 + 50
 *   node scripts/preview-welcome.ts --width 72    # one width
 *   node scripts/preview-welcome.ts --state bare  # one state
 *   node scripts/preview-welcome.ts --plain       # no colors (layout grid check)
 */

import {
	renderWelcomeBanner,
	renderWelcomeBannerPlain,
	type WelcomeData,
} from "../src/modes/interactive/welcome-art.ts";
import { initTheme } from "../src/modes/interactive/theme/theme.ts";

const STATES: Record<string, WelcomeData> = {
	full: {
		version: "0.2.8",
		name: "Yasser Example",
		title: "Hub Administrator",
		entity: "Example Authority",
		agent: "Data Analyst",
		model: "deepseek/deepseek-v4-pro",
		modelSuffix: "openrouter.ai",
		mode: "ask",
		hub: "synced 45m ago · main",
		board: { pending: 2, activeOwn: 3, capacity: 5, overdue: 1, blocked: 0, backlog: 4, backlogUrgent: 1 },
	},
	clean: {
		version: "0.2.8",
		name: "Yasser Example",
		title: "Hub Administrator",
		entity: "Example Authority",
		agent: "not paired" as never,
		model: "deepseek/deepseek-v4-pro",
		modelSuffix: "openrouter.ai",
		mode: "ask",
		hub: "synced 45m ago · main",
		board: { pending: 0, activeOwn: 0, capacity: 0, overdue: 0, blocked: 0, backlog: 0, backlogUrgent: 0 },
	},
	act: {
		version: "0.2.8",
		name: "Yasser Example",
		title: "Hub Administrator",
		entity: "Example Authority",
		agent: "Data Analyst",
		model: "deepseek/deepseek-v4-pro",
		modelSuffix: "openrouter.ai",
		mode: "act",
		hub: "synced just now · main",
		board: { pending: 0, activeOwn: 2, capacity: 5, overdue: 0, blocked: 1, backlog: 0, backlogUrgent: 0 },
	},
	bare: { version: "0.2.8", mode: "ask" },
	noboard: {
		version: "0.2.8",
		name: "Yasser Example",
		title: "Hub Administrator",
		entity: "Example Authority",
		mode: "ask",
		hub: "main · not synced yet",
	},
};

function arg(flag: string): string | undefined {
	const i = process.argv.indexOf(flag);
	return i >= 0 ? process.argv[i + 1] : undefined;
}

const plain = process.argv.includes("--plain");
const oneWidth = arg("--width");
const oneState = arg("--state");

const widths = oneWidth ? [Number(oneWidth)] : [process.stdout.columns ?? 120, 100, 80, 50];
const states = oneState ? { [oneState]: STATES[oneState] } : STATES;

if (oneState && !STATES[oneState]) {
	console.error(`unknown state "${oneState}" — one of: ${Object.keys(STATES).join(", ")}`);
	process.exit(1);
}

if (!plain) initTheme();
const render = plain ? renderWelcomeBannerPlain : renderWelcomeBanner;

for (const [name, data] of Object.entries(states)) {
	for (const width of widths) {
		console.log(`\n\x1b[7m state=${name} width=${width} \x1b[0m`);
		console.log("┄".repeat(Math.min(width, process.stdout.columns ?? width)));
		console.log(render(width, data) ?? "(does not fit — caller falls back to the plain one-line logo)");
	}
}

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, expect, test } from "vitest";
import { ActivityScreen } from "../src/features/activity/ActivityScreen.tsx";
import { ChatScreen } from "../src/features/chat/ChatScreen.tsx";
import { type TranscriptItem, useSession } from "../src/stores/session.ts";
import { flush, installFakeTransport } from "./helpers.ts";

/** Large lists render a window, not every row (@tanstack/react-virtual). */

declare global {
	var IS_REACT_ACT_ENVIRONMENT: boolean;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root | undefined;

beforeAll(() => {
	// jsdom has no layout: give scroll containers a real-looking viewport so
	// the virtualizer computes a window instead of an empty range.
	Object.defineProperty(HTMLElement.prototype, "getBoundingClientRect", {
		configurable: true,
		value: function rect(this: HTMLElement) {
			// Scroll containers get a viewport; measured rows get a row height.
			const height = this.hasAttribute("data-index") ? 44 : 600;
			return { width: 800, height, top: 0, left: 0, bottom: height, right: 800, x: 0, y: 0, toJSON: () => ({}) };
		},
	});
});

afterEach(() => {
	if (root) {
		act(() => root?.unmount());
		root = undefined;
	}
	container.remove();
});

async function render(node: ReactNode): Promise<HTMLElement> {
	container = document.createElement("div");
	document.body.appendChild(container);
	await act(async () => {
		root = createRoot(container);
		root.render(node);
		await flush(6);
	});
	return container;
}

test("500 activity entries render as a window, not 500 rows", async () => {
	const items = Array.from({ length: 500 }, (_, index) => ({
		ref: `ref-${index}`,
		entry: {
			// Chronological like the real log: contiguous day groups.
			ts: `2026-07-${String(1 + Math.floor(index / 30)).padStart(2, "0")}T10:${String(index % 60).padStart(2, "0")}:00Z`,
			actor: "governance-agent",
			action: "tool_executed:board.show",
		},
	}));
	installFakeTransport({
		activity: () => ({ items }),
	});
	const view = await render(<ActivityScreen />);
	const rendered = view.querySelectorAll("[data-index]").length;
	expect(rendered).toBeGreaterThan(0);
	expect(rendered).toBeLessThan(100);
});

test("a 200-item transcript renders as a window, not 200 rows", async () => {
	installFakeTransport({
		"session.open": () => ({ sessionId: "desk-virt-1" }),
		sessions: () => ({ items: [] }),
	});
	const items: TranscriptItem[] = Array.from({ length: 200 }, (_, index) => ({
		kind: "assistant",
		key: `a-${index}`,
		text: `رسالة ${index}`,
		ts: 1_700_000_000_000 + index * 60_000,
	}));
	useSession.setState({
		activeSessionId: "desk-virt-1",
		sessions: {
			"desk-virt-1": {
				items,
				streaming: false,
				modeStatus: "ask",
				modePending: false,
				steerQueue: [],
			},
		},
	});
	const view = await render(
		<MemoryRouter initialEntries={["/chat"]}>
			<ChatScreen />
		</MemoryRouter>,
	);
	const rendered = view.querySelectorAll("[data-index]").length;
	expect(rendered).toBeGreaterThan(0);
	expect(rendered).toBeLessThan(200);
});

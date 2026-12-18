import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { Mark } from "../src/brand/Mark.tsx";
import "./helpers.ts";

/** The mark renders the exact brand geometry (bowl + stem + six fall-lines). */

declare global {
	var IS_REACT_ACT_ENVIRONMENT: boolean;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root | undefined;

afterEach(() => {
	if (root) {
		act(() => root?.unmount());
		root = undefined;
	}
	container.remove();
});

function render(node: ReactNode): HTMLElement {
	container = document.createElement("div");
	document.body.appendChild(container);
	act(() => {
		root = createRoot(container);
		root.render(node);
	});
	return container;
}

test("Mark renders bowl, stem, and six fall-lines from the pivot", () => {
	const view = render(<Mark size={48} />);
	const svg = view.querySelector("svg");
	expect(svg?.getAttribute("viewBox")).toBe("0 0 74 48");
	expect(view.querySelectorAll("line")).toHaveLength(6);
	expect(view.querySelectorAll("rect")).toHaveLength(1);
	expect(view.querySelectorAll("circle")).toHaveLength(1);
	const circle = view.querySelector("circle");
	expect(circle?.getAttribute("r")).toBe("10.6");
	for (const line of view.querySelectorAll("line")) {
		expect(line.getAttribute("x1")).toBe("35");
		expect(line.getAttribute("y1")).toBe("42");
	}
});

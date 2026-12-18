import { act, type ReactNode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { Button } from "../src/ui/Button.tsx";
import { Dialog, DialogButtons } from "../src/ui/Dialog.tsx";
import { Menu } from "../src/ui/Menu.tsx";
import { SegmentedControl } from "../src/ui/SegmentedControl.tsx";
import "./helpers.ts";

/** Kit behaviors: Dialog focus trap + Esc, locked Dialog, Menu open, toggles. */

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

function DialogHost({ locked }: { locked?: boolean }) {
	const [open, setOpen] = useState(true);
	return (
		<Dialog open={open} locked={locked} onClose={() => setOpen(false)} title="عنوان">
			<p>محتوى</p>
			<DialogButtons>
				<Button onClick={() => setOpen(false)}>إغلاق</Button>
			</DialogButtons>
		</Dialog>
	);
}

test("Dialog renders in a portal with aria-modal and focuses inside", async () => {
	render(<DialogHost />);
	const dialog = document.querySelector("[role='dialog']");
	expect(dialog).not.toBeNull();
	expect(dialog?.getAttribute("aria-modal")).toBe("true");
	// FloatingFocusManager moves focus on a later frame — poll briefly.
	for (let i = 0; i < 20 && !dialog?.contains(document.activeElement); i++) {
		await act(async () => {
			await new Promise((resolve) => setTimeout(resolve, 15));
		});
	}
	expect(dialog?.contains(document.activeElement)).toBe(true);
});

test("Escape closes a dismissible Dialog", () => {
	render(<DialogHost />);
	expect(document.querySelector("[role='dialog']")).not.toBeNull();
	act(() => {
		document.activeElement?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
		);
	});
	expect(document.querySelector("[role='dialog']")).toBeNull();
});

test("Escape does NOT close a locked Dialog (sign ceremony)", () => {
	render(<DialogHost locked />);
	act(() => {
		document.activeElement?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
		);
	});
	expect(document.querySelector("[role='dialog']")).not.toBeNull();
});

test("Menu opens on click and renders items with menu role", () => {
	const picked: string[] = [];
	const view = render(
		<Menu
			ariaLabel="خيارات"
			trigger={<span>خيارات</span>}
			items={[
				{ key: "a", label: "الأول", onSelect: () => picked.push("a") },
				{ key: "b", label: "الثاني", onSelect: () => picked.push("b") },
			]}
		/>,
	);
	const trigger = view.querySelector("button");
	expect(trigger).not.toBeNull();
	act(() => {
		trigger?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
	});
	const menu = document.querySelector("[role='menu']");
	expect(menu).not.toBeNull();
	const items = menu ? Array.from(menu.querySelectorAll("button")) : [];
	expect(items).toHaveLength(2);
	act(() => {
		items[1]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
	});
	expect(picked).toEqual(["b"]);
	expect(document.querySelector("[role='menu']")).toBeNull();
});

function SegmentedHost() {
	const [mode, setMode] = useState<"ask" | "act">("ask");
	return (
		<SegmentedControl
			value={mode}
			onChange={setMode}
			options={[
				{ value: "ask", label: "سؤال" },
				{ value: "act", label: "تنفيذ" },
			]}
		/>
	);
}

test("SegmentedControl toggles aria-pressed on selection", () => {
	const view = render(<SegmentedHost />);
	const buttons = Array.from(view.querySelectorAll("button"));
	expect(buttons.map((button) => button.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
	act(() => {
		buttons[1]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
	});
	expect(buttons.map((button) => button.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
});

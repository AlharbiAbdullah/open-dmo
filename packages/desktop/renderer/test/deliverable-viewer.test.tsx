import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import { DeliverableViewer } from "../src/features/deliverables/DeliverableViewer.tsx";
import { ar } from "../src/i18n/ar.ts";
import { useMe } from "../src/stores/me.ts";
import { flush, installFakeTransport } from "./helpers.ts";

/** Reading + attestation: structured citations, the locked sign ceremony,
 * the version-pinned sign call (the TOCTOU guard), and the split-catch rule
 * (a previous-version failure must not hide the deliverable). */

declare global {
	var IS_REACT_ACT_ENVIRONMENT: boolean;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root | undefined;

const DETAIL = {
	summary: {
		id: "dq-plan",
		approvers: [],
		currentVersion: 2,
		status: "draft",
		canSign: true,
		openReviewFiles: 0,
	},
	versions: [
		{ version: 1, status: "draft", authoredBy: "governance-agent" },
		{ version: 2, status: "draft", authoredBy: "governance-agent" },
	],
	version: 2,
	body: "# خطة جودة البيانات\n\nالمسودة الثانية.",
	citations: [{ framework: "NDMO", clause: "DQ.3" }],
};

beforeAll(() => {
	useMe.setState({
		status: "ready",
		me: { employeeId: "4157", name: "أسامة الزهراني", authority: "member", isLeadAnywhere: false, agents: [] },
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

test("citations render as structured rows and signing posts the pinned version", async () => {
	const signCalls: unknown[] = [];
	installFakeTransport({
		deliverable: (args) => (args?.version === 1 ? { ...DETAIL, version: 1, body: "المسودة الأولى." } : DETAIL),
		"deliverable.sign": (args) => {
			signCalls.push(args);
			return { result: "signed" };
		},
	});
	const view = await render(<DeliverableViewer deliverableId="dq-plan" />);

	// Structured citations: field names + values, not a JSON dump.
	expect(view.textContent).toContain("NDMO");
	expect(view.textContent).toContain("DQ.3");
	expect(view.textContent).not.toContain("{");

	// Open the sign ceremony: attestation summary + locked dialog.
	const signButton = Array.from(view.querySelectorAll("button")).find(
		(button) => button.textContent === ar.deliverables.sign,
	);
	expect(signButton).not.toBeNull();
	await act(async () => {
		signButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		await flush();
	});
	const dialog = document.querySelector("[role='dialog']");
	expect(dialog).not.toBeNull();
	expect(dialog?.textContent).toContain(ar.deliverables.attestSigner);
	expect(dialog?.textContent).toContain("أسامة الزهراني");

	// Escape must NOT close the ceremony (locked).
	act(() => {
		document.activeElement?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
		);
	});
	expect(document.querySelector("[role='dialog']")).not.toBeNull();

	// Confirm: the call carries the version on screen (TOCTOU pin).
	const confirm = Array.from(document.querySelectorAll("button")).find(
		(button) => button.textContent === ar.deliverables.signConfirm,
	);
	await act(async () => {
		confirm?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		await flush(6);
	});
	expect(signCalls).toEqual([{ id: "dq-plan", version: 2 }]);
});

test("a previous-version fetch failure disables the diff, never the document", async () => {
	installFakeTransport({
		deliverable: (args) => {
			if (args?.version === 1) throw new Error("previous version unreadable");
			return DETAIL;
		},
	});
	const view = await render(<DeliverableViewer deliverableId="dq-plan" />);
	// The document renders (no false "not found")…
	expect(view.textContent).toContain("المسودة الثانية.");
	expect(view.textContent).not.toContain(ar.task.notFound);
	// …and the diff toggle is simply absent.
	const diffToggle = Array.from(view.querySelectorAll("button")).find(
		(button) => button.textContent === ar.deliverables.showDiff,
	);
	expect(diffToggle).toBeUndefined();
});

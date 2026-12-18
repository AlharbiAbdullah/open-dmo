import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, test } from "vitest";
import { App } from "../src/app.tsx";
import { ar } from "../src/i18n/ar.ts";
import { en } from "../src/i18n/en.ts";
import { useMe } from "../src/stores/me.ts";
import { applyDocumentPrefs, usePrefs } from "../src/stores/prefs.ts";
import { flush, type InvokeRoute, installFakeTransport } from "./helpers.ts";

/**
 * Boots the real <App/> in jsdom over the FakeTransport and asserts the
 * shells by visible text and document language state — never DOM structure:
 * join guidance for an unjoined machine; the desk shell (rail + chat +
 * context panel) for a joined employee in Arabic RTL and English LTR; old
 * deep links redirect into shell state (peeks).
 */

declare global {
	var IS_REACT_ACT_ENVIRONMENT: boolean;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root | undefined;

const ME = {
	employeeId: "4157",
	name: "أسامة الزهراني",
	authority: "member",
	isLeadAnywhere: false,
	agents: [],
};

const EMPTY_BOARD = { view: { show: [], colors: {} }, buckets: {}, upstream: [], broken: [] };

function joinedRoutes(): Record<string, InvokeRoute> {
	return {
		me: () => ME,
		"session.open": () => ({ sessionId: "desk-4157-1" }),
		sessions: () => ({ items: [] }),
		board: () => EMPTY_BOARD,
		pending: () => ({ items: [] }),
		task: () => ({
			id: "TSK-2214",
			title: "خطة جودة البيانات",
			state: "in_progress",
			overlays: [],
			allowedTransitions: [],
			departmentId: "governance",
			capabilityId: "policy-drafting",
			createdTs: "2026-07-17T10:00:00Z",
		}),
		activity: () => ({ items: [] }),
		deliverables: () => ({ items: [] }),
	};
}

afterEach(() => {
	if (root) {
		act(() => root?.unmount());
		root = undefined;
	}
	container.remove();
});

async function renderApp(initialPath: string): Promise<HTMLElement> {
	container = document.createElement("div");
	document.body.appendChild(container);
	applyDocumentPrefs(usePrefs.getState().locale, usePrefs.getState().theme);
	await act(async () => {
		root = createRoot(container);
		root.render(
			<MemoryRouter initialEntries={[initialPath]}>
				<App />
			</MemoryRouter>,
		);
		await flush(8);
	});
	return container;
}

test("unjoined machine boots into Arabic RTL join guidance", async () => {
	installFakeTransport({
		me: () => {
			throw new Error("unjoined: no office on this machine");
		},
	});
	useMe.setState({ status: "loading", me: undefined });
	const view = await renderApp("/chat");
	expect(document.documentElement.lang).toBe("ar");
	expect(document.documentElement.dir).toBe("rtl");
	expect(view.textContent).toContain(ar.join.title);
	expect(view.textContent).toContain("opendmo employee create");
});

test("joined boot renders the desk shell; locale toggle flips to English LTR", async () => {
	installFakeTransport(joinedRoutes());
	useMe.setState({ status: "loading", me: undefined });
	const view = await renderApp("/chat");
	expect(view.textContent).toContain(ar.nav.chat);
	expect(view.textContent).toContain(ar.nav.board);
	expect(view.textContent).toContain(ar.panel.myWork);
	expect(view.textContent).toContain("أسامة الزهراني");
	expect(document.documentElement.dir).toBe("rtl");

	await act(async () => {
		usePrefs.getState().setLocale("en");
		await flush();
	});
	expect(document.documentElement.dir).toBe("ltr");
	expect(document.documentElement.lang).toBe("en");
	expect(view.textContent).toContain(en.nav.board);

	await act(async () => {
		usePrefs.getState().setLocale("ar");
		await flush();
	});
});

test("/home redirects into the desk", async () => {
	installFakeTransport(joinedRoutes());
	useMe.setState({ status: "ready", me: ME });
	const view = await renderApp("/home");
	expect(view.textContent).toContain(ar.panel.myWork);
	const composer = view.querySelector(`textarea[placeholder="${ar.chat.composerPlaceholder}"]`);
	expect(composer).not.toBeNull();
});

test("old task deep link opens as a peek in the context panel", async () => {
	installFakeTransport(joinedRoutes());
	useMe.setState({ status: "ready", me: ME });
	const view = await renderApp("/tasks/TSK-2214");
	await act(async () => {
		await flush(8);
	});
	expect(view.textContent).toContain("TSK-2214");
	expect(view.textContent).toContain("خطة جودة البيانات");
});

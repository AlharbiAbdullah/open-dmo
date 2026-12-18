import { create } from "zustand";
import type { Locale } from "../i18n/messages.ts";

export type ThemePref = "light" | "dark" | "system";

interface PrefsState {
	locale: Locale;
	theme: ThemePref;
	setLocale: (locale: Locale) => void;
	setTheme: (theme: ThemePref) => void;
}

const STORAGE_KEY = "opendmo-webui-prefs";

function loadStored(): { locale?: Locale; theme?: ThemePref } {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return {};
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null) return {};
		const out: { locale?: Locale; theme?: ThemePref } = {};
		const candidate = parsed as { locale?: unknown; theme?: unknown };
		if (candidate.locale === "ar" || candidate.locale === "en") out.locale = candidate.locale;
		if (candidate.theme === "light" || candidate.theme === "dark" || candidate.theme === "system") {
			out.theme = candidate.theme;
		}
		return out;
	} catch {
		return {};
	}
}

function persist(locale: Locale, theme: ThemePref): void {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify({ locale, theme }));
	} catch {
		// Storage may be unavailable (private mode); prefs then last one session.
	}
}

function resolvedTheme(theme: ThemePref): "light" | "dark" {
	if (theme !== "system") return theme;
	return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Stamp locale + direction + theme onto <html>; the CSS keys off these. */
export function applyDocumentPrefs(locale: Locale, theme: ThemePref): void {
	const root = document.documentElement;
	root.lang = locale;
	root.dir = locale === "ar" ? "rtl" : "ltr";
	root.dataset.theme = resolvedTheme(theme);
}

const stored = loadStored();
const initialLocale: Locale = stored.locale ?? "ar";
// Dark is the design-first default; stored preferences win on upgrade.
const initialTheme: ThemePref = stored.theme ?? "dark";

export const usePrefs = create<PrefsState>((set, get) => ({
	locale: initialLocale,
	theme: initialTheme,
	setLocale: (locale) => {
		set({ locale });
		persist(locale, get().theme);
		applyDocumentPrefs(locale, get().theme);
	},
	setTheme: (theme) => {
		set({ theme });
		persist(get().locale, theme);
		applyDocumentPrefs(get().locale, theme);
	},
}));

/** Called once at startup, and again when the OS theme changes under "system". */
export function initDocumentPrefs(): void {
	applyDocumentPrefs(usePrefs.getState().locale, usePrefs.getState().theme);
	window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
		const { locale, theme } = usePrefs.getState();
		if (theme === "system") applyDocumentPrefs(locale, theme);
	});
}

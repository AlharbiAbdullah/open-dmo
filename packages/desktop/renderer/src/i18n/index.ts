import { usePrefs } from "../stores/prefs.ts";
import { ar } from "./ar.ts";
import { en } from "./en.ts";
import type { Locale, Messages } from "./messages.ts";

const catalogs: Record<Locale, Messages> = { ar, en };

export function getMessages(locale: Locale): Messages {
	return catalogs[locale];
}

/** React hook: the active catalog, re-rendering on locale change. */
export function useMessages(): Messages {
	const locale = usePrefs((s) => s.locale);
	return catalogs[locale];
}

export function useLocale(): Locale {
	return usePrefs((s) => s.locale);
}

/**
 * Pick the right plural form. Arabic has six categories (zero, one, two, few,
 * many, other); callers must provide `other` and may provide the rest.
 */
export function plural(
	locale: Locale,
	n: number,
	forms: Partial<Record<Intl.LDMLPluralRule, string>> & { other: string },
): string {
	const rule = new Intl.PluralRules(locale).select(n);
	return forms[rule] ?? forms.other;
}

export type { Locale, Messages };

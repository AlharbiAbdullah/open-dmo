import type { Locale } from "../i18n/messages.ts";

// Western (Latin) digits in BOTH locales, deliberately: the data layer is
// Latin-digit-native (task ids, versions, control ids), and mixing digit
// systems inside one row reads as a defect. Office-level Arabic-Indic digits
// would be a one-line change here if DGA guidance ever demands it.
const formatters: Record<Locale, Intl.NumberFormat> = {
	ar: new Intl.NumberFormat("ar-SA-u-nu-latn"),
	en: new Intl.NumberFormat("en"),
};

export function formatNumber(locale: Locale, n: number): string {
	return formatters[locale].format(n);
}

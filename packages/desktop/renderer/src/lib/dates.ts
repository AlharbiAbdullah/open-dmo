import type { Locale } from "../i18n/messages.ts";

// Gregorian is primary everywhere (data dates are YYYY-MM-DD). Hijri is
// display-only ambience: the Home greeting and due-date tooltips. No Hijri
// input, storage, or sorting.

const gregorian: Record<Locale, Intl.DateTimeFormat> = {
	ar: new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium" }),
	en: new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" }),
};

const gregorianLong: Record<Locale, Intl.DateTimeFormat> = {
	ar: new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "full" }),
	en: new Intl.DateTimeFormat("en-GB", { dateStyle: "full" }),
};

const hijri: Record<Locale, Intl.DateTimeFormat> = {
	ar: new Intl.DateTimeFormat("ar-SA-u-ca-islamic-umalqura-nu-latn", { dateStyle: "long" }),
	en: new Intl.DateTimeFormat("en-GB-u-ca-islamic-umalqura", { dateStyle: "long" }),
};

const timeOfDay: Record<Locale, Intl.DateTimeFormat> = {
	ar: new Intl.DateTimeFormat("ar-SA-u-nu-latn", { hour: "2-digit", minute: "2-digit", hour12: false }),
	en: new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }),
};

/** ISO instant → local wall-clock HH:MM (Latin digits per the digit policy). */
export function formatTime(locale: Locale, iso: string): string {
	return timeOfDay[locale].format(new Date(iso));
}

/** `2026-07-17` (or any Date) → localized Gregorian date. */
export function formatDate(locale: Locale, date: string | Date): string {
	return gregorian[locale].format(toDate(date));
}

/** Hijri rendering of the same moment, for tooltips and the greeting line. */
export function formatHijriDate(locale: Locale, date: string | Date): string {
	return hijri[locale].format(toDate(date));
}

/** Home-header greeting: full Gregorian primary + Hijri secondary. */
export function dualCalendarDate(locale: Locale, date: Date): { primary: string; secondary: string } {
	return { primary: gregorianLong[locale].format(date), secondary: hijri[locale].format(date) };
}

/**
 * Local calendar day key (YYYY-MM-DD in the machine's timezone) for grouping.
 * Never slice the ISO string for this: that yields the UTC day, and around
 * midnight an entry would group under one day while showing a local time
 * belonging to another.
 */
export function localDayKey(iso: string): string {
	const date = new Date(iso);
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function toDate(date: string | Date): Date {
	return typeof date === "string" ? new Date(`${date}T00:00:00`) : date;
}

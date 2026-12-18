import type { Locale } from "../../i18n/messages.ts";

/**
 * Human words for the office vocabulary that is DATA, not catalog content:
 * workflow states, action verbs, board buckets, overlays. Offices can rename
 * or add their own — unknown ids fall back to the raw id, never break.
 */

type Lex = Record<string, { en: string; ar: string }>;

const STATES: Lex = {
	queued: { en: "Queued", ar: "في الانتظار" },
	assigned: { en: "Assigned", ar: "مُسنَدة" },
	"in-progress": { en: "In progress", ar: "قيد التنفيذ" },
	review: { en: "In review", ar: "قيد المراجعة" },
	done: { en: "Done", ar: "منجزة" },
};

const ACTIONS: Lex = {
	assign: { en: "Assign", ar: "إسناد" },
	pickup: { en: "Take", ar: "استلام" },
	start: { en: "Start", ar: "بدء" },
	submit: { en: "Submit for review", ar: "إرسال للمراجعة" },
	approve: { en: "Approve", ar: "اعتماد" },
	rework: { en: "Return for rework", ar: "إعادة للتعديل" },
};

const BUCKETS: Lex = {
	own: { en: "My tasks", ar: "مهامي" },
	assigned_to_me: { en: "Waiting on me", ar: "بانتظاري" },
	handoffs_to_me: { en: "Handed to me", ar: "أُسندت إليّ" },
	backlog: { en: "Up for grabs", ar: "متاحة للاستلام" },
	downstream: { en: "My teams", ar: "فرقي" },
	approvals: { en: "Waiting on my approval", ar: "بانتظار اعتمادي" },
	blocked: { en: "Blocked", ar: "متعثّرة" },
	upstream: { en: "Upstream", ar: "الجهات الأعلى" },
};

const TIERS: Lex = {
	guarded: { en: "Guarded", ar: "حذِر" },
	balanced: { en: "Balanced", ar: "متوازن" },
	autonomous: { en: "Autonomous", ar: "مستقل" },
};

const AGENT_STATUS: Lex = {
	active: { en: "Active", ar: "نشط" },
	paused: { en: "Paused", ar: "موقوف" },
	retired: { en: "Retired", ar: "منتهٍ" },
};

const OVERLAYS: Lex = {
	overdue: { en: "Overdue", ar: "متأخرة" },
	blocked: { en: "Blocked", ar: "متعثّرة" },
	"needs-approval": { en: "Needs approval", ar: "تحتاج اعتمادًا" },
	escalated: { en: "Escalated", ar: "مُصعَّدة" },
	"waiting-for-input": { en: "Waiting for input", ar: "بانتظار رد" },
};

function pick(lex: Lex, id: string, locale: Locale): string {
	return lex[id]?.[locale] ?? id;
}

export const stateLabel = (id: string, locale: Locale) => pick(STATES, id, locale);
export const tierLabel = (id: string, locale: Locale) => pick(TIERS, id, locale);
export const agentStatusLabel = (id: string, locale: Locale) => pick(AGENT_STATUS, id, locale);
export const actionLabel = (id: string, locale: Locale) => pick(ACTIONS, id, locale);
export const bucketLabel = (id: string, locale: Locale) => pick(BUCKETS, id, locale);
export const overlayLabel = (id: string, locale: Locale) => pick(OVERLAYS, id, locale);

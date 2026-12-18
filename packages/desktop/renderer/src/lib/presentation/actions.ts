import type { Locale } from "../../i18n/messages.ts";
import type { ActivityEntryData } from "../../protocol.ts";
import { toolActionLabel } from "./tools.ts";

/**
 * Humanize one activity entry into a sentence fragment (the actor renders
 * separately). Unknown actions fall back to the raw id — offices extend the
 * activity vocabulary freely and nothing breaks.
 */
export function actionLine(locale: Locale, entry: ActivityEntryData): string {
	const ar = locale === "ar";
	const subject = Array.isArray(entry.subject) ? entry.subject.join(", ") : entry.subject;
	const version = entry.version !== undefined ? ` v${entry.version}` : "";

	if (entry.action === "task_created") {
		return ar ? `أنشأ مهمة "${subject ?? entry.task ?? ""}"` : `created the task "${subject ?? entry.task ?? ""}"`;
	}
	if (entry.action === "workflow_transition" && entry.from && entry.to) {
		return ar
			? `نقل ${entry.task ?? ""}: ${entry.from} → ${entry.to}`
			: `moved ${entry.task ?? ""}: ${entry.from} → ${entry.to}`;
	}
	if (entry.action === "deliverable_signed") {
		return ar ? `وقّع "${subject}"${version}` : `signed "${subject}"${version}`;
	}
	if (entry.action === "draft_written") {
		return ar ? `كتب مسودة "${subject}"${version}` : `drafted "${subject}"${version}`;
	}
	if (entry.action.startsWith("tool_executed:")) {
		const tool = entry.action.slice("tool_executed:".length);
		return ar ? `نفّذ: ${toolActionLabel(locale, tool)}` : `did: ${toolActionLabel(locale, tool)}`;
	}
	if (entry.action.startsWith("tool_failed:")) {
		const tool = entry.action.slice("tool_failed:".length);
		return ar ? `فشل: ${toolActionLabel(locale, tool)}` : `failed: ${toolActionLabel(locale, tool)}`;
	}
	return subject ? `${entry.action} · ${subject}` : entry.action;
}

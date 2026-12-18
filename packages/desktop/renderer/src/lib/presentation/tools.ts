import type { Locale } from "../../i18n/messages.ts";

/**
 * Plain-language narration for agent tool activity — keyed on the six DMO
 * tool names, argument-aware where it helps a non-technical reader. Unknown
 * tools (future connectors) fall back to the raw name; file paths under
 * output/ become "the draft of <id>", never a path.
 */

function str(args: Record<string, unknown> | undefined, key: string): string | undefined {
	const value = args?.[key];
	return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** output/<deliverable>/vN.md → the deliverable id; anything else → undefined. */
export function deliverableOf(path: string | undefined): string | undefined {
	if (!path) return undefined;
	const match = /(?:^|\/)output\/([^/]+)\//.exec(path);
	return match?.[1];
}

export function toolLine(locale: Locale, toolName: string, args?: Record<string, unknown>): string {
	const ar = locale === "ar";
	switch (toolName) {
		case "knowledge-base.lookup": {
			const query = str(args, "query");
			return ar
				? `يبحث في الأطر الوطنية${query ? ` عن "${query}"` : ""}…`
				: `Looking up${query ? ` "${query}"` : ""} in the national frameworks…`;
		}
		case "filesystem.read": {
			const path = str(args, "path");
			return ar ? `يقرأ ${path ?? "ملفًا"}…` : `Reading ${path ?? "a file"}…`;
		}
		case "filesystem.list":
			return ar ? "يستعرض ملفات المكتب…" : "Browsing the office files…";
		case "filesystem.write": {
			const deliverable = deliverableOf(str(args, "path"));
			return deliverable
				? ar
					? `يحفظ مسودة "${deliverable}"…`
					: `Saving a draft of "${deliverable}"…`
				: ar
					? "يحفظ ملفًا…"
					: "Saving a file…";
		}
		case "activity.read":
			return ar ? "يطّلع على نشاط المكتب…" : "Checking the office activity…";
		case "activity.append":
			return ar ? "يسجّل في نشاط المكتب…" : "Logging to the office activity…";
		case "tasks.create":
			return ar ? "ينشئ مهمة على اللوحة…" : "Creating a task on the Board…";
		case "tasks.update":
			return ar ? "يحدّث مهمة على اللوحة…" : "Updating a task on the Board…";
		default:
			return ar ? `يستخدم ${toolName}…` : `Using ${toolName}…`;
	}
}

/** Short noun label for approval cards ("Save a draft", not a sentence). */
export function toolActionLabel(locale: Locale, toolName: string): string {
	const ar = locale === "ar";
	switch (toolName) {
		case "filesystem.write":
			return ar ? "حفظ ملف" : "Save a file";
		case "activity.append":
			return ar ? "تسجيل نشاط" : "Log activity";
		case "tasks.create":
			return ar ? "إنشاء مهمة" : "Create a task";
		case "tasks.update":
			return ar ? "تحديث مهمة" : "Update a task";
		default:
			return toolName;
	}
}

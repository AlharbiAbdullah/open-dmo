import type { BoardDto, ClientFrame, MeDto, OfficeDto, ServerFrame } from "../protocol.ts";
import type { Transport } from "./transport.ts";

/**
 * In-process fixture transport (port of the web tier's dev/mock-server.mjs):
 * lets `vite dev` and the test rig run the full UI with no shell, engine, or
 * LLM. Streams a word-at-a-time reply, walks the Act-mode approval flow, and
 * serves the office fixtures.
 */

const SESSION = "mock-session-1";

const ME: MeDto = {
	employeeId: "faisal",
	name: "Faisal Aldossari",
	title: "BI Developer",
	homeDepartmentId: "bi-data-analytics",
	homeDepartmentName: "BI & Data Analytics",
	authority: "member",
	isLeadAnywhere: false,
	agents: [
		{
			id: "faisal.bi-data-analytics.bi-developer",
			employeeId: "faisal",
			departmentId: "bi-data-analytics",
			departmentName: "BI & Data Analytics",
			capabilityId: "bi-developer",
			status: "available",
		},
	],
};

const OFFICE: OfficeDto = {
	departments: [
		{
			id: "bi-data-analytics",
			name: "BI & Data Analytics",
			purpose: "Dashboards and analytics for the entity.",
			wipLimit: 6,
			managerId: "nora",
			managerName: "Nora Almutairi",
			memberCount: 3,
			assetCount: 1,
		},
	],
	people: [
		{
			id: "nora",
			name: "Nora Almutairi",
			title: "BI Manager",
			authority: "manager",
			homeDepartmentId: "bi-data-analytics",
			status: "active",
		},
		{
			id: "faisal",
			name: "Faisal Aldossari",
			title: "BI Developer",
			authority: "member",
			homeDepartmentId: "bi-data-analytics",
			status: "active",
		},
	],
	agents: [
		{
			id: "a1",
			employeeId: "nora",
			departmentId: "bi-data-analytics",
			departmentName: "BI & Data Analytics",
			capabilityId: "bi-manager",
			status: "available",
		},
		{
			id: "a2",
			employeeId: "faisal",
			departmentId: "bi-data-analytics",
			departmentName: "BI & Data Analytics",
			capabilityId: "bi-developer",
			status: "available",
		},
	],
	assets: [
		{
			id: "as1",
			name: "Executive Dashboard",
			type: "dashboard",
			ownerEmployeeId: "nora",
			departmentId: "bi-data-analytics",
		},
	],
};

const BOARD: BoardDto = {
	view: { name: "employee_default", show: [], colors: {} },
	buckets: {},
	upstream: [],
	broken: [],
	summary: { pending: 0, activeOwn: 0, capacity: 0, overdue: 0, blocked: 0, backlog: 0, backlogUrgent: 0 },
};

const ACTIVITY = {
	items: [
		{
			ref: "a#L1",
			entry: {
				ts: "2026-07-17T08:12:00Z",
				actor: "Faisal Aldossari",
				action: "task_created",
				subject: "لوحة الرواتب",
				task: "20260717-faisal-1",
				employee: "faisal",
			},
		},
		{
			ref: "a#L2",
			entry: {
				ts: "2026-07-17T09:03:00Z",
				actor: "bi-developer-agent",
				action: "tool_executed:knowledge-base.lookup",
				human_approver: "Faisal Aldossari",
				tags: ["harness"],
			},
		},
		{
			ref: "a#L3",
			entry: {
				ts: "2026-07-17T09:05:00Z",
				actor: "bi-developer-agent",
				action: "draft_written",
				subject: "dq-policy",
				version: 1,
				tags: ["deliverable"],
			},
		},
		{
			ref: "a#L4",
			entry: {
				ts: "2026-07-17T10:30:00Z",
				actor: "Nora Almutairi",
				action: "deliverable_signed",
				subject: "dq-policy",
				version: 1,
				human_approver: "Nora Almutairi",
				tags: ["deliverable", "sign-off"],
			},
		},
	],
};

const DELIVERABLE_SUMMARY = {
	id: "dq-policy",
	ownerCapabilityId: "bi-developer",
	approvers: ["bi-manager"],
	currentVersion: 2,
	status: "draft",
	canSign: true,
	openReviewFiles: 1,
};

function deliverableDetail(version: number) {
	return {
		summary: DELIVERABLE_SUMMARY,
		versions: [
			{
				version: 1,
				status: "signed",
				authoredBy: "bi-developer-agent",
				signedBy: "Nora Almutairi",
				signedAt: "2026-07-16T10:00:00Z",
			},
			{ version: 2, status: "draft", authoredBy: "bi-developer-agent" },
		],
		version,
		body:
			version === 1
				? "# سياسة جودة البيانات\n\nالنسخة الأولى من السياسة تغطي ضوابط NDMO الأساسية."
				: "# سياسة جودة البيانات\n\nالنسخة الثانية من السياسة تغطي ضوابط NDMO الأساسية وتضيف مؤشرات القياس الدورية.",
		citations: { canonical: "DG-1.2", ndmo: "NDMO-DG-1.2", pdpl: "PDPL-ART-12" },
	};
}

export function createMockTransport(): Transport {
	const listeners = new Set<(frame: ServerFrame) => void>();
	let counter = 0;
	let mode: "ask" | "act" = "ask";

	const emit = (frame: ServerFrame) => {
		for (const listener of listeners) listener(frame);
	};
	const event = (payload: unknown) => emit({ type: "event", sessionId: SESSION, payload });
	const modeStatus = () =>
		emit({
			type: "dialog",
			sessionId: SESSION,
			payload: {
				id: `st-${++counter}`,
				method: "setStatus",
				statusKey: "mode",
				statusText: mode === "ask" ? "ask" : "act · guarded",
			},
		});

	const streamReply = (reply: string, after?: () => void) => {
		event({ type: "agent_start" });
		event({ type: "message_start", message: { role: "assistant", content: [] } });
		let text = "";
		const words = reply.split(" ");
		const tick = setInterval(() => {
			const word = words.shift();
			if (word === undefined) {
				clearInterval(tick);
				event({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text }] } });
				event({ type: "agent_end", messages: [] });
				after?.();
				return;
			}
			text += (text ? " " : "") + word;
			event({ type: "message_update", message: { role: "assistant", content: [{ type: "text", text }] } });
		}, 40);
	};

	const onPrompt = (message: string) => {
		if (message === "/act" || message === "/ask") {
			mode = message.slice(1) as "ask" | "act";
			modeStatus();
			return;
		}
		if (mode === "act" && /draft|مسودة|اكتب/.test(message)) {
			event({
				type: "tool_execution_start",
				toolCallId: "tc-1",
				toolName: "knowledge-base.lookup",
				args: { query: "NDMO DQ" },
			});
			setTimeout(() => {
				event({
					type: "tool_execution_end",
					toolCallId: "tc-1",
					toolName: "knowledge-base.lookup",
					isError: false,
				});
				emit({
					type: "dialog",
					sessionId: SESSION,
					payload: {
						id: `dlg-${++counter}`,
						method: "confirm",
						title: "Allow filesystem.write?",
						message: "Guarded tier: every write asks.",
					},
					meta: {
						destructive: false,
						reasonCode: "filesystem.write",
						params: { tier: "guarded" },
						prose: "Guarded tier: every write asks.",
					},
				});
			}, 600);
			return;
		}
		streamReply(`This is the MOCK office agent. You said: "${message}". الوكيل التجريبي يرد عليك أيضًا بالعربية.`);
	};

	return {
		send(frame: ClientFrame): boolean {
			if (frame.type === "dialog_response") {
				const confirmed = "confirmed" in frame.payload && frame.payload.confirmed === true;
				emit({
					type: "dialog_resolved",
					sessionId: SESSION,
					id: frame.payload.id,
					outcome: "answered",
					allowed: confirmed,
				});
				if (confirmed) {
					event({
						type: "tool_execution_start",
						toolCallId: "tc-2",
						toolName: "filesystem.write",
						args: { path: "system/output/dq-policy/v1.md" },
					});
					event({ type: "tool_execution_end", toolCallId: "tc-2", toolName: "filesystem.write", isError: false });
					streamReply("تم حفظ المسودة v1 من سياسة جودة البيانات. راجعها من صفحة المخرجات.");
				} else {
					streamReply("حسنًا، لن أحفظ شيئًا. أخبرني بما تريد تعديله.");
				}
				return true;
			}
			if (frame.type === "rpc") {
				const payload = frame.payload;
				if (payload.type === "prompt") onPrompt(payload.message);
				if (payload.type === "get_messages") {
					emit({
						type: "rpc_response",
						sessionId: frame.sessionId,
						payload: {
							id: payload.id,
							type: "response",
							command: "get_messages",
							success: true,
							data: { messages: [] },
						},
					});
				}
				return true;
			}
			return true;
		},

		onFrame(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},

		invoke<T>(verb: string, args?: Record<string, unknown>): Promise<T> {
			switch (verb) {
				case "me":
					return Promise.resolve(ME as T);
				case "office":
					return Promise.resolve(OFFICE as T);
				case "board":
					return Promise.resolve(BOARD as T);
				case "pending":
					return Promise.resolve({ items: [] } as T);
				case "activity":
					return Promise.resolve(ACTIVITY as T);
				case "deliverables":
					return Promise.resolve({ items: [DELIVERABLE_SUMMARY] } as T);
				case "deliverable": {
					const version = typeof args?.version === "number" ? args.version : 2;
					return Promise.resolve(deliverableDetail(version) as T);
				}
				case "deliverable.sign":
					return Promise.resolve({ version: 2, preservedEdit: false } as T);
				case "task.act":
					return Promise.resolve({ result: "moved" } as T);
				case "sessions":
					return Promise.resolve({ items: [{ sessionId: SESSION, live: true, pendingDialogCount: 0 }] } as T);
				case "session.open":
					setTimeout(() => {
						emit({ type: "session_status", sessionId: SESSION, state: "ready" });
						modeStatus();
					}, 0);
					return Promise.resolve({ sessionId: SESSION } as T);
				case "notify":
					return Promise.resolve(undefined as T);
				case "sync":
					return Promise.resolve({ result: "synced" } as T);
				default:
					return Promise.reject(new Error(`mock has no verb "${verb}"`));
			}
		},
	};
}

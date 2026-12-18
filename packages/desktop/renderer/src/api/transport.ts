import type {
	ActivityEntryDto,
	BoardDto,
	ClientFrame,
	DeliverableDetailDto,
	DeliverableSummaryDto,
	MeDto,
	OfficeDto,
	ServerFrame,
	SessionSummaryDto,
	TaskDto,
} from "../protocol.ts";

/**
 * The renderer's ONE channel to the shell. Two implementations: the preload
 * bridge (window.opendmo, real engine + office) and the in-process mock
 * (vite dev + tests). Stores and screens never know which one is active.
 *
 * `send` is synchronous fire-and-forget for session frames and reports
 * whether the frame actually left — callers must not fake optimistic state
 * when it returns false. `invoke` is the request/response surface that
 * replaced the web tier's REST endpoints one-for-one.
 */
export interface Transport {
	send(frame: ClientFrame): boolean;
	onFrame(listener: (frame: ServerFrame) => void): () => void;
	invoke<T>(verb: string, args?: Record<string, unknown>): Promise<T>;
}

let active: Transport | undefined;

export function setTransport(next: Transport): void {
	active = next;
}

export function transport(): Transport {
	if (!active) throw new Error("transport not initialized — main.tsx sets it before render");
	return active;
}

/** Typed verbs over `invoke` — the read/write surface of the main process. */
export const api = {
	me: () => transport().invoke<MeDto>("me"),
	office: () => transport().invoke<OfficeDto>("office"),
	board: () => transport().invoke<BoardDto>("board"),
	pending: () => transport().invoke<{ items: TaskDto[] }>("pending"),
	activity: (filter?: { task?: string; limit?: number }) =>
		transport().invoke<{ items: ActivityEntryDto[] }>("activity", filter),
	task: (id: string) => transport().invoke<TaskDto>("task", { id }),
	taskAct: (id: string, verb: string, body?: Record<string, string>) =>
		// body spreads FIRST: id/verb are trusted and must never be clobbered.
		transport().invoke<{ result: string }>("task.act", { ...body, id, verb }),
	deliverables: () => transport().invoke<{ items: DeliverableSummaryDto[] }>("deliverables"),
	deliverable: (id: string, version?: number) =>
		transport().invoke<DeliverableDetailDto>("deliverable", version === undefined ? { id } : { id, version }),
	deliverableSign: (id: string, version: number) =>
		transport().invoke<{ version: number; preservedEdit: boolean }>("deliverable.sign", { id, version }),
	sessions: () => transport().invoke<{ items: SessionSummaryDto[] }>("sessions"),
	sessionOpen: (sessionId?: string) =>
		transport().invoke<{ sessionId: string }>("session.open", sessionId === undefined ? undefined : { sessionId }),
	/** Native notification via the shell; the renderer decides WHEN (attention logic lives here). */
	notify: (notice: { title: string; body?: string; sessionId?: string }) => transport().invoke<void>("notify", notice),
	sync: () => transport().invoke<{ result: string }>("sync"),
};

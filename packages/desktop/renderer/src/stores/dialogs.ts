import { create } from "zustand";
import { api, transport } from "../api/transport.ts";
import { getMessages } from "../i18n/index.ts";
import type { DialogAnswer, DialogMeta, DialogRequest, ServerFrame } from "../protocol.ts";
import { useToasts } from "../ui/toast-store.ts";
import { usePrefs } from "./prefs.ts";
import { useSession } from "./session.ts";

/**
 * The blocking-dialog queue: approval confirms, selects, inputs, editors.
 * FIFO, one active card; pending dialogs survive reloads (the server replays
 * them on attach) and resolve across every tab (dialog_resolved). Answered
 * or expired dialogs drop into the chat transcript as audit records.
 */

export interface QueuedDialog {
	sessionId: string;
	payload: DialogRequest;
	meta?: DialogMeta;
	/** Absolute server deadline for blocking dialogs (denied at this time). */
	expiresAt?: number;
}

interface DialogsState {
	queue: QueuedDialog[];
	answer(dialog: QueuedDialog, answer: DialogAnswer): void;
	wire(): void;
}

const BLOCKING = new Set(["confirm", "select", "input", "editor"]);
let wired = false;

export const useDialogs = create<DialogsState>((set, get) => {
	const record = (dialog: QueuedDialog, outcome: "allowed" | "denied" | "expired") => {
		useSession.getState().addDialogRecord(dialog.sessionId, { toolName: dialog.meta?.reasonCode, outcome });
	};

	const onFrame = (frame: ServerFrame) => {
		if (frame.type === "dialog") {
			if (!BLOCKING.has(frame.payload.method)) return;
			set((state) =>
				state.queue.some((queued) => queued.payload.id === frame.payload.id)
					? state
					: {
							queue: [
								...state.queue,
								{
									sessionId: frame.sessionId,
									payload: frame.payload,
									meta: frame.meta,
									expiresAt: frame.expiresAt,
								},
							],
						},
			);
			// An unfocused window gets a native nudge via the shell — the
			// renderer owns the WHEN, main only shows and focus-routes. In a
			// desktop window "unfocused" is hasFocus(), not just page hidden.
			if (document.hidden || !document.hasFocus()) {
				api.notify({
					title: getMessages(usePrefs.getState().locale).dialogs.agentNeedsYou,
					sessionId: frame.sessionId,
				}).catch(() => {
					// a broken notifier must never break the queue
				});
			}
			return;
		}
		if (frame.type === "session_status" && frame.state === "exited") {
			// The child is gone: its cards can never resolve — drop them so the
			// composer unlocks (the transcript's exited banner carries restart).
			set((state) => ({ queue: state.queue.filter((queued) => queued.sessionId !== frame.sessionId) }));
			return;
		}
		if (frame.type === "dialog_resolved") {
			// THE audit authority: the card drops and the transcript records only
			// when the shell confirms the resolution — never optimistically.
			const queued = get().queue.find((candidate) => candidate.payload.id === frame.id);
			if (!queued) return;
			set((state) => ({ queue: state.queue.filter((candidate) => candidate.payload.id !== frame.id) }));
			record(queued, frame.outcome === "expired" ? "expired" : frame.allowed ? "allowed" : "denied");
		}
	};

	return {
		queue: [],

		wire() {
			if (wired) return;
			wired = true;
			transport().onFrame(onFrame);
		},

		answer(dialog, answer) {
			// Send only. The card stays until the shell's dialog_resolved frame
			// confirms the outcome — the audit record follows the authority. A
			// send the shell refuses (dead child) gets a visible toast, not a
			// silent no-op. The shell side is idempotent by dialog id.
			const sent = transport().send({ type: "dialog_response", sessionId: dialog.sessionId, payload: answer });
			if (!sent) {
				useToasts.getState().push(getMessages(usePrefs.getState().locale).chat.promptNotSent, "danger");
			}
		},
	};
});

import { create } from "zustand";
import { api, transport } from "../api/transport.ts";
import type { BoardDto, TaskDto } from "../protocol.ts";

/**
 * Office state for the Board and task detail: fetched over the shell
 * transport, refetched when main pushes office_changed (own writes, sync)
 * and on window focus — the desktop way to catch TUI-side changes on the
 * same machine. No polling.
 */

interface BoardState {
	board?: BoardDto;
	pending: TaskDto[];
	loading: boolean;
	error?: string;
	refresh(): Promise<void>;
	/** Run a task verb; refreshes on success; returns the engine's line. */
	act(taskId: string, verb: string, body?: Record<string, string>): Promise<string>;
}

let wired = false;
let refreshGen = 0;

export const useBoard = create<BoardState>((set, get) => ({
	pending: [],
	loading: false,

	async refresh() {
		if (!wired) {
			wired = true;
			transport().onFrame((frame) => {
				if (frame.type === "office_changed") void get().refresh();
			});
			window.addEventListener("focus", () => void get().refresh());
		}
		// Focus + office_changed bursts overlap: only the NEWEST request may
		// commit, or an older snapshot could overwrite a fresher one.
		const gen = ++refreshGen;
		set({ loading: true });
		try {
			const [board, pending] = await Promise.all([api.board(), api.pending()]);
			if (gen !== refreshGen) return;
			set({ board, pending: pending.items, loading: false, error: undefined });
		} catch (error) {
			if (gen !== refreshGen) return;
			set({ loading: false, error: error instanceof Error ? error.message : String(error) });
		}
	},

	async act(taskId, verb, body) {
		const { result } = await api.taskAct(taskId, verb, body);
		await get().refresh();
		return result;
	},
}));

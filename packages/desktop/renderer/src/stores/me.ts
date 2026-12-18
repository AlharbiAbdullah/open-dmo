import { create } from "zustand";
import { api } from "../api/transport.ts";
import type { MeDto } from "../protocol.ts";

/**
 * Who is at this desk. No auth: the OS user IS the joined employee; the main
 * process reads me.md from ~/.open-dmo. `unjoined` renders the join-guidance
 * screen (the machine has no office yet); `error` covers a broken layer.
 */

type MeStatus = "loading" | "ready" | "unjoined" | "error";

interface MeState {
	status: MeStatus;
	me?: MeDto;
	error?: string;
	bootstrap(): Promise<void>;
}

export const useMe = create<MeState>((set) => ({
	status: "loading",

	async bootstrap() {
		try {
			const me = await api.me();
			set({ status: "ready", me, error: undefined });
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			set({
				// CONTRACT with office-ipc.ts identity(): the unjoined rejection
				// message carries the stable "unjoined:" code token (IPC flattens
				// errors to strings; the token is the machine-readable part).
				status: message.includes("unjoined:") ? "unjoined" : "error",
				me: undefined,
				error: message,
			});
		}
	},
}));

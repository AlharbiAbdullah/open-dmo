import { create } from "zustand";

/** App-wide transient notices. Auto-dismiss after 7s; explicit dismiss too. */

export interface ToastItem {
	id: number;
	text: string;
	tone: "info" | "danger";
}

interface ToastState {
	toasts: ToastItem[];
	push(text: string, tone?: "info" | "danger"): void;
	dismiss(id: number): void;
}

let nextId = 0;

export const useToasts = create<ToastState>((set) => ({
	toasts: [],
	push(text, tone = "info") {
		const id = ++nextId;
		set((state) => ({ toasts: [...state.toasts, { id, text, tone }] }));
		setTimeout(() => {
			set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
		}, 7000);
	},
	dismiss(id) {
		set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
	},
}));

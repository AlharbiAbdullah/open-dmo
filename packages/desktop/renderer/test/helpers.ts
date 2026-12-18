import { setTransport, type Transport } from "../src/api/transport.ts";
import type { ClientFrame, ServerFrame } from "../src/protocol.ts";

/**
 * Shared test harness for the renderer suites: a FakeTransport the stores
 * drive (in place of the shell's IPC bridge), plus jsdom stubs. One harness
 * for every suite — no per-file mock rolling.
 */

// jsdom ships no scrollIntoView; the chat surface calls it on every append.
if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
	Element.prototype.scrollIntoView = () => {};
}

// jsdom ships no ResizeObserver; @tanstack/react-virtual sizes its scroll
// viewport from the observer's initial delivery, so the stub must fire once
// with a real-looking box for the observed element.
if (typeof globalThis.ResizeObserver === "undefined") {
	class FakeResizeObserver {
		private readonly callback: (entries: unknown[], observer: FakeResizeObserver) => void;

		constructor(callback: (entries: unknown[], observer: FakeResizeObserver) => void) {
			this.callback = callback;
		}

		observe(target: Element): void {
			const rect = target.getBoundingClientRect();
			const size = { inlineSize: rect.width, blockSize: rect.height };
			queueMicrotask(() =>
				this.callback([{ target, contentRect: rect, borderBoxSize: [size], contentBoxSize: [size] }], this),
			);
		}

		unobserve(): void {}
		disconnect(): void {}
	}
	globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
}

export type InvokeRoute = (args?: Record<string, unknown>) => unknown;

export class FakeTransport implements Transport {
	/** Frames that actually left (send returned true). */
	sent: ClientFrame[] = [];
	/** Flip to false to simulate a dead session child (send reports failure). */
	sendResult = true;
	/** Verb → result (return a value or throw). Unrouted verbs reject. */
	routes: Record<string, InvokeRoute> = {};
	invoked: Array<{ verb: string; args?: Record<string, unknown> }> = [];
	private readonly listeners = new Set<(frame: ServerFrame) => void>();

	send(frame: ClientFrame): boolean {
		if (!this.sendResult) return false;
		this.sent.push(frame);
		return true;
	}

	onFrame(listener: (frame: ServerFrame) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	invoke<T>(verb: string, args?: Record<string, unknown>): Promise<T> {
		this.invoked.push({ verb, args });
		const route = this.routes[verb];
		if (!route) return Promise.reject(new Error(`fake transport has no verb "${verb}"`));
		try {
			return Promise.resolve(route(args) as T);
		} catch (error) {
			return Promise.reject(error instanceof Error ? error : new Error(String(error)));
		}
	}

	/** Test-side: deliver a shell frame to every subscriber. */
	emit(frame: ServerFrame): void {
		for (const listener of [...this.listeners]) listener(frame);
	}
}

/** Install a FakeTransport as the active transport and return it. */
export function installFakeTransport(routes: Record<string, InvokeRoute> = {}): FakeTransport {
	const fake = new FakeTransport();
	fake.routes = routes;
	setTransport(fake);
	return fake;
}

/** Flush pending microtasks (awaited promise chains in the code under test). */
export async function flush(times = 3): Promise<void> {
	for (let i = 0; i < times; i++) {
		await Promise.resolve();
	}
}

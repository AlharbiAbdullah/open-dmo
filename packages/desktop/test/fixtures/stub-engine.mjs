// Stub RPC engine for session-manager tests: speaks just enough of the
// rpc-mode stdout protocol (canned JSONL) — no engine, no LLM, no filesystem.
// Port of the web tier's web-stub-child.mjs (webui-v2-archive).
import { createInterface } from "node:readline";

const out = (obj) => process.stdout.write(`${JSON.stringify(obj)}\n`);

const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
	let cmd;
	try {
		cmd = JSON.parse(line);
	} catch {
		return;
	}
	if (cmd.type === "get_state") {
		out({
			id: cmd.id,
			type: "response",
			command: "get_state",
			success: true,
			data: { sessionId: "stub-session-1", isStreaming: false, messageCount: 0 },
		});
		return;
	}
	if (cmd.type === "switch_session") {
		out({ id: cmd.id, type: "response", command: "switch_session", success: true, data: { cancelled: false } });
		return;
	}
	if (cmd.type === "prompt") {
		out({ id: cmd.id, type: "response", command: "prompt", success: true });
		if (String(cmd.message).includes("confirm-me")) {
			// Mirrors the real extension's gate: the envelope exists ONLY when
			// the shell set OPENDMO_DESKTOP=1 in this child's env — so the test
			// proves the spawn env, not just the parser.
			const message =
				process.env.OPENDMO_DESKTOP === "1"
					? JSON.stringify({
							v: 1,
							tool: "filesystem.write",
							actionType: "write:filesystem",
							destructive: false,
							prose: "write a draft",
						})
					: "write a draft";
			out({
				type: "extension_ui_request",
				id: "dlg-1",
				method: "confirm",
				title: "Allow filesystem.write?",
				message,
			});
			return;
		}
		if (String(cmd.message).includes("die-now")) {
			process.exit(7);
		}
		out({ type: "agent_start" });
		out({ type: "message_update", chunk: 1 });
		out({ type: "message_update", chunk: 2 });
		out({ type: "agent_end", messages: [] });
		return;
	}
	if (cmd.type === "extension_ui_response") {
		out({ type: "confirm_result", id: cmd.id, cancelled: cmd.cancelled === true, confirmed: cmd.confirmed === true });
		out({ type: "agent_end", messages: [] });
	}
});

process.stdin.on("end", () => process.exit(0));
process.on("SIGTERM", () => process.exit(143));

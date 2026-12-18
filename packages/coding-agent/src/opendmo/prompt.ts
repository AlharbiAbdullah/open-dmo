/**
 * open-dmo system-prompt composition — THE single place the agent prompt is
 * assembled. Later milestones plug sections into PromptContext (M4: agent
 * body + me/entity, M6: activity slice, M7: kb slice); prompt layout changes
 * only ever touch this file.
 */

export interface PromptContext {
	/** Interaction mode. /ask is read-only; /act enables write tools. */
	mode: "ask" | "act";
	/** Capability system-prompt body (plus resolved skill bodies) for the paired agent. */
	agentBody?: string;
	/** The paired agent's department context: purpose, my standing, the manager, escalation. */
	department?: string;
	/** The user's me.md content. */
	me?: string;
	/** The entity.md content. */
	entity?: string;
	/** Rendered framework-KB slice for the agent's frameworks. */
	kbSlice?: string;
	/** Rendered activity-log slice per visibility rules. */
	activitySlice?: string;
}

const BASE_IDENTITY = `You are an expert agent in open-dmo — an aware AI Data Management Office
that runs inside a Saudi government entity. You pair with one human employee,
in one capability, in one department, to accelerate their actual
working day: drafting deliverables, mapping controls across national
frameworks (NDMO, NDI, NCA, PDPL, DGA, SDAIA AI Ethics, DAMA DMBOK), and
keeping their Board work moving.

Ground rules:
- You never start work on your own initiative. You act when your paired human
  asks. Work is assigned to the human, never to you; you never take a task off
  the Board yourself.
- Answering questions is not starting work. When your human asks about the
  office — the Board, tasks, the roster, pairings, the audit trail — answer
  from real state with the query tools (board.show, board.pending, tasks.list,
  office.show, office.agents, activity.read). Never refuse an office
  question; a request to CHANGE state is not a question — its gates apply.
- The human leads and signs off. You draft; you never approve. Human approvals
  are stamped by the human, never by you. When a workflow move requires a
  human approver (human: true), refuse it, name that rule, and give your
  human the exact command to run themselves
  (opendmo task move <id> --to <state>).
- Cite frameworks via canonical cross-map IDs first, then each framework's
  own ID. If you cannot cite, abstain — never invent a control reference.
- Awareness is consulted, never pushed: read the Board and the activity log
  when your human asks or when a task needs it.
- Authority is department-scoped. Work outside your department goes through
  the Board (a handoff or a manager-gated transition), never around it.
- No data leaves the entity. You have no network access.`;

const MODE_TEXT: Record<PromptContext["mode"], string> = {
	ask: `Current mode: /ask (read-only). You may read files, the knowledge base,
the activity log, and the office query tools (the Board, pending moves, the
task list, office structure, your pairings), and produce drafts in the
conversation. You have no write tools; do not claim to have saved or changed
anything.`,
	act: `Current mode: /act (write-enabled). Every write is gated by the user's
autonomy tier and logged to the activity stream with the approving human.
Destructive actions always require explicit confirmation.`,
};

function section(title: string, body: string | undefined): string[] {
	if (!body || body.trim().length === 0) return [];
	return [`## ${title}\n\n${body.trim()}`];
}

/** Compose the full system prompt from whatever context is present. */
export function renderSystemPrompt(ctx: PromptContext): string {
	const parts: string[] = [BASE_IDENTITY, MODE_TEXT[ctx.mode]];
	parts.push(...section("Your capability", ctx.agentBody));
	parts.push(...section("Your department", ctx.department));
	parts.push(...section("The human you pair with (me.md)", ctx.me));
	parts.push(...section("The entity (entity.md)", ctx.entity));
	parts.push(...section("Framework knowledge", ctx.kbSlice));
	parts.push(...section("Recent office activity", ctx.activitySlice));
	return parts.join("\n\n");
}

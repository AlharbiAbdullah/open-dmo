/**
 * THE single wire contract between the Electron main process and the
 * renderer. Descended from the hub web GUI's web-types.ts (archived on
 * `webui-v2-archive`), minus everything the local form factor makes
 * impossible: auth (the OS user IS the employee), attach/lastSeq replay and
 * seq numbering (same-process IPC cannot drop frames).
 *
 * DELIBERATELY DEPENDENCY-FREE: the renderer imports this file type-only,
 * so nothing here may import engine or kernel modules. Where a shape
 * overlaps the internal RPC protocol (rpc-types.ts), the MAIN process
 * converts at its boundary (session-manager.ts), where both types are
 * visible and the compiler checks the correspondence.
 */

// ---------------------------------------------------------------------------
// Read-model DTOs (invoke verbs)
// ---------------------------------------------------------------------------

export interface AgentRowDto {
	id: string;
	employeeId: string;
	departmentId: string;
	departmentName: string;
	capabilityId: string;
	/** Human display name from the capability blueprint, when resolvable. */
	capabilityName?: string;
	status: string;
}

export interface MeDto {
	employeeId: string;
	name: string;
	title?: string;
	email?: string;
	homeDepartmentId?: string;
	homeDepartmentName?: string;
	authority: string;
	/** manager_default is offered when the employee holds lead+ anywhere. */
	isLeadAnywhere: boolean;
	agents: AgentRowDto[];
}

export interface DepartmentDto {
	id: string;
	name: string;
	purpose: string;
	wipLimit: number;
	managerId?: string;
	managerName?: string;
	memberCount: number;
	assetCount: number;
}

export interface PersonDto {
	id: string;
	name: string;
	title?: string;
	email?: string;
	authority: string;
	homeDepartmentId?: string;
	status: string;
}

export interface AssetDto {
	id: string;
	name: string;
	type: string;
	ownerEmployeeId: string;
	departmentId: string;
}

export interface OfficeDto {
	departments: DepartmentDto[];
	people: PersonDto[];
	agents: AgentRowDto[];
	assets: AssetDto[];
}

/** One move the CALLER may make from the task's current state. */
export interface AllowedTransitionDto {
	action: string;
	to: string;
	human: boolean;
}

export interface TaskDto {
	id: string;
	title: string;
	workflow: string;
	state: string;
	ownerEmployeeId?: string;
	departmentId: string;
	capabilityId: string;
	priority?: string;
	due?: string;
	refs?: string[];
	createdTs: string;
	createdByEmployeeId: string;
	/** Derived overlay words (overdue, blocked, needs-approval, ...). */
	overlays: string[];
	/** Teaching text when the task cannot participate in board flow. */
	broken?: string;
	/**
	 * The moves THIS employee may make, evaluated with the same predicate the
	 * engine enforces (canTransitionVia) — the GUI never re-implements
	 * authority and never shows a move the engine would refuse.
	 */
	allowedTransitions: AllowedTransitionDto[];
}

export interface UpstreamHeadlineDto {
	departmentId: string;
	counts: Record<string, number>;
}

export interface BoardDto {
	view: { name: string; show: string[]; colors: Record<string, string> };
	/** Bucket key (own, assigned_to_me, handoffs_to_me, backlog, downstream, approvals, blocked) → tasks. */
	buckets: Record<string, TaskDto[]>;
	upstream: UpstreamHeadlineDto[];
	broken: TaskDto[];
	summary: {
		pending: number;
		activeOwn: number;
		capacity: number;
		overdue: number;
		blocked: number;
		backlog: number;
		backlogUrgent: number;
	};
}

/** An activity entry as data (main validates the schema; extra keys ride). */
export interface ActivityEntryData {
	ts: string;
	actor: string;
	action: string;
	subject?: string | string[];
	tags?: string[];
	tier?: string;
	human_approver?: string;
	destructive?: boolean;
	task?: string;
	workflow?: string;
	from?: string;
	to?: string;
	employee?: string;
	department?: string;
	version?: number;
	agent?: string;
	[key: string]: unknown;
}

export interface ActivityEntryDto {
	entry: ActivityEntryData;
	ref: string;
}

export interface DeliverableSummaryDto {
	id: string;
	/** Capability that drafts this type (template `owner`/`agent`), when known. */
	ownerCapabilityId?: string;
	/** Capabilities allowed to sign; empty = anyone may sign. */
	approvers: string[];
	currentVersion?: number;
	status?: string;
	signedBy?: string;
	signedAt?: string;
	/** True when the CALLER holds a capability in `approvers` (or it is open). */
	canSign: boolean;
	/** Formal review-request files awaiting the agent (revision path 3). */
	openReviewFiles: number;
}

export interface DeliverableVersionDto {
	version: number;
	status: string;
	authoredBy: string;
	signedBy?: string;
	signedAt?: string;
}

export interface DeliverableDetailDto {
	summary: DeliverableSummaryDto;
	versions: DeliverableVersionDto[];
	/** The requested (or current) version's rendered source. */
	version: number;
	body: string;
	citations?: unknown;
}

// ---------------------------------------------------------------------------
// Chat channel — the commands the renderer may issue (a compile-checked
// subset of the internal RpcCommand; session-manager.ts is the assignment
// point)
// ---------------------------------------------------------------------------

export type RpcCommand =
	| { id?: string; type: "prompt"; message: string; streamingBehavior?: "steer" | "followUp" }
	| { id?: string; type: "steer"; message: string }
	| { id?: string; type: "follow_up"; message: string }
	| { id?: string; type: "abort" }
	| { id?: string; type: "get_state" }
	| { id?: string; type: "get_messages" };

/** Response envelope for RpcCommands (internal RpcResponse, widened). */
export interface RpcResponse {
	id?: string;
	type: "response";
	command: string;
	success: boolean;
	data?: unknown;
	error?: string;
}

/** A blocking or informational UI request from the agent side. */
export type DialogRequest =
	| { id: string; method: "confirm"; title: string; message: string; timeout?: number }
	| { id: string; method: "select"; title: string; options: string[]; timeout?: number }
	| { id: string; method: "input"; title: string; placeholder?: string; timeout?: number }
	| { id: string; method: "editor"; title: string; prefill?: string }
	| { id: string; method: "notify"; message: string; notifyType?: "info" | "warning" | "error" }
	| { id: string; method: "setStatus"; statusKey: string; statusText?: string }
	| { id: string; method: "setWidget"; widgetKey: string; widgetLines?: string[] }
	| { id: string; method: "setTitle"; title: string };

/** The renderer's answer to a blocking dialog. */
export type DialogAnswer =
	| { id: string; value: string }
	| { id: string; confirmed: boolean }
	| { id: string; cancelled: true };

export interface DialogMeta {
	/** Parsed from the fork's structured confirm envelope, when present. */
	destructive?: boolean;
	reasonCode?: string;
	params?: Record<string, string>;
	prose?: string;
	/** The gated call's arguments — approval evidence (path, content, task fields). */
	payload?: Record<string, unknown>;
	/** Payload fields whose text was cut at the evidence cap. */
	payloadTruncated?: string[];
	/** filesystem.write only: current file content, for a real before/after diff. */
	before?: string;
	/** True when `before` was cut at the cap — the card must say so. */
	beforeTruncated?: boolean;
	/** The target exists but could not be read — an overwrite of unseen content. */
	beforeUnavailable?: boolean;
}

/** One row of the `sessions` invoke — the rail's raw material. */
export interface SessionSummaryDto {
	sessionId: string;
	live: boolean;
	/** From the extension's setTitle stream, when the agent named the session. */
	title?: string;
	lastActiveTs?: number;
	pendingDialogCount: number;
}

// ---------------------------------------------------------------------------
// Frames over the IPC bridge
// ---------------------------------------------------------------------------

export type ClientFrame =
	| { type: "rpc"; sessionId: string; payload: RpcCommand }
	| { type: "dialog_response"; sessionId: string; payload: DialogAnswer };

export type ServerFrame =
	| { type: "event"; sessionId: string; payload: unknown }
	| { type: "rpc_response"; sessionId: string; payload: RpcResponse }
	| {
			type: "dialog";
			sessionId: string;
			payload: DialogRequest;
			meta?: DialogMeta;
			/** Absolute deadline for blocking dialogs — denied at this time. */
			expiresAt?: number;
	  }
	| { type: "dialog_resolved"; sessionId: string; id: string; outcome: "answered" | "expired"; allowed?: boolean }
	| { type: "session_status"; sessionId: string; state: "starting" | "ready" | "exited"; code?: number }
	| { type: "resync"; sessionId: string }
	| { type: "office_changed" };

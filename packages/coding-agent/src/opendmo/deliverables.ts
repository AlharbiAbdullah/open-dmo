/**
 * Deliverable workflow (SPEC §5): templates → versioned drafts in
 * output/<id>/vN.md with sign-off frontmatter → human /sign. Signed
 * deliverables stay in place; the status field is the only marker. Every
 * version write and status change flows through appendActivity().
 */

import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { appendActivity } from "./activity.ts";
import { pointAtSibling } from "./platform.ts";
import type { WorkflowDef } from "./workflows.ts";

/**
 * A template's frontmatter IS its deliverable-type manifest: one file per
 * type, no cross-file sync (same pattern as agents/*.md). `owner` names the
 * role that drafts; `agent` is the legacy alias. `approvers` gates /sign.
 */
export const TemplateFrontmatterSchema = Type.Object({
	id: Type.String({ minLength: 1 }),
	owner: Type.Optional(Type.String()),
	/** Legacy alias of `owner`; `owner` wins when both are set. */
	agent: Type.Optional(Type.String()),
	/** Roles that may sign this deliverable type; absent = anyone signs. */
	approvers: Type.Optional(Type.Array(Type.String({ minLength: 1 }))),
	/** Workflow this deliverable rides (validated when workflows are passed in). */
	workflow: Type.Optional(Type.String()),
	/** Output path pattern; default stays output/<id>/. */
	output_path: Type.Optional(Type.String()),
	required_sections: Type.Optional(Type.Array(Type.String())),
	cites: Type.Optional(Type.Unknown()),
	/** Open block: office-specific structure, preserved untouched. */
	meta: Type.Optional(Type.Unknown()),
});
export type TemplateFrontmatter = Static<typeof TemplateFrontmatterSchema>;

export interface Template extends TemplateFrontmatter {
	body: string;
}

/** The role that owns this deliverable type (`owner`, or the legacy `agent`). */
export function templateOwner(template: Template): string | undefined {
	return template.owner ?? template.agent;
}

function splitFrontmatter(content: string): { frontmatter: string; body: string } | undefined {
	const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(content);
	if (!match) return undefined;
	return { frontmatter: match[1], body: match[2] ?? "" };
}

/**
 * Load templates/*.md. A broken template is a provisioning error and throws
 * with the file path (schema at the boundary); only raw agent drafts in
 * output/ get the lenient treatment. Pass `workflows` to also validate
 * workflow references.
 */
export function loadTemplates(
	layerDir: string,
	options?: { workflows?: Map<string, WorkflowDef> },
): Map<string, Template> {
	const dir = join(layerDir, "system", "templates");
	const templates = new Map<string, Template>();
	if (!existsSync(dir)) return templates;
	for (const file of readdirSync(dir).filter((f) => f.endsWith(".md"))) {
		const path = join(dir, file);
		const parts = splitFrontmatter(readFileSync(path, "utf8"));
		if (!parts) {
			throw new Error(`${path}: missing frontmatter block (--- ... ---).`);
		}
		const raw = parseYaml(parts.frontmatter);
		if (!Value.Check(TemplateFrontmatterSchema, raw)) {
			const first = [...Value.Errors(TemplateFrontmatterSchema, raw)][0];
			throw new Error(
				`${path}: invalid template frontmatter: ${first ? `${first.instancePath || "(root)"} ${first.message}` : "schema mismatch"}`,
			);
		}
		if (templates.has(raw.id)) {
			throw new Error(`${path}: duplicate template id "${raw.id}".`);
		}
		if (options?.workflows && raw.workflow !== undefined && !options.workflows.has(raw.workflow)) {
			throw new Error(`${path}: references unknown workflow "${raw.workflow}".`);
		}
		templates.set(raw.id, { ...raw, body: parts.body });
	}
	return templates;
}

export type DeliverableStatus = "draft" | "reviewed" | "signed" | "rejected";

export interface DeliverableMeta {
	deliverable: string;
	version: number;
	status: DeliverableStatus;
	authored_by: string;
	signed_by: string | null;
	signed_at: string | null;
	content_sha: string;
	framework_citations?: unknown;
}

function contentSha(body: string): string {
	return createHash("sha256").update(body).digest("hex").slice(0, 16);
}

function deliverableDir(layerDir: string, id: string): string {
	return join(layerDir, "system", "output", id);
}

function versionsIn(dir: string): number[] {
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.map((f) => /^v(\d+)\.md$/.exec(f)?.[1])
		.filter((v): v is string => v !== undefined)
		.map(Number)
		.sort((a, b) => a - b);
}

export function currentVersion(layerDir: string, id: string): number | undefined {
	const versions = versionsIn(deliverableDir(layerDir, id));
	return versions.length > 0 ? versions[versions.length - 1] : undefined;
}

function pointCurrentAt(dir: string, version: number): void {
	const link = join(dir, "current");
	try {
		if (lstatSync(link, { throwIfNoEntry: false } as never)) unlinkSync(link);
	} catch {
		// no existing link
	}
	// `current` is a reading convenience — version truth is the v<N>.md scan —
	// so platform.ts may substitute a copy where symlinks are unavailable.
	pointAtSibling(link, `v${version}.md`);
}

/** Write the next version of a deliverable (draft) and move `current`. */
export function writeDeliverable(
	layerDir: string,
	options: { deliverable: string; body: string; authoredBy: string; citations?: unknown },
): { path: string; version: number } {
	const dir = deliverableDir(layerDir, options.deliverable);
	mkdirSync(dir, { recursive: true });
	const version = (currentVersion(layerDir, options.deliverable) ?? 0) + 1;
	const meta: DeliverableMeta = {
		deliverable: options.deliverable,
		version,
		status: "draft",
		authored_by: options.authoredBy,
		signed_by: null,
		signed_at: null,
		content_sha: contentSha(options.body),
		...(options.citations !== undefined ? { framework_citations: options.citations } : {}),
	};
	const path = join(dir, `v${version}.md`);
	writeFileSync(path, `---\n${stringifyYaml(meta).trimEnd()}\n---\n\n${options.body.trim()}\n`);
	pointCurrentAt(dir, version);
	appendActivity(layerDir, {
		ts: new Date().toISOString(),
		actor: options.authoredBy,
		action: "draft_written",
		subject: options.deliverable,
		version,
		tags: ["deliverable"],
	});
	return { path, version };
}

export function loadDeliverable(
	layerDir: string,
	id: string,
	version?: number,
): { meta: DeliverableMeta; body: string; path: string } | undefined {
	const v = version ?? currentVersion(layerDir, id);
	if (v === undefined) return undefined;
	const path = join(deliverableDir(layerDir, id), `v${v}.md`);
	if (!existsSync(path)) return undefined;
	const raw = readFileSync(path, "utf8");
	const parts = splitFrontmatter(raw);
	if (!parts) {
		// An agent may write a raw draft via filesystem.write — treat it as a
		// first-class draft (synthesized meta) so /sign and versioning just work.
		return {
			meta: {
				deliverable: id,
				version: v,
				status: "draft",
				authored_by: "unattributed-draft",
				signed_by: null,
				signed_at: null,
				content_sha: contentSha(raw.trim()),
			},
			body: raw.trim(),
			path,
		};
	}
	return { meta: parseYaml(parts.frontmatter) as DeliverableMeta, body: parts.body.trim(), path };
}

/** Revision path 1: has the human directly edited the current version on disk? */
export function detectDirectEdit(layerDir: string, id: string): boolean {
	const current = loadDeliverable(layerDir, id);
	if (!current) return false;
	return contentSha(current.body) !== current.meta.content_sha;
}

/**
 * Human sign-off: status → signed in place (no folder moves). If the human
 * directly edited the file, their edit is first preserved as a new version
 * authored by them — you sign what you actually read. When the deliverable's
 * template declares `approvers`, the signer must hold one of those roles.
 */
export function signDeliverable(
	layerDir: string,
	options: { deliverable: string; signedBy: string; signerRoles?: string[]; expectedVersion?: number },
): { version: number; preservedEdit: boolean } {
	// You sign what you REVIEWED: callers that carry the on-screen version pin
	// it here, INSIDE the signing seam, so a draft published between their
	// read and this call is refused instead of silently signed.
	if (options.expectedVersion !== undefined) {
		const current = currentVersion(layerDir, options.deliverable);
		if (current !== options.expectedVersion) {
			throw new Error(
				`a newer version of "${options.deliverable}" exists (v${current ?? "?"}) — review it before signing.`,
			);
		}
	}
	const template = loadTemplates(layerDir).get(options.deliverable);
	if (template?.approvers && template.approvers.length > 0) {
		const roles = options.signerRoles ?? [];
		if (!template.approvers.some((approver) => roles.includes(approver))) {
			throw new Error(
				`Signing "${options.deliverable}" requires one of: ${template.approvers.join(", ")}. Your roles: ${roles.join(", ") || "none"}.`,
			);
		}
	}
	let preservedEdit = false;
	if (detectDirectEdit(layerDir, options.deliverable)) {
		const edited = loadDeliverable(layerDir, options.deliverable);
		if (edited) {
			writeDeliverable(layerDir, {
				deliverable: options.deliverable,
				body: edited.body,
				authoredBy: options.signedBy,
			});
			preservedEdit = true;
		}
	}
	const current = loadDeliverable(layerDir, options.deliverable);
	if (!current) {
		throw new Error(
			`No deliverable "${options.deliverable}" to sign — nothing under output/${options.deliverable}/.`,
		);
	}
	const meta: DeliverableMeta = {
		...current.meta,
		status: "signed",
		signed_by: options.signedBy,
		signed_at: new Date().toISOString(),
	};
	writeFileSync(current.path, `---\n${stringifyYaml(meta).trimEnd()}\n---\n\n${current.body}\n`);
	appendActivity(layerDir, {
		ts: new Date().toISOString(),
		actor: options.signedBy,
		action: "deliverable_signed",
		subject: options.deliverable,
		version: meta.version,
		human_approver: options.signedBy,
		tags: ["deliverable", "sign-off"],
	});
	return { version: meta.version, preservedEdit };
}

/** Revision path 3: formal review files (review-vN.md) awaiting the agent. */
export function reviewFilesFor(layerDir: string, id: string): string[] {
	const dir = deliverableDir(layerDir, id);
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.filter((f) => /^review-v\d+\.md$/.test(f))
		.map((f) => join(dir, f));
}

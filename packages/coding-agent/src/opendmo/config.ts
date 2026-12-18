/**
 * open-dmo personal + shared layer config: me.md, entity.md, config.yaml.
 * Loaders validate with typebox; writers produce the files `opendmo employee create`
 * scaffolds. All functions take an explicit dir so tests never touch $HOME.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { CONFIG_DIR_NAME, getPackageDir } from "../config.ts";

/** ~/.open-dmo — the whole personal+synced layer lives here. */
export function getOpendmoDir(): string {
	return join(homedir(), CONFIG_DIR_NAME);
}

/** Locate the bundled packs/ (monorepo layout and next-to-binary layout). */
export function resolvePacksDir(): string {
	const candidates = [join(getPackageDir(), "..", "..", "packs"), join(getPackageDir(), "packs")];
	for (const candidate of candidates) {
		if (existsSync(join(candidate, "base", "pack.yaml"))) {
			return resolve(candidate);
		}
	}
	throw new Error(`Cannot locate the bundled packs directory. Tried: ${candidates.join(", ")}`);
}

// ---------------------------------------------------------------------------
// me.md (personal, never synced)
// ---------------------------------------------------------------------------

export const MeSchema = Type.Object(
	{
		/** This machine's user as an office employee (employees.yaml id). */
		employee_id: Type.String({ minLength: 1 }),
		/** Current paired agent — must be one of the employee's COMPUTED agents (validated in buildContext). */
		active_agent_id: Type.Optional(Type.String({ minLength: 1 })),
		name: Type.String({ minLength: 1 }),
		email: Type.Optional(Type.String()),
		focus: Type.Optional(Type.String()),
		language: Type.Optional(Type.Union([Type.Literal("English"), Type.Literal("Arabic"), Type.Literal("Both")])),
		meta: Type.Optional(Type.Unknown()),
	},
	// v1 keys (roles, manager) are invalid v2 me.md — clean break, loud failure.
	{ additionalProperties: false },
);
export type Me = Static<typeof MeSchema>;

export interface LoadedMe {
	me: Me;
	/** Free-text body below the frontmatter (rendered into the prompt). */
	body: string;
}

function splitFrontmatter(content: string): { frontmatter: string; body: string } | undefined {
	const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(content);
	if (!match) return undefined;
	return { frontmatter: match[1], body: match[2] ?? "" };
}

export function loadMe(dir: string): LoadedMe {
	const path = join(dir, "me.md");
	if (!existsSync(path)) {
		throw new Error(`me.md not found at ${path} — run \`opendmo employee create\` first.`);
	}
	const parts = splitFrontmatter(readFileSync(path, "utf8"));
	if (!parts) {
		throw new Error(`me.md at ${path} has no frontmatter block (--- ... ---).`);
	}
	const raw = parseYaml(parts.frontmatter);
	if (!Value.Check(MeSchema, raw)) {
		const first = [...Value.Errors(MeSchema, raw)][0];
		throw new Error(`me.md is invalid: ${first ? first.message : "schema mismatch"}`);
	}
	return { me: raw, body: parts.body.trim() };
}

const DEFAULT_ME_BODY = `# About me

Personal identity for open-dmo. This file never leaves this laptop.
Your employee_id maps you to employees.yaml; the agents you can pair
with are computed from the office department files. Edit with \`opendmo edit me\`.`;

/** Write me.md. `body` (even "") is used as-is; omitted → the default scaffold. */
export function writeMe(dir: string, me: Me, body?: string): void {
	mkdirSync(dir, { recursive: true });
	const frontmatter = stringifyYaml(me).trimEnd();
	const meBody = body === undefined ? DEFAULT_ME_BODY : body;
	writeFileSync(join(dir, "me.md"), `---\n${frontmatter}\n---\n\n${meBody}\n`);
}

/**
 * Persist the paired agent (`/switch`): rewrite ONLY the active_agent_id
 * frontmatter field and keep the body region BYTE-FOR-BYTE (operate on the
 * raw split, not loadMe's trimmed body, so leading/trailing whitespace and an
 * intentionally empty body survive). Caller validates the id against the
 * employee's computed agents (with the office in hand); this is the write.
 */
export function setActiveAgentId(dir: string, agentId: string): void {
	const path = join(dir, "me.md");
	if (!existsSync(path)) {
		throw new Error(`me.md not found at ${path} — run \`opendmo employee create\` first.`);
	}
	const parts = splitFrontmatter(readFileSync(path, "utf8"));
	if (!parts) {
		throw new Error(`me.md at ${path} has no frontmatter block (--- ... ---).`);
	}
	const raw = parseYaml(parts.frontmatter);
	if (!Value.Check(MeSchema, raw)) {
		const first = [...Value.Errors(MeSchema, raw)][0];
		throw new Error(`me.md is invalid: ${first ? first.message : "schema mismatch"}`);
	}
	const frontmatter = stringifyYaml({ ...raw, active_agent_id: agentId }).trimEnd();
	// parts.body is exactly the bytes after the closing `---\n`; re-emit them unchanged.
	writeFileSync(path, `---\n${frontmatter}\n---\n${parts.body}`);
}

// ---------------------------------------------------------------------------
// entity.md (synced from hub, CDO/DMO-Manager authored)
// ---------------------------------------------------------------------------

export interface LoadedEntity {
	/** Raw markdown — rendered into the prompt as-is. */
	content: string;
}

export function loadEntity(dir: string): LoadedEntity | undefined {
	const path = join(dir, "system", "entity.md");
	if (!existsSync(path)) return undefined;
	return { content: readFileSync(path, "utf8").trim() };
}

// ---------------------------------------------------------------------------
// system/llm.yaml (office-wide LLM config — synced, versioned, admin-edited)
// ---------------------------------------------------------------------------

export const OfficeLlmSchema = Type.Object(
	{
		llm: Type.Object(
			{
				endpoint: Type.String({ minLength: 1 }),
				model: Type.String({ minLength: 1 }),
				// minLength: an empty-string key would bypass the keyless
				// placeholder and hide every model at the engine layer.
				api_key: Type.Optional(Type.String({ minLength: 1 })),
			},
			{ additionalProperties: false },
		),
	},
	{ additionalProperties: false },
);
export type OfficeLlm = Static<typeof OfficeLlmSchema>;

/**
 * The office's ONE LLM config surface: `system/llm.yaml` in the office tree.
 * Edit on the hub, commit; every employee picks it up on sync. Returns
 * undefined when the file is absent or a comment-only skeleton (a pre-0.9
 * office, or a first-join-seeded hub before the admin fills it) — callers
 * fall back to the personal config.
 */
export function loadOfficeLlm(dir: string): OfficeLlm | undefined {
	const path = join(dir, "system", "llm.yaml");
	if (!existsSync(path)) return undefined;
	const raw = parseYaml(readFileSync(path, "utf8"));
	if (raw === null || raw === undefined) return undefined;
	if (!Value.Check(OfficeLlmSchema, raw)) {
		const first = [...Value.Errors(OfficeLlmSchema, raw)][0];
		throw new Error(
			`system/llm.yaml is invalid: ${first ? `${first.instancePath || "(root)"} ${first.message}` : "schema mismatch"}`,
		);
	}
	return raw;
}

// ---------------------------------------------------------------------------
// config.yaml (personal, never synced)
// ---------------------------------------------------------------------------

export const OpendmoConfigSchema = Type.Object({
	version: Type.Optional(Type.Number()),
	/**
	 * The office name from the join file, kept for display (the welcome
	 * banner) until the admin fills entity.md — the synced entity.md name
	 * wins once it stops being a FILL-ME skeleton.
	 */
	entity: Type.Optional(Type.String()),
	llm: Type.Optional(
		Type.Object({
			provider: Type.Optional(Type.String()),
			endpoint: Type.Optional(Type.String()),
			model: Type.Optional(Type.String()),
			api_key: Type.Optional(Type.String()),
		}),
	),
	/**
	 * The join file's llm block, kept as the LOWEST-priority fallback (above
	 * kernel defaults): used only while the office has no filled
	 * system/llm.yaml. Never a personal override — filling the office file
	 * later WINS over this block, unlike `llm:` above.
	 */
	bootstrap_llm: Type.Optional(
		Type.Object({
			endpoint: Type.String({ minLength: 1 }),
			model: Type.String({ minLength: 1 }),
			api_key: Type.Optional(Type.String()),
		}),
	),
	sync: Type.Optional(
		Type.Object({
			remote: Type.String({ minLength: 1 }),
			branch: Type.Optional(Type.String()),
		}),
	),
	ui: Type.Optional(
		Type.Object({
			default_tier: Type.Optional(
				Type.Union([Type.Literal("guarded"), Type.Literal("balanced"), Type.Literal("autonomous")]),
			),
			auto_resume: Type.Optional(Type.Boolean()),
		}),
	),
});
export type OpendmoConfig = Static<typeof OpendmoConfigSchema>;

/**
 * Strict env-reference grammar: `env://VAR` where VAR is a valid environment
 * variable name — the ONE grammar shared by resolution, provider-config
 * rendering, and join-file display (the engine's `${VAR}` template accepts
 * exactly these names; anything looser writes an unresolvable template).
 */
export const ENV_REF_RE = /^env:\/\/([A-Za-z_][A-Za-z0-9_]*)$/;

/** Resolve `env://VAR` references; returns undefined when the var is unset. */
export function resolveEnvRef(value: string | undefined): string | undefined {
	if (!value) return value;
	const match = ENV_REF_RE.exec(value);
	if (!match) return value;
	return process.env[match[1]];
}

/**
 * The engine template-parses every models.json apiKey (`$VAR`, `${VAR}`,
 * leading-`!` command execution) — a literal key must STAY literal: `$`
 * becomes the engine escape `$$`, and a leading `!` is neutralized as `$!`.
 * Without this, a key containing `$` silently mutates at call time, and a
 * crafted join file could execute a command on the employee machine.
 */
function escapeEngineTemplate(value: string): string {
	const escaped = value.split("$").join("$$");
	return escaped.startsWith("!") ? `$${escaped}` : escaped;
}

export function loadConfig(dir: string): OpendmoConfig {
	const path = join(dir, "config.yaml");
	if (!existsSync(path)) {
		throw new Error(`config.yaml not found at ${path} — run \`opendmo employee create\` first.`);
	}
	const raw = parseYaml(readFileSync(path, "utf8"));
	if (!Value.Check(OpendmoConfigSchema, raw)) {
		const first = [...Value.Errors(OpendmoConfigSchema, raw)][0];
		throw new Error(`config.yaml is invalid: ${first ? first.message : "schema mismatch"}`);
	}
	return raw;
}

export function writeConfig(dir: string, config: OpendmoConfig): void {
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, "config.yaml"), stringifyYaml(config));
}

/**
 * Default personal config written by `opendmo employee create`. NO llm block:
 * the office speaks through system/llm.yaml; a personal llm block exists only
 * when the user deliberately overrides (BYOK) — see resolveLlm.
 */
export function defaultConfig(remote: string): OpendmoConfig {
	return {
		version: 1,
		sync: { remote, branch: "main" },
		ui: { default_tier: "guarded", auto_resume: false },
	};
}

export interface ResolvedLlm {
	endpoint: string;
	model: string;
	api_key?: string;
	/** Where the endpoint+key pair came from (shown by the doctor). */
	source: "personal" | "office" | "bootstrap" | "defaults";
}

/**
 * ONE resolution order, applied at every session start:
 *
 *   personal config.yaml llm  >  system/llm.yaml (office, synced)
 *     >  bootstrap_llm (the join file's block, kept in config.yaml)  >  defaults
 *
 * The endpoint and key move as a PAIR: a personal endpoint override must
 * bring its own key — the office credential is never sent to a personally
 * chosen origin. A model-only or key-only personal override rides the office
 * endpoint (same origin, safe). A COMPLETE personal block (endpoint+model)
 * never touches the office file at all, so a broken office cannot block a
 * fully self-configured employee.
 */
export function resolveLlm(dir: string): ResolvedLlm {
	const config = existsSync(join(dir, "config.yaml")) ? loadConfig(dir) : undefined;
	const personal = config?.llm;
	// Empty strings are "unset", never credentials or endpoints.
	const personalKey = personal?.api_key || undefined;
	if (personal?.endpoint && personal.model) {
		return { endpoint: personal.endpoint, model: personal.model, api_key: personalKey, source: "personal" };
	}
	const office = loadOfficeLlm(dir)?.llm;
	const bootstrap = config?.bootstrap_llm;
	const baseRaw = office ?? bootstrap;
	const base: ResolvedLlm = baseRaw
		? {
				endpoint: baseRaw.endpoint,
				model: baseRaw.model,
				api_key: baseRaw.api_key || undefined,
				source: office ? "office" : "bootstrap",
			}
		: { endpoint: "http://localhost:11434/v1", model: "deepseek-v4-pro:cloud", source: "defaults" };
	if (!personal) return base;
	if (personal.endpoint) {
		// Endpoint override without a model: office model, PERSONAL key only.
		return {
			endpoint: personal.endpoint,
			model: personal.model ?? base.model,
			api_key: personalKey,
			source: "personal",
		};
	}
	// Same origin: a personal model and/or key rides the office endpoint.
	return {
		...base,
		model: personal.model ?? base.model,
		api_key: personalKey ?? base.api_key,
		source: personal.model || personalKey ? "personal" : base.source,
	};
}

/**
 * Render the engine's provider registry (agent/models.json) from the RESOLVED
 * LLM config — regenerated at every session start and after office sync, so
 * an office edit to system/llm.yaml propagates without a rejoin. Written only
 * when the content changed.
 *
 * An `env://VAR` api_key is translated to the engine's `${VAR}` template so
 * the key resolves from the environment AT CALL TIME — in that mode the
 * secret itself never lands in models.json (or any other file this side of
 * the provider). Literal keys are escaped so the engine's template parser
 * can never reinterpret them.
 */
export function renderProviderConfig(dir: string): ResolvedLlm {
	const resolved = resolveLlm(dir);
	const rawKey = resolved.api_key || undefined;
	const envRef = rawKey === undefined ? null : ENV_REF_RE.exec(rawKey);
	if (rawKey?.startsWith("env://") && !envRef) {
		// A near-miss reference must not silently become a literal bearer token.
		throw new Error(
			`llm api_key "${rawKey}" looks like an env reference, but the variable name is invalid — use env://VAR (letters, digits, underscores; not starting with a digit).`,
		);
	}
	const agentDir = join(dir, "agent");
	mkdirSync(agentDir, { recursive: true });
	const providers = {
		providers: {
			ollama: {
				baseUrl: resolved.endpoint,
				api: "openai-completions",
				// "ollama" placeholder: keyless LOCAL offices need a non-empty
				// key or hasConfiguredAuth hides every model.
				apiKey: envRef ? `\${${envRef[1]}}` : escapeEngineTemplate(rawKey ?? "ollama"),
				compat: { supportsDeveloperRole: false, supportsReasoningEffort: false },
				models: [{ id: resolved.model, reasoning: true }],
			},
		},
	};
	const path = join(agentDir, "models.json");
	const next = `${JSON.stringify(providers, null, 2)}\n`;
	if (!existsSync(path) || readFileSync(path, "utf8") !== next) {
		// Atomic same-dir temp + rename: a crash or concurrent render must
		// never leave the live registry truncated.
		const tmp = `${path}.opendmo-tmp`;
		writeFileSync(tmp, next);
		renameSync(tmp, path);
	}
	return resolved;
}

export function ensurePersonalLayer(dir: string): void {
	mkdirSync(join(dir, "scratch"), { recursive: true });
}

// ---------------------------------------------------------------------------
// office-join.yaml (written by `opendmo hub create`, consumed by `opendmo employee create`)
//
// ssh_key is OPTIONAL: absent means the machine's own git access reaches the
// hub (ambient auth — an account or key IT provisioned); present means the
// shared office key rides the join file (setup-hub.sh --shared-key).
// ---------------------------------------------------------------------------

export const JoinFileSchema = Type.Object({
	hub_url: Type.String({ minLength: 1 }),
	entity: Type.Optional(Type.String()),
	/**
	 * BOOTSTRAP fallback only, since 0.9: the office's LLM lives in
	 * system/llm.yaml (synced). The join-file block is consulted when the
	 * synced tree has no filled llm.yaml (first-join-seeded or pre-0.9 hubs).
	 */
	llm: Type.Optional(
		Type.Object({
			endpoint: Type.String({ minLength: 1 }),
			model: Type.String({ minLength: 1 }),
			api_key: Type.Optional(Type.String()),
		}),
	),
	ssh_key: Type.Optional(Type.String({ minLength: 1 })),
});
export type JoinFile = Static<typeof JoinFileSchema>;

export function loadJoinFile(path: string): JoinFile {
	if (!existsSync(path)) {
		throw new Error(`join file not found at ${path}`);
	}
	const raw = parseYaml(readFileSync(path, "utf8"));
	if (!Value.Check(JoinFileSchema, raw)) {
		const first = [...Value.Errors(JoinFileSchema, raw)][0];
		throw new Error(
			`join file is invalid: ${first ? `${first.instancePath || "(root)"} ${first.message}` : "schema mismatch"}`,
		);
	}
	return raw;
}

/** Whether this machine has joined an office (personal layer exists). */
export function officeJoined(dir: string = getOpendmoDir()): boolean {
	return existsSync(join(dir, "me.md"));
}

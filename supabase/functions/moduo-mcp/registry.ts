/**
 * The Moduo MCP connector's module registry (docs/moduo-mcp-connector.md).
 *
 * Connector-side mirror of the app's module registry
 * (src/lib/module-registry.ts — Deno can't import the app's extensionless
 * modules, so each module contributes a ConnectorModule here; tool
 * descriptions reuse the manifest summaries verbatim). Onboarding module N+1
 * = one entry in `connectorModules` + a modules/<name>.ts file.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  keyScopeAllows,
  MCP_KEY_MODULE_LABELS,
  mcpKeyScopeRank,
  type McpToolAccess,
  mcpToolNeeds,
} from "../_shared/contracts/mcp-key-scopes.ts";
import {
  type AgentPolicy,
  DI_MANDATE_LEVELS,
  type DiMandateLevel,
  type DiState,
  isDiMandateLevel,
  isMcpKeyModule,
  type McpKeyModule,
  normalizeMcpKeyScope,
} from "../_shared/contracts/vocabularies.ts";
import { tasksConnectorModule } from "./modules/tasks.ts";
import { linksConnectorModule } from "./modules/links.ts";
import { contactsConnectorModule } from "./modules/contacts.ts";
import { calendarConnectorModule } from "./modules/calendar.ts";
import { notesConnectorModule } from "./modules/notes.ts";
import { emailConnectorModule } from "./modules/email.ts";
import { chatConnectorModule } from "./modules/chat.ts";
import { searchConnectorModule } from "./modules/search.ts";
import { anwConnectorModule } from "./modules/anw.ts";

/** A verified, live API key — the connector's caller identity. */
export type KeyContext = {
  id: string;
  workspaceId: string;
  name: string;
  /** The user the key acts as (PERM-0) — owner-only data is filtered to them. */
  createdBy: string;
  /** module → 'none' | 'view' | 'edit', already capped by the creator's permission. */
  scopes: Record<string, string>;
  /** The key's workspace's switched-on features (workspace_features, ANW-1); [] when the read fails. */
  features: string[];
  /**
   * The D.I. this key acts as (ANW-4, anw_key_di), loaded only while ANW is on
   * in the workspace; absent for an unbound key. `scopes` are already capped
   * by its mandate.
   */
  di?: KeyDi;
  /**
   * The wake a D.I.'s run is working on (ANW-15): the request's
   * x-moduo-wake-id header, kept only for a key bound to a D.I. (runWakeId).
   * Passed on to Postgres with every key call: anw__run_wake reads it there.
   */
  wakeId?: string;
  /**
   * The workspace's agent policy (AO-S5, workspaces.agent_policy). Off never
   * reaches a KeyContext (the key is refused, paused); View only keeps every
   * write tool off whatever the key's levels. Absent reads as allowed: the
   * database caps every call by the policy either way.
   */
  agentPolicy?: AgentPolicy;
};

/** A bound key's agent (D.I.) as the connector knows it. */
export type KeyDi = {
  id: string;
  /** The agent's stored name ("Kestrel"; CREW-2). */
  name: string;
  /** The first name of the person it acts for ("Mike"). */
  person: string;
  state: DiState;
  /** PERMISSION_MODULES → watch | pencil | act */
  mandate: Record<string, string>;
};

const MANDATE_RANK: Record<string, number> = { watch: 0, pencil: 1, act: 2 };

/**
 * The mandate level that governs a key scope module (mirrors SQL's
 * anw__key_mandate_cap): Email is always Watch, Links the lowest level.
 */
export function diMandateLevel(di: KeyDi, module: string): DiMandateLevel {
  if (module === "email") return "watch";
  if (module === "links") {
    const levels = Object.values(di.mandate).map((l) => MANDATE_RANK[l] ?? 0);
    const lowest = levels.length ? Math.min(...levels) : 0;
    return DI_MANDATE_LEVELS[lowest];
  }
  const level = di.mandate[module];
  return isDiMandateLevel(level) ? level : "watch";
}

/** The most a D.I. may have in a key scope module: Act → edit, else view; none unless active. */
export function diScopeCap(di: KeyDi, module: string): "none" | "view" | "edit" {
  if (di.state !== "active") return "none";
  return diMandateLevel(di, module) === "act" ? "edit" : "view";
}

/** Key scopes capped by a D.I.'s mandate (the connector's mirror of the SQL cap). */
export function capScopesByMandate(scopes: Record<string, string>, di: KeyDi | undefined): Record<string, string> {
  if (!di) return scopes;
  const out: Record<string, string> = {};
  for (const [module, value] of Object.entries(scopes)) {
    const level = normalizeMcpKeyScope(value);
    const cap = diScopeCap(di, module);
    out[module] = mcpKeyScopeRank(cap) < mcpKeyScopeRank(level) ? cap : level;
  }
  return out;
}

export type ToolContext = {
  key: KeyContext;
  /** Service-role client carrying the x-moduo-key-id actor header. */
  db: SupabaseClient;
};

/**
 * What a client running tools from code may assume (MCPO-6, specs/mcp-oauth.md
 * #12): "read" changes nothing, so it is safe to run in parallel and to retry
 * (every View tool, and links_suggest); otherwise whether the call can delete,
 * trash or overwrite (`destructive`) and whether repeating it with the same
 * arguments changes nothing more (`idempotent`).
 */
export type ToolHints = "read" | { destructive: boolean; idempotent: boolean };

/** A tool's hints as MCP tool annotations, every hint always stated. */
export function toolAnnotations(tool: ToolDef): {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: false;
} {
  // Every tool works inside the workspace only: none reaches the outside world.
  const closed = { openWorldHint: false as const };
  if (tool.hints === "read") return { readOnlyHint: true, destructiveHint: false, idempotentHint: true, ...closed };
  return { readOnlyHint: false, destructiveHint: tool.hints.destructive, idempotentHint: tool.hints.idempotent, ...closed };
}

export type ToolDef = {
  /** MCP tool name — [a-zA-Z0-9_-], so `tasks_commit`, not `tasks.commit`. */
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /**
   * Minimum key scope on this tool's module that exposes it. Tools that also
   * need another module are listed in MCP_TOOL_NEEDS (contracts).
   */
  access: "view" | "edit";
  /** How calling it behaves, listed as the tool's annotations (MCPO-6). */
  hints: ToolHints;
  /**
   * Key scopes the tool needs besides its module's rule, for a module with no
   * key scope of its own (keyAccess): anw_threads returns chat text, so it
   * needs Chat: View as well as the ANW switch.
   */
  keyNeeds?: ReadonlyArray<{ module: McpKeyModule; access: McpToolAccess }>;
  /**
   * At least one of these besides keyNeeds (ANW-10): anw_propose changes a
   * task or an event, so it needs Tasks: Edit or Calendar: Edit.
   */
  keyNeedsAny?: ReadonlyArray<{ module: McpKeyModule; access: McpToolAccess }>;
  handler: (args: Record<string, unknown>, ctx: ToolContext) => Promise<unknown>;
};

export type ConnectorModule = {
  /** Module id — matches module_activity.module and the key's scopes key. */
  module: string;
  tools: ToolDef[];
  /**
   * For a module with no key scope of its own (search, across modules): who
   * may list and call its tools, and that rule in words for the refusal.
   */
  keyAccess?: {
    allows: (key: KeyContext) => boolean;
    needs: string;
    /** A switch the key's access can't change (ANW-1): the whole refusal, said instead of the API-keys advice. */
    refusal?: string;
  };
};

export const connectorModules: ConnectorModule[] = [
  tasksConnectorModule,
  linksConnectorModule,
  contactsConnectorModule,
  calendarConnectorModule,
  notesConnectorModule,
  emailConnectorModule,
  chatConnectorModule,
  searchConnectorModule,
  anwConnectorModule,
];

const ownAccess = (module: string) => connectorModules.find((m) => m.module === module)?.keyAccess;

/** Normalize a key's scope for a module (absent/unknown → none). */
export function moduleScope(key: KeyContext, module: string): "none" | "view" | "edit" {
  return normalizeMcpKeyScope(key.scopes?.[module]);
}

/**
 * May this key list and call this tool? It needs the tool's own level on the
 * tool's module, plus Edit on every module the tool's RPCs also guard
 * (MCP_TOOL_NEEDS: e.g. Calendar's task-block tools move the task itself).
 */
/**
 * ANW-7: an active D.I. posts in the D.I. channel whatever its Chat mandate
 * (the CTO's call, 2026-11-30). Its mandate-capped Chat: View still offers the
 * two post tools; the database lets the post through only in the D.I.
 * channel, within the key's scope and its person's Chat access.
 */
const DI_ROOM_POSTS = new Set(["chat_post", "chat_reply"]);
function diRoomPost(key: KeyContext, module: string, tool: ToolDef): boolean {
  return (
    module === "chat" &&
    DI_ROOM_POSTS.has(tool.name) &&
    key.di?.state === "active" &&
    key.features?.includes("anw") === true &&
    keyScopeAllows(key.scopes, "chat", "view")
  );
}

/**
 * ANW-8 (decision 11): a Pencil D.I. is offered the task (ANW-10: and event) writes it may
 * propose; their handlers send the op to anw_op_propose instead
 * (tasks-helpers `proposesInstead`), and the database checks the key's own
 * Tasks scope.
 */
const PENCIL_TOOLS: Record<string, ReadonlySet<string>> = {
  tasks: new Set(["tasks_create", "tasks_update", "tasks_set_status", "tasks_reschedule", "tasks_assign"]),
  // ANW-10: the calendar's event writes (calendar.ts sends them to anw_op_propose).
  calendar: new Set(["calendar_create_event", "calendar_update_event", "calendar_delete_event"]),
};
function diPencilProposes(key: KeyContext, module: string, tool: ToolDef): boolean {
  return (
    PENCIL_TOOLS[module]?.has(tool.name) === true &&
    key.di?.state === "active" &&
    key.di.mandate?.[module] === "pencil" &&
    key.features?.includes("anw") === true &&
    keyScopeAllows(key.scopes, module, "view")
  );
}

/**
 * ANW tools that post in the D.I. channel (anw_op_ask, anw_op_propose): like
 * chat_post there, the D.I.'s Chat mandate doesn't cap them (ANW-7), so their
 * Chat: Edit need is met by the mandate-capped Chat: View; the database still
 * checks the key's own Chat scope.
 */
const DI_ROOM_TOOLS = new Set(["anw_ask", "anw_propose"]);
function diRoomNeed(key: KeyContext, tool: ToolDef, need: { module: McpKeyModule; access: McpToolAccess }): boolean {
  return (
    need.module === "chat" &&
    DI_ROOM_TOOLS.has(tool.name) &&
    key.di?.state === "active" &&
    keyScopeAllows(key.scopes, "chat", "view")
  );
}

/**
 * ANW-10: a D.I. with Pencil (or Act) for Tasks or Calendar may propose there,
 * though the mandate caps the key to View: anw_op_propose checks the key's own
 * scope for the change's module.
 */
const DI_PROPOSE_TOOLS = new Set(["anw_propose"]);
function diProposeNeed(key: KeyContext, tool: ToolDef, need: { module: McpKeyModule; access: McpToolAccess }): boolean {
  const level = key.di?.mandate?.[need.module];
  return (
    DI_PROPOSE_TOOLS.has(tool.name) &&
    (need.module === "tasks" || need.module === "calendar") &&
    key.di?.state === "active" &&
    (level === "pencil" || level === "act") &&
    keyScopeAllows(key.scopes, need.module, "view")
  );
}

/** Does the key hold every scope in the tool's own keyNeeds, and one of its keyNeedsAny? */
function keyNeedsMet(key: KeyContext, tool: ToolDef): boolean {
  const met = (n: { module: McpKeyModule; access: McpToolAccess }) =>
    keyScopeAllows(key.scopes, n.module, n.access) || diRoomNeed(key, tool, n) || diProposeNeed(key, tool, n);
  const any = tool.keyNeedsAny ?? [];
  return (tool.keyNeeds ?? []).every(met) && (any.length === 0 || any.some(met));
}

export function toolAllowed(key: KeyContext, module: string, tool: ToolDef): boolean {
  // AO-S5: View only lets agents read, never change (the D.I. channel's posts
  // and the switch-gated modules' writes included).
  if (key.agentPolicy === "view_only" && tool.access === "edit") return false;
  const own = ownAccess(module);
  if (own) return own.allows(key) && keyNeedsMet(key, tool);
  if (diRoomPost(key, module, tool)) return true;
  if (diPencilProposes(key, module, tool)) return true;
  if (!keyScopeAllows(key.scopes, module, tool.access)) return false;
  return mcpToolNeeds(tool.name).every((needed) => keyScopeAllows(key.scopes, needed, "edit"));
}

/** What a tool needs, in words: "Calendar: Edit and Tasks: Edit". */
export function toolRequirement(module: string, tool: ToolDef): string {
  const own = ownAccess(module);
  const label = (m: string) => (isMcpKeyModule(m) ? MCP_KEY_MODULE_LABELS[m] : m);
  if (own) {
    const word = (n: { module: McpKeyModule; access: McpToolAccess }) =>
      `${label(n.module)}: ${n.access === "edit" ? "Edit" : "View"}`;
    const extra = (tool.keyNeeds ?? []).map(word);
    if (tool.keyNeedsAny?.length) extra.push(tool.keyNeedsAny.map(word).join(" or "));
    return [own.needs, ...extra].join(" and ");
  }
  const parts = [`${label(module)}: ${tool.access === "edit" ? "Edit" : "View"}`];
  for (const needed of mcpToolNeeds(tool.name)) parts.push(`${label(needed)}: Edit`);
  return parts.join(" and ");
}

/** A write tool's refusal while the workspace allows agents View only (AO-S5, K5's line). */
export const AGENTS_VIEW_ONLY =
  "The owner allows View only in this workspace: agents can read here, not change anything.";

/** What a key that may not call this tool is told. */
export function toolRefusal(module: string, tool: ToolDef, key?: KeyContext): string {
  // AO-S5: the owner's setting, not the key's levels, holds a write back.
  if (key?.agentPolicy === "view_only" && tool.access === "edit") return AGENTS_VIEW_ONLY;
  const own = ownAccess(module);
  // The switch's words while it is off (or the key unknown); the API-keys
  // advice when it is on and only the key's own scopes are short.
  if (own?.refusal && !(key && own.allows(key))) return own.refusal;
  // ANW-4: a D.I. held back by its mandate is told so, in its person's terms.
  const di = key?.di;
  if (di?.state === "active") {
    const label = (m: string) => (isMcpKeyModule(m) ? MCP_KEY_MODULE_LABELS[m] : m);
    const held = [
      ...(tool.access === "edit" ? [module] : []),
      ...mcpToolNeeds(tool.name),
    ].find((m) => diScopeCap(di, m) !== "edit");
    // Email and Links have no mandate of their own: say what governs them.
    if (held === "email") return `${di.name} reads Email only: an agent never sends or changes email.`;
    if (held === "links") return `${di.name} can change links and comments only with Act in every module; ask ${di.person}.`;
    if (held) {
      const level = diMandateLevel(di, held);
      const name = level.charAt(0).toUpperCase() + level.slice(1);
      return `${di.name} has ${name} for ${label(held)}; ask ${di.person}.`;
    }
  }
  return `This API key can't use ${tool.name}: it needs ${toolRequirement(module, tool)}. Change the key's access in Moduo → Settings → API keys.`;
}

/** The registered tool with this name, and its module. */
export function findTool(name: string): { module: string; tool: ToolDef } | null {
  for (const mod of connectorModules) {
    const tool = mod.tools.find((t) => t.name === name);
    if (tool) return { module: mod.module, tool };
  }
  return null;
}

/** The tools this key may see/call, across all registered modules. */
export function toolsForKey(key: KeyContext): ToolDef[] {
  const out: ToolDef[] = [];
  for (const mod of connectorModules) {
    for (const tool of mod.tools) {
      if (toolAllowed(key, mod.module, tool)) out.push(tool);
    }
  }
  return out;
}

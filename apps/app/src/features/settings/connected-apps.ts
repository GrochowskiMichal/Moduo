// AO-12 (specs/auth-onboarding.md): the words and the level rules behind
// Settings' Connected apps (a person's own connections, by workspace, AC24)
// and the owner's Agents section (K6, AC21). The consent screen (AO-11) names
// the same levels; these live here so the two blocks build apart, and should
// meet in one helper once both land.

import type { AgentPolicy, WorkspaceRole } from "@contracts/vocabularies";

import {
  clampScopes,
  type KeyActor,
  keyScopeCaps,
  MCP_KEY_MODULES,
  type McpKeyScope,
  type McpKeyScopes,
  toKeyScopes,
} from "./api-keys";
import { canManageKeys } from "./oauth-consent";

/** A workspace's level on a connection, as K1 names it. */
export type AgentLevel = "edit" | "view" | "custom" | "none";

/** The levels a person picks from (No access is Remove's job in Settings). */
export type PickableLevel = "edit" | "view" | "custom";

export const LEVEL_LABELS: Record<AgentLevel, string> = {
  edit: "Can edit",
  view: "Can view",
  custom: "Custom",
  none: "No access",
};

const RANK: Record<McpKeyScope, number> = { none: 0, view: 1, edit: 2 };
const lower = (a: McpKeyScope, b: McpKeyScope): McpKeyScope => (RANK[a] <= RANK[b] ? a : b);

/**
 * The level a stored map reads as. Can edit and Can view are every module at
 * that level, capped by what the person can do, so a module at None doesn't
 * change the reading; a map that mixes Edit and View is Custom.
 */
export function connectionLevel(raw: unknown): AgentLevel {
  const scopes = toKeyScopes(raw);
  const levels = new Set(MCP_KEY_MODULES.map((module) => scopes[module]));
  if (levels.has("edit") && levels.has("view")) return "custom";
  if (levels.has("edit")) return "edit";
  if (levels.has("view")) return "view";
  return "none";
}

/**
 * The level of a workspace I can see my own access in (Connected apps), read
 * as the consent screen reads it (AO-11): Can edit or Can view when the map is
 * exactly that within my access there, else Custom. View only always reads
 * Can view, its only level.
 */
export function levelWithin(
  raw: unknown,
  caps: Readonly<McpKeyScopes>,
  policy: AgentPolicy,
): AgentLevel {
  if (policy === "view_only") return "view";
  const held = clampScopes(toKeyScopes(raw), caps);
  const same = (level: "edit" | "view") => {
    const want = levelScopes(level, caps);
    return MCP_KEY_MODULES.every((m) => held[m] === want[m]);
  };
  if (MCP_KEY_MODULES.every((m) => held[m] === "none")) return "none";
  if (same("edit")) return "edit";
  if (same("view")) return "view";
  return "custom";
}

/** Can edit or Can view as a map: every module at that level, each capped by the person's access. */
export function levelScopes(level: "edit" | "view", caps: Readonly<McpKeyScopes>): McpKeyScopes {
  const all = Object.fromEntries(MCP_KEY_MODULES.map((m) => [m, level])) as McpKeyScopes;
  return clampScopes(all, caps);
}

/** K6's lowering: every module at most `level`, never higher than it holds. */
export function lowerScopes(raw: unknown, level: "edit" | "view"): McpKeyScopes {
  const stored = toKeyScopes(raw);
  return Object.fromEntries(
    MCP_KEY_MODULES.map((module) => [module, lower(stored[module], level)]),
  ) as McpKeyScopes;
}

/** The workspace's agent policy as a cap on levels: Off allows nothing, View only at most View. */
export function policyCaps(policy: AgentPolicy, caps: Readonly<McpKeyScopes>): McpKeyScopes {
  if (policy === "allowed") return { ...caps };
  const cap: McpKeyScope = policy === "off" ? "none" : "view";
  return Object.fromEntries(
    MCP_KEY_MODULES.map((module) => [module, lower(caps[module], cap)]),
  ) as McpKeyScopes;
}

/** What a person can give an app in one workspace: their own access there, then the owner's policy. */
export function workspaceCaps(actor: KeyActor | null, policy: AgentPolicy): McpKeyScopes {
  return policyCaps(policy, keyScopeCaps(actor));
}

// ── The owner's limits, in K5's words ──────────────────────────────────────

export const POLICY_OFF_LINE = "The owner has turned agents off";
export const POLICY_VIEW_LINE = "The owner allows View only";

/** The line under a workspace's name when its owner limits agents; null when they're allowed. */
export function policyLine(policy: AgentPolicy): string | null {
  return policy === "off" ? POLICY_OFF_LINE : policy === "view_only" ? POLICY_VIEW_LINE : null;
}

// ── Connected apps (AC24) ───────────────────────────────────────────────────

export const CONNECTED_APPS_LABEL = "Connected apps";
export const CONNECTED_APPS_EMPTY =
  "No apps connected yet. Apps you connect by URL show up here, with the workspaces each one can use.";
export const ADD_WORKSPACE_LABEL = "Add a workspace";

/** One of my workspaces, as the add-a-workspace list offers it. */
export type AddableWorkspace = {
  id: string;
  name: string;
  /** Can't be picked: the reason, in the owner's or the role's words. */
  blocked: string | null;
  /** View only: the level is fixed at Can view. */
  viewOnly: boolean;
};

/**
 * The workspaces a connection could reach next: mine, not on it yet. Off
 * workspaces and those where my role has no API keys are listed but can't be
 * picked, each with its reason.
 */
export function addableWorkspaces(
  reached: ReadonlySet<string>,
  workspaces: ReadonlyArray<{
    id: string;
    name: string;
    role: WorkspaceRole;
    perms: readonly string[];
  }>,
  policies: Readonly<Record<string, AgentPolicy>>,
): AddableWorkspace[] {
  return workspaces
    .filter((ws) => !reached.has(ws.id))
    .map((ws) => {
      const policy = policies[ws.id] ?? "allowed";
      const manage = canManageKeys({ role: ws.role, perms: ws.perms as KeyActor["perms"] });
      return {
        id: ws.id,
        name: ws.name,
        blocked:
          policy === "off"
            ? POLICY_OFF_LINE
            : manage
              ? null
              : "Your role doesn't include API keys here",
        viewOnly: policy === "view_only",
      };
    });
}

/** Title and body of the confirm that ends a whole connection. */
export function disconnectAllCopy(name: string): { title: string; body: string } {
  const app = name.trim() || "this app";
  return {
    title: `Disconnect ${app}?`,
    body: "It loses access to every workspace at once. You can connect it again from the app.",
  };
}

/** The toast after one workspace comes off a connection. */
export function removedLine(app: string, workspace: string, remaining: number): string {
  return remaining === 0 ? `${app} is disconnected.` : `${app} can't use ${workspace} now.`;
}

// ── The owner's Agents section (K6, AC21) ──────────────────────────────────

/** Owners and admins control agents (AO-S5): the owner, or the built-in Admin role. */
export function canControlAgents(role: WorkspaceRole | null | undefined): boolean {
  return role === "owner" || role === "admin";
}

export const AGENTS_TITLE = "Agents";

export function agentsLead(workspace: string): string {
  return `Apps like Claude that people connect to ${workspace}.`;
}

export const AGENT_POLICY_TILES: ReadonlyArray<{
  value: AgentPolicy;
  title: string;
  line: string;
}> = [
  { value: "allowed", title: "Allowed", line: "Up to what each person can do" },
  { value: "view_only", title: "View only", line: "Agents can read, not change" },
  { value: "off", title: "Off", line: "No agents here" },
];

export const CONNECTED_NOW_LABEL = "Connected now";
export const CONNECTED_NOW_EMPTY = "No agents are connected here yet.";
export const AGENTS_PAUSE_NOTE =
  "Turning agents off pauses every connection here. They come back when you allow agents again.";

export function connectedByLine(name: string | null): string {
  // The list holds current members only: no name is a blank display name.
  return `Connected by ${name?.trim() || "a member"}`;
}

/** The toast after an owner changes the policy. */
export function policyChangedLine(policy: AgentPolicy): string {
  return policy === "off"
    ? "Agents are off here. Every connection is paused."
    : policy === "view_only"
      ? "Agents can read here, not change anything."
      : "Agents are allowed here again.";
}

/** The confirm before an owner removes someone's connection from the workspace. */
export function removeFromWorkspaceCopy(
  app: string,
  person: string | null,
  workspace: string,
): { title: string; body: string } {
  const who = person?.trim() ? `${person.trim()}'s ${app}` : app;
  return {
    title: `Remove ${app} from ${workspace}?`,
    body: `${who} loses access to ${workspace} at once. Any other workspace it reaches keeps working.`,
  };
}

/** The tile for an app with no icon: its first letter. */
export function appInitial(name: string): string {
  return (name.trim()[0] ?? "A").toUpperCase();
}

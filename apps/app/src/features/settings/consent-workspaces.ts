// AO-11 · the consent screen's workspaces (specs/auth-onboarding.md K1–K5,
// AC18–AC20, calls 37a, 38b, 39a). Pure rules: which workspaces an app's
// sign-in can reach, at what level, and the one list Allow sends to
// workspace_api_keys_connect_oauth_grant (AO-S4). The screen's "Covers …"
// line and the connected card's "It can use …" come from that same list, so
// "All workspaces" is exactly the workspaces the screen showed (38b). No React.

import { MCP_KEY_MODULE_LABELS } from "@contracts/mcp-key-scopes";
import { type AgentPolicy, agentPolicyCap, isAgentPolicy } from "@contracts/vocabularies";

import {
  clampScopes,
  grantsAnyAccess,
  type KeyActor,
  type KeyCeilings,
  keyScopeCaps,
  MCP_KEY_MODULES,
  type McpKeyScope,
  type McpKeyScopes,
  toKeyScopes,
} from "./api-keys";
import { canManageKeys, type ConsentWorkspace } from "./oauth-consent";

/** One workspace on the card, with the owner's agent policy (AO-S5). */
export type ConsentRowWorkspace = ConsentWorkspace & {
  policy: AgentPolicy;
  icon?: string | null;
  logoUrl?: string | null;
};

/**
 * The workspace row's policy as the screen reads it. A database without
 * AO-S5's column answers nothing for it: that reads as Allowed, the column's
 * own default. Only a value the app doesn't know reads as Off.
 */
export function readAgentPolicy(raw: unknown): AgentPolicy {
  if (raw === undefined || raw === null) return "allowed";
  return isAgentPolicy(raw) ? raw : "off";
}

/** A row's level on the card. No access is an unticked row. */
export type ConsentLevel = "view" | "edit" | "custom";

export type ConsentMode = "all" | "pick";

export type ConsentRowState = {
  ticked: boolean;
  level: ConsentLevel;
  /** Custom's levels per module, kept while another level is picked. */
  custom: McpKeyScopes;
};

/**
 * Whether a row can be ticked: open; View only (tickable, fixed at Can view);
 * Off (the owner turned agents off); or no API keys (the person's role
 * doesn't include them there).
 */
export type RowKind = "open" | "view_only" | "off" | "no_keys";

export function rowKind(ws: ConsentRowWorkspace): RowKind {
  if (ws.policy === "off") return "off";
  if (!canManageKeys(ws.actor)) return "no_keys";
  if (ws.policy === "view_only") return "view_only";
  return "open";
}

export function isTickable(ws: ConsentRowWorkspace): boolean {
  const kind = rowKind(ws);
  return kind === "open" || kind === "view_only";
}

export const OFF_LINE = "The owner has turned agents off";
export const VIEW_ONLY_LINE = "The owner allows View only";
export const NO_KEYS_LINE = "Your role doesn't include API keys here";
export const FULL_LINE = "Has 20 keys and connections";

const ROLE_LABELS: Record<KeyActor["role"], string> = {
  owner: "Owner",
  admin: "Admin",
  editor: "Member",
  viewer: "Viewer",
};

/** The small line under a workspace's name: why it's limited, else the person's role there. */
export function rowLine(ws: ConsentRowWorkspace, full: boolean): string {
  switch (rowKind(ws)) {
    case "off":
      return OFF_LINE;
    case "no_keys":
      return NO_KEYS_LINE;
    case "view_only":
      return VIEW_ONLY_LINE;
    default:
      return full ? FULL_LINE : ROLE_LABELS[ws.actor.role];
  }
}

const every = (level: McpKeyScope): McpKeyScopes =>
  Object.fromEntries(MCP_KEY_MODULES.map((m) => [m, level])) as McpKeyScopes;

/** The most an app may hold in a workspace: the person's own access, under the owner's policy. */
export function workspaceCaps(ws: ConsentRowWorkspace): McpKeyScopes {
  return clampScopes(keyScopeCaps(ws.actor), every(agentPolicyCap(ws.policy)));
}

/** What a level grants in a workspace, never above its caps. */
export function levelScopes(
  ws: ConsentRowWorkspace,
  level: ConsentLevel,
  custom: Readonly<McpKeyScopes>,
): McpKeyScopes {
  const want = level === "custom" ? toKeyScopes(custom) : every(level);
  return clampScopes(want, workspaceCaps(ws));
}

/**
 * Custom's ceilings in a workspace: the person's own access, and View under
 * View only, with the reason under the module when it's capped.
 */
export function customCeilings(ws: ConsentRowWorkspace): KeyCeilings {
  const caps = workspaceCaps(ws);
  const mine = keyScopeCaps(ws.actor);
  return Object.fromEntries(
    MCP_KEY_MODULES.map((module) => {
      const max = caps[module];
      const label = MCP_KEY_MODULE_LABELS[module];
      const why =
        max === "edit"
          ? null
          : mine[module] === "none"
            ? `You don't have access to ${label} yourself.`
            : mine[module] === "view"
              ? `You can only view ${label} yourself.`
              : VIEW_ONLY_LINE;
      return [module, { max, why }];
    }),
  ) as KeyCeilings;
}

/** A connection's row in a workspace: what it holds there now. */
export type ReachedWorkspace = {
  workspaceId: string;
  scopes: Record<string, string>;
  diId: string | null;
};

/** The level a stored grant reads as: Can edit or Can view when it is exactly that within the caps. */
export function levelFor(ws: ConsentRowWorkspace, stored: Readonly<McpKeyScopes>): ConsentLevel {
  if (ws.policy === "view_only") return "view";
  const caps = workspaceCaps(ws);
  const held = clampScopes(stored, caps);
  const same = (a: McpKeyScopes, b: McpKeyScopes) => MCP_KEY_MODULES.every((m) => a[m] === b[m]);
  if (same(held, clampScopes(every("edit"), caps))) return "edit";
  if (same(held, clampScopes(every("view"), caps))) return "view";
  return "custom";
}

/**
 * Where the card starts. A returning app (its own connection, or the one it
 * replaces) starts from the workspaces it reaches now, each at what it holds,
 * so access is seen before it changes. A new one ticks only the workspace the
 * person came from, at Can edit (call 37a), or the first that allows agents.
 */
export function initialRows(
  workspaces: readonly ConsentRowWorkspace[],
  reached: readonly ReachedWorkspace[],
  originId: string | null,
): Record<string, ConsentRowState> {
  const rows: Record<string, ConsentRowState> = {};
  for (const ws of workspaces) {
    rows[ws.id] = { ticked: false, level: "edit", custom: toKeyScopes({}) };
  }
  const tickable = workspaces.filter(isTickable);
  const reachedHere = reached.filter((r) => tickable.some((ws) => ws.id === r.workspaceId));
  if (reachedHere.length > 0) {
    for (const r of reachedHere) {
      const ws = tickable.find((w) => w.id === r.workspaceId);
      if (!ws) continue;
      const stored = toKeyScopes(r.scopes);
      const level = levelFor(ws, stored);
      rows[ws.id] = { ticked: true, level, custom: clampScopes(stored, workspaceCaps(ws)) };
    }
    return rows;
  }
  const origin = tickable.find((ws) => ws.id === originId) ?? tickable[0];
  if (origin) {
    rows[origin.id] = {
      ticked: true,
      level: origin.policy === "view_only" ? "view" : "edit",
      custom: clampScopes(every("edit"), workspaceCaps(origin)),
    };
  }
  return rows;
}

/** One entry of `p_workspaces`. */
export type GrantEntry = {
  workspaceId: string;
  scopes: McpKeyScopes;
  diId: string | null;
  /**
   * Restated, not chosen: the owner has turned agents off there, so the row
   * can't be ticked, but the connection reaches it. Sending its levels keeps
   * the connection there, paused; leaving it out would end it (AO-S5).
   */
  restated: boolean;
};

export type ConsentChoice = {
  mode: ConsentMode;
  /** All workspaces' one level. */
  allLevel: Exclude<ConsentLevel, "custom">;
  rows: Readonly<Record<string, ConsentRowState>>;
  /** Which D.I. each workspace's entry acts as (ANW-3); none acts as the person. */
  diFor: (workspaceId: string) => string | null;
};

/**
 * The workspaces Allow sends. Pick: the ticked rows at their levels. All:
 * every workspace that allows agents, at the one level (38b: exactly the list
 * shown). Either way, a workspace the connection already reaches keeps its
 * stored levels where the owner limits agents (View only shows Can view and
 * still restates them, so allowing agents again restores everything), and an
 * Off workspace it reaches is restated though its row can't be ticked.
 * Restated levels are capped at the person's own access, which the server
 * checks afresh; a restated entry that grants nothing is left out.
 */
export function grantEntries(
  workspaces: readonly ConsentRowWorkspace[],
  reached: readonly ReachedWorkspace[],
  choice: ConsentChoice,
): GrantEntry[] {
  return workspaces
    .map((ws) => grantEntry(ws, reached.find((r) => r.workspaceId === ws.id) ?? null, choice))
    .filter((entry): entry is GrantEntry => entry !== null);
}

/** One workspace's entry, or null when Allow leaves it out (which ends it there). */
function grantEntry(
  ws: ConsentRowWorkspace,
  was: ReachedWorkspace | null,
  choice: ConsentChoice,
): GrantEntry | null {
  const kind = rowKind(ws);
  // The grant refuses a workspace where the person can't manage keys (Off
  // or not), and one refusal refuses the whole Allow: leave it out, so it ends.
  if (!canManageKeys(ws.actor)) return null;
  const restate = restatedScopes(ws, was);
  const entry = (scopes: McpKeyScopes, restated: boolean): GrantEntry => ({
    workspaceId: ws.id,
    scopes,
    diId: choice.diFor(ws.id),
    restated,
  });
  if (kind === "off") return restate ? entry(restate, true) : null;
  const row = choice.rows[ws.id];
  if (choice.mode === "pick" && !row?.ticked) return null;
  if (kind === "view_only" && restate) return entry(restate, false);
  const level = choice.mode === "all" ? choice.allLevel : (row?.level ?? "edit");
  return entry(levelScopes(ws, level, row?.custom ?? toKeyScopes({})), false);
}

/** What a reached workspace holds now, capped at the person's access; null when it grants nothing. */
function restatedScopes(
  ws: ConsentRowWorkspace,
  was: ReachedWorkspace | null,
): McpKeyScopes | null {
  if (!was) return null;
  const scopes = clampScopes(toKeyScopes(was.scopes), keyScopeCaps(ws.actor));
  return grantsAnyAccess(scopes) ? scopes : null;
}

/** The names of the workspaces the app can use (the chosen entries, not the paused ones). */
export function usableNames(
  workspaces: readonly ConsentRowWorkspace[],
  entries: readonly GrantEntry[],
): string[] {
  return entries
    .filter((e) => !e.restated)
    .map((e) => workspaces.find((ws) => ws.id === e.workspaceId)?.name ?? null)
    .filter((name): name is string => !!name);
}

/** "A", "A and B", "A, B and C". */
export function nameList(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** K3's line under All workspaces (38b). */
export function coversLine(names: readonly string[]): string {
  return `Covers ${nameList(names)}. Workspaces you join later aren't included; add them in Settings.`;
}

/** K4's line once the app is connected. */
export function connectedLine(names: readonly string[]): string {
  return names.length > 0
    ? `It can use ${nameList(names)}. You can close this window.`
    : "You can close this window.";
}

export const PICK_ONE_MESSAGE = "Pick at least one workspace.";
export const NONE_ALLOW_MESSAGE = "No workspace here allows agents. Ask an owner.";
export const NO_KEYS_MESSAGE =
  "Your role doesn't include API keys in any of your workspaces. Ask an owner.";

/**
 * Why Allow is off, or null when it can go. At the 20 cap a workspace blocks
 * Allow unless a replacement being ended there frees its place (the server
 * counts again).
 */
export function allowBlocker(input: {
  appName: string;
  workspaces: readonly ConsentRowWorkspace[];
  entries: readonly GrantEntry[];
  fullWorkspaceIds: readonly string[];
  freedWorkspaceIds: readonly string[];
}): string | null {
  const { appName, workspaces, entries } = input;
  if (!workspaces.some(isTickable)) {
    // Off anywhere: the owners' policy is the reason to name. Otherwise it's the role.
    return workspaces.length > 0 && workspaces.every((ws) => rowKind(ws) === "no_keys")
      ? NO_KEYS_MESSAGE
      : NONE_ALLOW_MESSAGE;
  }
  const chosen = entries.filter((e) => !e.restated);
  if (chosen.length === 0) return PICK_ONE_MESSAGE;
  for (const entry of chosen) {
    const name = workspaces.find((ws) => ws.id === entry.workspaceId)?.name ?? "this workspace";
    if (
      input.fullWorkspaceIds.includes(entry.workspaceId) &&
      !input.freedWorkspaceIds.includes(entry.workspaceId)
    ) {
      return `${name} has 20 keys and connections. Disconnect or revoke one in Settings → API keys first.`;
    }
    if (!grantsAnyAccess(entry.scopes)) {
      return `Give ${appName} access to at least one module in ${name}.`;
    }
  }
  return null;
}

/**
 * Whether a chosen entry lets the app read Chat: only then does the screen ask
 * about private channels. With `restated`, paused ones count too (what Allow sends).
 */
export function reachesChat(
  entries: readonly GrantEntry[],
  include: { restated?: boolean } = {},
): boolean {
  return entries.some((e) => (include.restated || !e.restated) && e.scopes.chat !== "none");
}

/** What the returning app reaches, as `reachedFor` needs it. */
type ReachSource = {
  connection: { workspaces: readonly ReachedWorkspace[] } | null;
  others: ReadonlyArray<{
    id: string;
    workspaceIds: readonly string[];
    workspaces: readonly ReachedWorkspace[];
  }>;
};

const RANK: Record<McpKeyScope, number> = { none: 0, view: 1, edit: 2 };

/**
 * The workspaces this Allow takes over, each with its levels now: the app's
 * own connection, plus each replacement being ended (MCPO-5) where the own
 * connection isn't, at the most it held there. The server measures a
 * replaced workspace the same way, so restating these never asks for more.
 */
export function reachedFor(source: ReachSource, replacing: readonly string[]): ReachedWorkspace[] {
  const out: ReachedWorkspace[] = (source.connection?.workspaces ?? []).map((w) => ({ ...w }));
  for (const other of source.others) {
    if (!replacing.includes(other.id)) continue;
    for (const w of other.workspaces) {
      if (source.connection?.workspaces.some((c) => c.workspaceId === w.workspaceId)) continue;
      const mine = out.find((o) => o.workspaceId === w.workspaceId);
      if (!mine) {
        out.push({ ...w, scopes: { ...toKeyScopes(w.scopes) } });
        continue;
      }
      const a = toKeyScopes(mine.scopes);
      const b = toKeyScopes(w.scopes);
      mine.scopes = Object.fromEntries(
        MCP_KEY_MODULES.map((m) => [m, RANK[b[m]] > RANK[a[m]] ? b[m] : a[m]]),
      );
    }
  }
  return out;
}

/** Workspaces where a replacement being ended frees a place under the 20 cap. */
export function freedWorkspaceIds(
  others: ReachSource["others"],
  replacing: readonly string[],
): string[] {
  return [
    ...new Set(others.filter((o) => replacing.includes(o.id)).flatMap((o) => o.workspaceIds)),
  ];
}

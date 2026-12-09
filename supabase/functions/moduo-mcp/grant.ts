/**
 * AO-S4 (specs/auth-onboarding.md AC20; docs/decisions/mcp.md): the workspaces
 * one caller reaches, and which one a tool call works in.
 *
 * An app connection may cover several workspaces, one key row in each
 * (`workspace_api_keys.connection_id`). The connector is stateless, so a
 * call names its workspace itself: when a connection reaches more than one,
 * every tool lists a required `workspace` argument (a name or an id) and the
 * call runs with that workspace's key. A connection reaching one workspace,
 * and a pasted key, list exactly what they listed before.
 *
 * A workspace the connection doesn't reach gets one plain answer, whatever the
 * reason (never added, removed, membership ended, no such workspace): "Not
 * connected to this workspace", and where to add it (call 38b: a grant never
 * grows by itself, and the agent can't reopen consent).
 */

import type { KeyContext } from "./registry.ts";

/** One workspace a caller reaches: its key there, or why a call there is refused now. */
export type ReachedWorkspace = {
  workspaceId: string;
  /**
   * The workspace's name, from the connection lookup. null for a pasted key,
   * which is one workspace by definition: its calls never check `workspace`.
   */
  workspaceName: string | null;
  /** null when the workspace is reached but may not be used now (`refusal` says why). */
  key: KeyContext | null;
  refusal?: string;
};

/** The argument a multi-workspace connection's tools take. */
export const WORKSPACE_ARG = "workspace";

const quoted = (reach: ReachedWorkspace[]) => {
  const names = reach.map((w) => `"${w.workspaceName ?? w.workspaceId}"`);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
};

/** The answer for a workspace this caller doesn't reach. */
export function notConnected(reach: ReachedWorkspace[]): string {
  return (
    `Not connected to this workspace. This connection reaches ${quoted(reach)}; ` +
    `to add another, its person opens Moduo → Settings → Connected apps.`
  );
}

/** Does the caller choose a workspace per call (a connection, not a pasted key)? */
export function checksWorkspace(reach: ReachedWorkspace[]): boolean {
  return reach.length > 0 && reach[0].workspaceName !== null;
}

/**
 * The workspace a call works in. A connection reaching one workspace may
 * leave `workspace` out; one reaching several must name one. A pasted key's
 * one workspace is always it.
 */
export function pickWorkspace(
  reach: ReachedWorkspace[],
  args: unknown,
): { workspace: ReachedWorkspace } | { error: string } {
  if (!checksWorkspace(reach)) return { workspace: reach[0] };
  const raw = args && typeof args === "object" && !Array.isArray(args)
    ? (args as Record<string, unknown>)[WORKSPACE_ARG]
    : undefined;
  if (raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "")) {
    if (reach.length === 1) return { workspace: reach[0] };
    return {
      error: `This connection reaches more than one Moduo workspace: ${quoted(reach)}. Name one in the ${WORKSPACE_ARG} argument.`,
    };
  }
  if (typeof raw !== "string") return { error: `${WORKSPACE_ARG}: expected a workspace's name or id` };
  const wanted = raw.trim().toLowerCase();
  const byId = reach.find((w) => w.workspaceId.toLowerCase() === wanted);
  if (byId) return { workspace: byId };
  const byName = reach.filter((w) => (w.workspaceName ?? "").trim().toLowerCase() === wanted);
  if (byName.length === 1) return { workspace: byName[0] };
  if (byName.length > 1) {
    return {
      error: `More than one workspace this connection reaches is called "${raw.trim()}": name it by its id (${byName
        .map((w) => w.workspaceId)
        .join(", ")}).`,
    };
  }
  return { error: notConnected(reach) };
}

/** Arguments without the workspace choice, which is the connector's, not the tool's. */
export function withoutWorkspace(args: unknown): unknown {
  if (!args || typeof args !== "object" || Array.isArray(args) || !(WORKSPACE_ARG in args)) return args;
  const { [WORKSPACE_ARG]: _chosen, ...rest } = args as Record<string, unknown>;
  return rest;
}

/** A tool's listed JSON Schema with the required `workspace` argument first. */
export function withWorkspaceArg(schema: Record<string, unknown>, reach: ReachedWorkspace[]): Record<string, unknown> {
  const properties = (schema.properties && typeof schema.properties === "object" ? schema.properties : {}) as Record<
    string,
    unknown
  >;
  const required = Array.isArray(schema.required) ? (schema.required as string[]) : [];
  return {
    ...schema,
    type: "object",
    properties: {
      [WORKSPACE_ARG]: {
        type: "string",
        description: `The Moduo workspace to work in, by name or id. This connection reaches ${quoted(reach)}.`,
      },
      ...properties,
    },
    required: [WORKSPACE_ARG, ...required.filter((r) => r !== WORKSPACE_ARG)],
  };
}

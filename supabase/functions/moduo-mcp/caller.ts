// Who is calling the connector, and the answers for a caller it can't serve
// (split out of server.ts to keep it under the size ratchet).
import type { ReachedWorkspace } from "./grant.ts";
import type { KeyContext } from "./registry.ts";

const json = (body: unknown, init?: ResponseInit) => Response.json(body, init);

/**
 * A key that is real but may not be used now, with the words to say why
 * (ANW-4: its D.I. is paused or revoked). Answered 403: signing in again
 * wouldn't help.
 */
export class KeyRefused extends Error {}

/** Who is calling: the workspaces they reach, each with its key (a pasted key reaches one). */
export type Caller = { reach: ReachedWorkspace[] };

export const keyCaller = (key: KeyContext): Caller => ({
  reach: [{ workspaceId: key.workspaceId, workspaceName: null, key }],
});

export const asCaller = (keyOrCaller: KeyContext | Caller): Caller =>
  "reach" in keyOrCaller ? keyOrCaller : keyCaller(keyOrCaller);

/** The answer to a caller without a usable key. */
export function refusedCaller(
  refused: KeyRefused | null,
  token: string | null,
  deps: { resourceMetadataUrl?: string },
): Response {
  // ANW-4: a real key its D.I. stops: signing in again wouldn't help.
  if (refused) return json({ error: refused.message }, { status: 403 });
  if (token) {
    // RFC 6750: the app's token is no good (disconnected, expired, never
    // connected): the client signs in again, which shows the consent screen.
    const description = "This connection to Moduo was disconnected, has expired or doesn't exist. Sign in again.";
    const challenge = [
      'Bearer error="invalid_token"',
      `error_description="${description}"`,
      ...(deps.resourceMetadataUrl ? [`resource_metadata="${deps.resourceMetadataUrl}"`] : []),
    ].join(", ");
    return json(
      { error: "invalid_token", error_description: description },
      { status: 401, headers: { "WWW-Authenticate": challenge } },
    );
  }
  return json(
    {
      error:
        "Missing, invalid, revoked or expired API key. Send Authorization: Bearer moduo_sk_… (Workspace settings → API keys).",
    },
    { status: 401 },
  );
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The wake a D.I.'s run names (ANW-15, specs/anw-v1.md decision 21): its
 * runner sends the wake's id as the x-moduo-wake-id header on every request.
 * Kept only for a key bound to a D.I. and only when it is one uuid; Postgres
 * trusts it only for a wake of that same D.I. (anw__run_wake,
 * anw__wake_asked_by), so another key's header changes nothing.
 */
export function runWakeId(headers: Headers, key: KeyContext): string | undefined {
  if (!key.di) return undefined;
  const raw = headers.get("x-moduo-wake-id")?.trim() ?? "";
  return UUID_RE.test(raw) ? raw.toLowerCase() : undefined;
}


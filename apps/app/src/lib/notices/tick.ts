// DP-5 (specs/data-plane.md AC9): the leader tab's one `client_tick` a minute.
// It stamps this client (which device rings depends on it) and carries what
// five polls used to read on their own: teammates' "now", Focus claims, the
// ANW switch and the held count. Every consumer of a workspace subscribes
// under one key, so they share one request. A hidden leader asks for the
// stamp alone; that answer isn't fresh, so a return reads everything again.

import type { ClientSurface } from "@contracts/vocabularies";

import { isTauriRuntime } from "../runtime";
import { type PollSpec, registerPoll } from "../sync/conductor/leader";
import { pageHidden } from "../sync/conductor/lifecycle";
import { clientId, clientRpc, remint } from "./clients";
import { readHeldCount } from "./held";

export const TICK_MS = 60_000;

type Answer = { data: unknown; error: { message: string; code?: string } | null };
export type TickRpc = (fn: string, args: Record<string, unknown>) => PromiseLike<Answer>;

/** What a tick answered, and whether it asked for more than the stamp. */
type TickValue = {
  shown: boolean;
  seen?: unknown;
  held?: unknown;
  now?: unknown;
  claims?: unknown;
  anw?: unknown;
};

export type TickDeps = {
  rpc: TickRpc;
  poll: (spec: PollSpec<TickValue>, onResult: (value: TickValue) => void) => () => void;
  hidden: () => boolean;
  surface: () => ClientSurface;
  clientId: () => string;
  remint: () => string;
  heldCount: () => Promise<number>;
};

type Parts = { latest: boolean; held: number; now: unknown[]; claims: unknown[]; anw: boolean };
export type TickPart = keyof Parts;

/** A server without client_tick, or a too-old desktop build that may not write
 * (min-build.ts): the separate reads still pass. */
const FALLBACK = new Set(["PGRST202", "42883", "MODUO_READ_ONLY"]);

const record = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

function part<P extends TickPart>(value: TickValue, name: P): Parts[P] | null {
  if (name === "latest") {
    const latest = record(value.seen)?.latest;
    return (typeof latest === "boolean" ? latest : null) as Parts[P] | null;
  }
  const got = value[name as Exclude<TickPart, "latest">];
  return got == null ? null : (got as Parts[P]);
}

export function createTick(deps: TickDeps) {
  let attention: () => boolean = () => false;
  let separate = false;

  /** A call naming this client; another person's id mints a new one and asks once more. */
  async function asClient(call: (id: string) => PromiseLike<Answer>) {
    let res = await call(deps.clientId());
    if (res.error && /unknown client/i.test(res.error.message)) res = await call(deps.remint());
    return res;
  }

  /** The calls client_tick replaces, for a server (or build) that can't make it. */
  async function oldCalls(ws: string | null, shown: boolean, active: boolean): Promise<TickValue> {
    const quiet = <T>(p: PromiseLike<T>) => Promise.resolve(p).catch(() => undefined);
    const read = (fn: string) =>
      quiet(
        Promise.resolve(deps.rpc(fn, { p_workspace_id: ws })).then((res) =>
          res.error ? undefined : res.data,
        ),
      );
    const [seen, held, now, claims, anw] = await Promise.all([
      quiet(
        asClient((id) =>
          deps.rpc("user_op_client_seen", {
            p_client_id: id,
            p_surface: deps.surface(),
            p_active: active,
          }),
        ).then((res) => (res.error ? undefined : res.data)),
      ),
      shown ? quiet(deps.heldCount()) : undefined,
      shown && ws ? read("chat_now") : undefined,
      shown && ws ? read("focus_claims") : undefined,
      shown && ws ? read("anw_workspace_enabled") : undefined,
    ]);
    return { shown, seen, held, now, claims, anw };
  }

  async function ask(ws: string | null, shown: boolean, active: boolean): Promise<TickValue> {
    if (!separate) {
      const res = await asClient((id) =>
        deps.rpc("client_tick", {
          p_client_id: id,
          p_surface: deps.surface(),
          p_active: active,
          p_shown: shown,
          p_workspace_id: ws,
        }),
      );
      if (!res.error) return { ...record(res.data), shown };
      if (!FALLBACK.has(res.error.code ?? "")) {
        // One read failing (or timing out) undoes the stamp sent with it, and a
        // client unstamped for 3 minutes stops ringing: stamp it on its own.
        if (shown) await oldCalls(null, false, active);
        throw new Error(res.error.message);
      }
      separate = true;
    }
    return oldCalls(ws, shown, active);
  }

  return {
    /** Feed one part of a workspace's tick to `onValue`; a part an answer lacks isn't fed. */
    subscribe<P extends TickPart>(
      workspaceId: string | null,
      name: P,
      onValue: (value: Parts[P]) => void,
    ): () => void {
      return deps.poll(
        {
          key: `tick:${workspaceId ?? "-"}`,
          everyMs: TICK_MS,
          // The stamp runs from a hidden leader too.
          background: true,
          read: () => ask(workspaceId, !deps.hidden(), attention()),
          fresh: (value) => value.shown,
        },
        (value) => {
          const got = part(value, name);
          if (got !== null) onValue(got);
        },
      );
    },
    /** Whether this tab has your attention, for the stamps it sends. */
    setAttention(fn: () => boolean) {
      attention = fn;
    },
    /** A stamp outside the clock: whether this client rings now. Never throws (null). */
    async stamp(active: boolean): Promise<boolean | null> {
      try {
        const seen = record((await ask(null, false, active)).seen);
        return seen ? seen.latest === true : null;
      } catch {
        return null;
      }
    },
  };
}

export type Tick = ReturnType<typeof createTick>;

// ── the app's tick ───────────────────────────────────────────────────────────

const defaults: TickDeps = {
  rpc: clientRpc,
  poll: registerPoll,
  hidden: pageHidden,
  surface: () => (isTauriRuntime() ? "desktop" : "web"),
  clientId,
  remint,
  // Called, not referenced: held.ts imports this module too.
  heldCount: () => readHeldCount(),
};
let overrides: Partial<TickDeps> | null = null;
let app: Tick | null = null;

// Read at call time, so a test's deps take effect.
const dep = <K extends keyof TickDeps>(key: K): TickDeps[K] =>
  (overrides?.[key] ?? defaults[key]) as TickDeps[K];

function appTick(): Tick {
  app ??= createTick({
    rpc: (fn, args) => dep("rpc")(fn, args),
    poll: (spec, onResult) => dep("poll")(spec, onResult),
    hidden: () => dep("hidden")(),
    surface: () => dep("surface")(),
    clientId: () => dep("clientId")(),
    remint: () => dep("remint")(),
    heldCount: () => dep("heldCount")(),
  });
  return app;
}

export function subscribeTick<P extends TickPart>(
  workspaceId: string | null,
  name: P,
  onValue: (value: Parts[P]) => void,
): () => void {
  return appTick().subscribe(workspaceId, name, onValue);
}

export function setTickAttention(fn: () => boolean): void {
  appTick().setAttention(fn);
}

/** Tell the server this client is open; answers whether it rings (null: unknown). */
export function stampClient(active: boolean): Promise<boolean | null> {
  return appTick().stamp(active);
}

export function setTickDepsForTests(next: Partial<TickDeps> | null): void {
  overrides = next;
  app = null;
}

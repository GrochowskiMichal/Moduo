/** DP-2 (specs/data-plane.md AC5): one tab per person runs the background polls
 * and shares what they read. Every tab registers its polls here; the tab that
 * holds the person's Web Lock (the leader) reads each key on its own clock and
 * broadcasts the answer on the person's BroadcastChannel, so the other tabs show
 * current results without sending anything on a timer. A hidden leader runs only
 * `background` polls (the client heartbeat), and nothing runs without a
 * signed-in person: a leader that isn't started reads, leads and posts nothing. */

import { type LifecycleEvent, onLifecycle, pageHidden, setLifecycleOpen } from "./lifecycle";

export type PollSpec<T> = {
  /** One key per thing read, scoped to what it reads (person, workspace). */
  key: string;
  everyMs: number;
  read: () => Promise<T>;
  /** Runs from a hidden leader too (the client heartbeat). */
  background?: boolean;
  /** A return (focus, shown, online) reads at once when the last result is older. */
  returnMs?: number;
  /** The first read waits a whole interval: the module read at its start already. */
  wait?: boolean;
  /** A cached answer this says isn't whole (a hidden leader's stamp) never counts as
   * fresh: it is read again as soon as a tab that shows wants it. */
  fresh?: (value: T) => boolean;
};

export type LockManagerLike = {
  request(
    name: string,
    options: { steal?: boolean; signal?: AbortSignal },
    callback: (lock: unknown) => unknown,
  ): Promise<unknown>;
};

export type ChannelLike = {
  postMessage(data: unknown): void;
  close(): void;
  onmessage: ((event: { data: unknown }) => void) | null;
};

export type LeaderDeps = {
  locks: LockManagerLike | null;
  channel: (name: string) => ChannelLike | null;
  hidden: () => boolean;
  onLifecycle: (fn: (event: LifecycleEvent) => void) => () => void;
};

export type Leader = ReturnType<typeof createLeader>;

type Meta = {
  key: string;
  everyMs: number;
  returnMs: number;
  background: boolean;
  wait: boolean;
};

type Message =
  | { t: "leader"; tab: string; hidden: boolean }
  | { t: "keys"; tab: string; keys: Meta[]; back?: boolean }
  | { t: "result"; key: string; value: unknown; at: number; part?: boolean }
  | { t: "run"; tab: string; key: string; cover?: boolean };

type Entry = { spec: PollSpec<unknown>; onResult: (value: unknown) => void };

const meta = (spec: PollSpec<unknown>): Meta => ({
  key: spec.key,
  everyMs: spec.everyMs,
  returnMs: spec.returnMs ?? Math.min(spec.everyMs, 10_000),
  background: spec.background ?? false,
  wait: spec.wait ?? false,
});

export function createLeader(deps: LeaderDeps) {
  const tab = globalThis.crypto?.randomUUID?.() ?? String(Math.random());
  const local = new Map<string, Set<Entry>>();
  // Keys only followers hold: the leader keeps their clock and asks one holder to read.
  const remote = new Map<string, { meta: Meta; holders: Set<string> }>();
  // `part`: not the whole answer (`fresh` said so in the tab that read it).
  const cache = new Map<string, { value: unknown; at: number; part: boolean }>();
  // When each key was last read or asked for, so it isn't asked twice in one interval.
  const asked = new Map<string, { at: number; tab: string }>();
  // Reads still out, by key; a sign-out forgets them (their answers are dropped).
  const inflight = new Map<string, object>();
  let user: string | null = null;
  let leading = false;
  let leaderTab: string | null = null;
  let leaderHidden = false;
  let channel: ChannelLike | null = null;
  let unlisten: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let gen = 0;
  let queued: AbortController | null = null;
  let release: (() => void) | null = null;

  const post = (message: Message) => {
    try {
      channel?.postMessage(message);
    } catch {
      // A closed channel: this tab is on its way out.
    }
  };

  const metaOf = (key: string): Meta | null => {
    const first = local.get(key)?.values().next().value;
    return first ? meta(first.spec) : (remote.get(key)?.meta ?? null);
  };

  const deliver = (key: string, value: unknown) => {
    for (const entry of [...(local.get(key) ?? [])]) {
      try {
        entry.onResult(value);
      } catch (e) {
        console.error(e);
      }
    }
  };

  const publish = (key: string, value: unknown, at: number, part: boolean) => {
    const known = cache.get(key);
    if (known && known.at > at) return;
    cache.set(key, { value, at, part });
    deliver(key, value);
    post({ t: "result", key, value, at, part });
  };

  const readHere = (key: string) => {
    const first = local.get(key)?.values().next().value;
    if (!first) return;
    const at = Date.now();
    const who = user;
    const wasHidden = deps.hidden();
    const token = {};
    inflight.set(key, token);
    // Called at once, not on a later tick: a read starts in the timer that asked for it.
    let reading: Promise<unknown>;
    try {
      reading = Promise.resolve(first.spec.read());
    } catch (e) {
      reading = Promise.reject(e);
    }
    void reading
      .then(
        (value) => {
          // A sign-out (or another person) while the read was out: drop it.
          if (user === who) publish(key, value, at, first.spec.fresh?.(value) === false);
        },
        () => {},
      )
      .finally(() => {
        if (inflight.get(key) !== token) return;
        inflight.delete(key);
        // Shown while a hidden read was out: the return skipped this key, so
        // read the whole answer now.
        if (wasHidden && leading && !deps.hidden() && partial(key)) run(key);
        arm();
      });
  };

  const run = (key: string) => {
    const now = Date.now();
    if (local.has(key)) {
      asked.set(key, { at: now, tab });
      readHere(key);
      return;
    }
    const entry = remote.get(key);
    if (!entry) return;
    // The holder last asked never answered (a failed read, hidden, closed): ask
    // the next one this time, and that one again later. A holder goes only when
    // its keys say so (a tab that stops or leaves the key).
    const last = asked.get(key);
    if (last && last.tab !== tab && (cache.get(key)?.at ?? Number.NEGATIVE_INFINITY) < last.at) {
      entry.holders.delete(last.tab);
      entry.holders.add(last.tab);
    }
    const holder = entry.holders.values().next().value;
    if (!holder) {
      remote.delete(key);
      return;
    }
    asked.set(key, { at: now, tab: holder });
    // With no background poll of its own (a page outside the app's shell), the
    // leader stamps nothing: the holder answers hidden too.
    const cover = ![...local.keys()].some((k) => metaOf(k)?.background);
    post({ t: "run", tab: holder, key, cover });
  };

  const lastAt = (key: string) =>
    Math.max(
      cache.get(key)?.at ?? Number.NEGATIVE_INFINITY,
      asked.get(key)?.at ?? Number.NEGATIVE_INFINITY,
    );

  /** Keys the leader may read now: all while shown, background ones while hidden. */
  const eligible = (): Meta[] => {
    const hidden = deps.hidden();
    const keys = new Set([...local.keys(), ...remote.keys()]);
    const out: Meta[] = [];
    for (const key of keys) {
      const m = metaOf(key);
      if (m && (m.background || !hidden)) out.push(m);
    }
    return out;
  };

  // One timer, for the soonest due key, armed only while leading with something due.
  function arm() {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!leading) return;
    const now = Date.now();
    let next = Number.POSITIVE_INFINITY;
    for (const m of eligible()) {
      const due = lastAt(m.key) + m.everyMs;
      // A read still out re-arms when it settles; a later due time counts now, so
      // the clock runs on even while that read is out.
      if (!inflight.has(m.key) || due > now) next = Math.min(next, due);
    }
    if (next === Number.POSITIVE_INFINITY) return;
    timer = setTimeout(tick, Math.max(0, next - now));
  }

  function tick() {
    timer = null;
    if (!leading) return;
    const now = Date.now();
    // A read out for a whole interval doesn't hold the clock.
    for (const m of eligible()) if (now >= lastAt(m.key) + m.everyMs) run(m.key);
    arm();
  }

  /** The newest answer isn't whole, and nothing was asked since. */
  const partial = (key: string) => {
    const known = cache.get(key);
    return !!known?.part && (asked.get(key)?.at ?? Number.NEGATIVE_INFINITY) <= known.at;
  };

  /** A return: read whatever is older than its returnMs, or not whole. */
  const catchUp = () => {
    const now = Date.now();
    for (const m of eligible())
      if (!inflight.has(m.key) && (now - lastAt(m.key) >= m.returnMs || partial(m.key))) run(m.key);
    arm();
  };

  const announce = () => post({ t: "leader", tab, hidden: deps.hidden() });

  const sendKeys = (back = false) => {
    if (user === null || leading || !channel) return;
    const keys = [...local.values()].flatMap((set) => {
      const first = set.values().next().value;
      return first ? [meta(first.spec)] : [];
    });
    post({ t: "keys", tab, keys, ...(back ? { back } : {}) });
  };

  const lead = () => {
    leading = true;
    leaderTab = tab;
    remote.clear();
    announce();
    if (!deps.hidden()) catchUp();
    else arm();
  };

  const stepDown = () => {
    leading = false;
    leaderTab = null;
    remote.clear();
    if (timer) clearTimeout(timer);
    timer = null;
    release?.();
    release = null;
  };

  // The exclusive lock is the election: the first request holds it, the rest
  // queue in order; `steal` takes it (focus, or a hidden leader) and the loser's
  // request rejects with an AbortError, when it queues again.
  const elect = (steal: boolean) => {
    const locks = deps.locks;
    const name = user && `moduo-leader:${user}`;
    if (!locks || !name) return;
    const mine = ++gen;
    queued?.abort();
    queued = steal ? null : new AbortController();
    const options = queued ? { signal: queued.signal } : { steal: true };
    locks
      .request(name, options, () => {
        if (mine !== gen || user === null) return;
        return new Promise<void>((resolve) => {
          release = resolve;
          queued = null;
          lead();
        });
      })
      .then(
        () => {},
        (e: unknown) => {
          if (mine !== gen) return;
          stepDown();
          if (user === null || !(e instanceof Error) || e.name !== "AbortError") return;
          // Stolen: the new leader's hello may have come while this tab still led.
          sendKeys();
          elect(false);
        },
      );
  };

  /** Another tab's answer: keep it if it's newer and show it here. */
  const heard = (m: Extract<Message, { t: "result" }>) => {
    const known = cache.get(m.key);
    if (known && known.at >= m.at) return;
    cache.set(m.key, { value: m.value, at: m.at, part: m.part === true });
    deliver(m.key, m.value);
    if (leading) arm();
  };

  /** The leader said who it is and whether it shows. */
  const heardLeader = (m: Extract<Message, { t: "leader" }>) => {
    leaderHidden = m.hidden;
    if (leading) return;
    // A new leader learns this tab's keys.
    if (leaderTab !== m.tab) {
      leaderTab = m.tab;
      sendKeys();
    }
    if (leaderHidden && !deps.hidden()) elect(true);
  };

  /** The leader asks this tab to read a key only followers hold. */
  const heardRun = (m: Extract<Message, { t: "run" }>) => {
    if (m.tab !== tab || leading || inflight.has(m.key)) return;
    const spec = metaOf(m.key);
    // Hidden, it reads nothing, a background poll included (DP-5): a person's
    // tabs in other workspaces would each stamp the same client every minute,
    // and the leader stamps it already, unless it says it can't (`cover`).
    if (spec && (!deps.hidden() || (spec.background && m.cover))) readHere(m.key);
  };

  /** One follower key: hold its clock when only followers have it. */
  const holdKey = (k: Meta, from: string, now: number) => {
    // Recorded even when this tab holds the key too: if it lets go, they still do.
    if (k.wait && !remote.has(k.key) && !asked.has(k.key)) asked.set(k.key, { at: now, tab });
    const entry = remote.get(k.key) ?? { meta: k, holders: new Set<string>() };
    entry.holders.add(from);
    remote.set(k.key, entry);
  };

  /** A follower's keys (all of them): answer what's fresh, read what a return finds stale. */
  const heardKeys = (m: Extract<Message, { t: "keys" }>) => {
    // A hidden leader says so, so a newly opened shown tab takes over.
    if (deps.hidden()) announce();
    const wanted = new Set(m.keys.map((k) => k.key));
    for (const [key, entry] of remote) if (!wanted.has(key)) entry.holders.delete(m.tab);
    const now = Date.now();
    for (const k of m.keys) {
      holdKey(k, m.tab, now);
      const known = cache.get(k.key);
      const age = known ? now - known.at : Number.POSITIVE_INFINITY;
      const stale = m.back && now - lastAt(k.key) >= k.returnMs;
      if ((stale || partial(k.key)) && !deps.hidden()) run(k.key);
      else if (known && age < k.everyMs)
        post({ t: "result", key: k.key, value: known.value, at: known.at });
    }
    arm();
  };

  const onMessage = (data: unknown) => {
    const m = data as Message;
    if (user === null || !m || typeof m !== "object") return;
    if (m.t === "result") heard(m);
    else if (m.t === "leader") heardLeader(m);
    else if (m.t === "run") heardRun(m);
    else if (m.t === "keys" && leading) heardKeys(m);
  };

  const onEvent = (event: LifecycleEvent) => {
    if (user === null) return;
    if (event === "offline") return;
    if (event === "hidden") {
      if (leading) {
        announce();
        arm();
      }
      return;
    }
    if (leading) {
      if (event !== "online") announce();
      catchUp();
      return;
    }
    if (!deps.locks) return;
    // The focused tab leads: its attention is what the client heartbeat reports.
    if (event === "focus" || (event === "visible" && leaderHidden)) elect(true);
    else sendKeys(true);
  };

  return {
    start(userId: string) {
      if (user === userId) return;
      if (user !== null) this.stop();
      user = userId;
      unlisten = deps.onLifecycle(onEvent);
      if (!deps.locks) {
        // No Web Locks: every tab leads and reads its own polls.
        lead();
        return;
      }
      channel = deps.channel(`moduo-leader:${userId}`);
      if (channel) channel.onmessage = (e) => onMessage(e.data);
      elect(false);
      if (local.size > 0) sendKeys();
    },
    stop() {
      if (user === null) return;
      // A follower lets the leader know it holds nothing any more.
      if (!leading) post({ t: "keys", tab, keys: [] });
      gen += 1;
      queued?.abort();
      queued = null;
      stepDown();
      user = null;
      leaderTab = null;
      leaderHidden = false;
      unlisten?.();
      unlisten = null;
      if (channel) {
        channel.onmessage = null;
        channel.close();
      }
      channel = null;
      cache.clear();
      asked.clear();
      inflight.clear();
    },
    leading: () => leading,
    /** This tab, for keys over its own state (each such tab keeps its own key). */
    id: tab,
    poll<T>(spec: PollSpec<T>, onResult: (value: T) => void): () => void {
      const entry: Entry = {
        spec: spec as PollSpec<unknown>,
        onResult: onResult as (value: unknown) => void,
      };
      const set = local.get(spec.key) ?? new Set<Entry>();
      const fresh = set.size === 0;
      if (fresh && spec.wait && !asked.has(spec.key)) asked.set(spec.key, { at: Date.now(), tab });
      set.add(entry);
      local.set(spec.key, set);
      const known = cache.get(spec.key);
      if (known && Date.now() - known.at < spec.everyMs) {
        queueMicrotask(() => {
          if (set.has(entry)) entry.onResult(known.value);
        });
      }
      if (leading) {
        // A key with nothing fresh reads now, in the caller's turn.
        tick();
        // Nor does a hidden leader's part of an answer count as fresh.
        if (!deps.hidden() && !inflight.has(spec.key) && partial(spec.key)) {
          run(spec.key);
          arm();
        }
      } else if (fresh) sendKeys();
      return () => {
        if (!set.delete(entry) || set.size > 0) return;
        local.delete(spec.key);
        // Nobody here waits for a read still out: a new holder may read again.
        inflight.delete(spec.key);
        asked.delete(spec.key);
        if (leading) arm();
        else sendKeys();
      };
    },
  };
}

// ── the app's leader ─────────────────────────────────────────────────────────

let app: Leader | null = null;

function appLeader(): Leader {
  app ??= createLeader({
    locks:
      typeof navigator !== "undefined" && navigator.locks
        ? (navigator.locks as unknown as LockManagerLike)
        : null,
    channel: (name) =>
      typeof BroadcastChannel === "undefined"
        ? null
        : (new BroadcastChannel(name) as unknown as ChannelLike),
    hidden: pageHidden,
    onLifecycle,
  });
  return app;
}

/** A key for a poll over this tab's own state (a chat store, a strip of
 * links): the leader keeps its clock and asks this tab to run it. */
export function tabPollKey(prefix: string): string {
  return `${prefix}:${appLeader().id}`;
}

/** A clock over this tab's own state (a chat store's repairs, a strip of
 * links): the leader keeps it and asks this tab, while it shows, to `run`
 * every `everyMs`. Not on a return: those modules catch up on their own. */
export function tabClock(prefix: string, everyMs: number, run: () => unknown): () => void {
  return registerPoll(
    {
      key: tabPollKey(prefix),
      everyMs,
      returnMs: Number.POSITIVE_INFINITY,
      wait: true,
      read: async () => {
        await run();
        return null;
      },
    },
    () => {},
  );
}

/** Register a poll with the app's leader until the returned function is called. */
export function registerPoll<T>(spec: PollSpec<T>, onResult: (value: T) => void): () => void {
  return appLeader().poll(spec, onResult);
}

/** The signed-in person (null: nobody). Starts the app's leader for them, and
 * while nobody is signed in the lifecycle source is shut, so nothing catches up. */
export function attachConductorUser(userId: string | null): void {
  setLifecycleOpen(userId !== null);
  if (userId) appLeader().start(userId);
  else app?.stop();
}

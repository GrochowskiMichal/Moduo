/**
 * A note's live channel (NR-7, specs/notes-refresh.md AC12), behind
 * `notesV2.joinLive`.
 *
 * Clients send nothing over Realtime. Each person listens on one private
 * topic of their own, `notes-live:<uid>` (only they may read it, nobody may
 * write it), and the server talks on it (migration
 * 20261016120000_notes_live_channel):
 *   • `changed`: something was saved to an open note: pull it (the message
 *     never carries note content, which would linger in realtime.messages);
 *   • `viewers`: who has the note open, stamped from each caller's session.
 * Being "here" is the heartbeat, which checks view access every time; the
 * server re-checks each listener's access on every save, so a person whose
 * share is taken away hears nothing more. DP-5 (AC10): one beat per tab for
 * all its open notes (`notes_live_here_many`), not one per note.
 *
 * Realtime is a LATENCY layer, not the source of truth: a refused or dropped
 * channel degrades to the engine's pulls, never data loss.
 */

import type { RealtimeChannel } from "@supabase/supabase-js";

import { type Db, untypedDb } from "./runtime.db";
import type { NoteLiveChannel, NoteLiveJoin } from "./runtime.types";

type LiveClient = Pick<Db, "rpc" | "channel" | "removeChannel">;

/** The server forgets a tab after a minute of silence. */
export const HEARTBEAT_MS = 20_000;
/** A note created moments ago may not be saved yet, so "no access" can be a
 * race, not a refusal: re-ask quickly a few times first. */
const EARLY_ATTEMPTS = 5;
const EARLY_RETRY_MS = 1500;
/** A call still out after this long is given up, so it never holds the next. */
const CALL_TIMEOUT_MS = 10_000;
/** A server without the batch: one `notes_live_here` per note, as before. */
const NO_BATCH = new Set(["PGRST202", "42883"]);

type Listener = {
  noteId: string;
  onChanged(): void;
  onViewers(userIds: string[]): void;
  /** The beat let this note in after it wasn't (the first time too). */
  onLetIn(): void;
  /** Per join: the same note opened again catches up on its own first answer. */
  letIn?: boolean;
  onRejoin(): void;
};

type Opts = { earlyRetryMs: number; heartbeatMs: number; sessionId: string };
/** A note in the beat: how many joins hold it, and how the server last answered. */
type Beating = { refs: number; accepted: boolean; answers: number; sent: boolean };

/** One topic and one beat per person per client, shared by every open note. */
type Personal = {
  channel: RealtimeChannel;
  listeners: Set<Listener>;
  notes: Map<string, Beating>;
  opts: Opts;
  beat(): void;
  bye(noteId: string): void;
};
const personal = new WeakMap<LiveClient, Map<string, Personal>>();

export function liveTopic(userId: string): string {
  return `notes-live:${userId}`;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** The call's answer, or a rejection once it has been out too long (a fetch
 * left hanging by a sleep or a network change). */
function inTime<T>(call: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(new Error("notes-live: timed out")), CALL_TIMEOUT_MS);
    call.then(resolve, reject).finally(() => clearTimeout(late));
  });
}

/** The beat for every open note of this person on this client. */
function beater(client: LiveClient, made: Omit<Personal, "beat" | "bye">) {
  const { notes, opts } = made;
  let batch = true;
  let queued = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  // One call at a time, in order: a goodbye never overtakes the beat before
  // it, and a note reopened at once says it's here after its goodbye (the tab
  // keeps one session for every note).
  let chain: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = chain.then(() => inTime(fn()));
    chain = next.catch(() => {});
    return next;
  };

  /** Who views each note (null: refused). */
  async function here(ids: string[], leaving: boolean): Promise<Record<string, unknown>> {
    if (batch) {
      const { data, error } = await untypedDb(client as Db).rpc("notes_live_here_many", {
        p_note_ids: ids,
        p_session_id: opts.sessionId,
        p_leaving: leaving,
      });
      if (!error || !NO_BATCH.has(error.code ?? "")) {
        return data && typeof data === "object" ? (data as Record<string, unknown>) : {};
      }
      batch = false;
    }
    const answers = await Promise.all(
      ids.map((id) =>
        client.rpc("notes_live_here", {
          p_note_id: id,
          p_session_id: opts.sessionId,
          p_leaving: leaving,
        }),
      ),
    );
    return Object.fromEntries(ids.map((id, i) => [id, answers[i]?.data]));
  }

  async function beat() {
    queued = false;
    if (timer) clearTimeout(timer);
    timer = null;
    const ids = [...notes.keys()];
    if (ids.length === 0) return;
    for (const id of ids) notes.get(id)!.sent = true;
    const asked = ids.map((id) => notes.get(id)!);
    const answer = await inTurn(() => here(ids, false)).catch(
      () => ({}) as Record<string, unknown>,
    );
    // A note closed and reopened meanwhile waits for its own beat's answer.
    ids.forEach((id, i) => {
      if (notes.get(id) === asked[i]) heard(id, answer[id]);
    });
    schedule();
  }

  /** One note's answer: its viewers (null: refused) to every join that holds it. */
  function heard(id: string, raw: unknown) {
    const note = notes.get(id);
    if (!note) return;
    const viewers = Array.isArray(raw) ? stringList(raw) : null;
    note.accepted = viewers !== null;
    note.answers += 1;
    for (const l of made.listeners) {
      if (l.noteId !== id) continue;
      l.onViewers(viewers ?? []);
      // Saves made before the server knew we were here were sent to nobody:
      // catch up once we are let in (first time, or after a refusal).
      const letIn = viewers !== null && !l.letIn;
      l.letIn = viewers !== null;
      if (letIn) l.onLetIn();
    }
  }

  /** The next beat: soon while a note is refused early on, else the slow one. */
  function schedule() {
    if (notes.size === 0 || timer || queued) return;
    // A refused note (or one not saved yet) is re-asked quickly at first, then
    // keeps the slow beat, so a share granted later starts working without a reload.
    const early = [...notes.values()].some((n) => !n.accepted && n.answers < EARLY_ATTEMPTS);
    timer = setTimeout(() => void beat(), early ? opts.earlyRetryMs : opts.heartbeatMs);
  }

  return {
    /** Joins in the same turn share one beat. */
    beat() {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        if (queued) void beat();
      });
    },
    bye(noteId: string) {
      // Not said "here" yet: say it now, so the goodbye follows it.
      if (queued && notes.get(noteId)?.sent === false) void beat();
      notes.delete(noteId);
      if (notes.size === 0 && timer) {
        clearTimeout(timer);
        timer = null;
      }
      void inTurn(() => here([noteId], true)).catch(() => {});
    },
  };
}

function acquire(client: LiveClient, userId: string, listener: Listener, opts: Opts): () => void {
  let byUser = personal.get(client);
  if (!byUser) {
    byUser = new Map();
    personal.set(client, byUser);
  }
  const users = byUser;
  let entry = users.get(userId);
  if (!entry) {
    const channel = client.channel(liveTopic(userId), { config: { private: true } });
    const base = {
      channel,
      listeners: new Set<Listener>(),
      notes: new Map<string, Beating>(),
      opts,
    };
    const made: Personal = { ...base, ...beater(client, base) };
    const forNote = (
      payload: unknown,
      run: (l: Listener, body: Record<string, unknown>) => void,
    ) => {
      const body = (payload ?? {}) as Record<string, unknown>;
      for (const l of made.listeners) if (l.noteId === body.noteId) run(l, body);
    };
    channel
      .on("broadcast", { event: "changed" }, (msg) => forNote(msg.payload, (l) => l.onChanged()))
      .on("broadcast", { event: "viewers" }, (msg) =>
        forNote(msg.payload, (l, b) => l.onViewers(stringList(b.viewers))),
      )
      .subscribe((status) => {
        // Anything said before (or while) this topic was joined went to
        // nobody: every join catches up with a pull, and says it's here.
        if (status !== "SUBSCRIBED") return;
        for (const l of made.listeners) l.onRejoin();
        // A fresh start: a note refused so far is re-asked quickly again.
        for (const note of made.notes.values()) note.answers = 0;
        made.beat();
      });

    entry = made;
    users.set(userId, made);
  }
  const held = entry;
  held.listeners.add(listener);
  const note = held.notes.get(listener.noteId);
  if (note) note.refs += 1;
  else held.notes.set(listener.noteId, { refs: 1, accepted: false, answers: 0, sent: false });
  held.beat();
  return () => {
    held.listeners.delete(listener);
    const beating = held.notes.get(listener.noteId);
    if (beating && --beating.refs === 0) held.bye(listener.noteId);
    if (held.listeners.size > 0) return;
    users.delete(userId);
    void client.removeChannel(held.channel);
  };
}

export function joinNoteLive(
  client: LiveClient,
  { noteId, selfUserId, onPull, onViewers }: NoteLiveJoin,
  {
    earlyRetryMs = EARLY_RETRY_MS,
    heartbeatMs = HEARTBEAT_MS,
    sessionId = crypto.randomUUID(),
  }: { earlyRetryMs?: number; heartbeatMs?: number; sessionId?: string } = {},
): NoteLiveChannel {
  let closed = false;
  // The first join's session and timings are the beat's (one beat per tab).
  const release = acquire(
    client,
    selfUserId,
    {
      noteId,
      onChanged() {
        if (!closed) onPull();
      },
      onViewers(ids) {
        if (!closed) onViewers(ids);
      },
      onLetIn() {
        if (!closed) onPull();
      },
      onRejoin() {
        if (!closed) onPull();
      },
    },
    { earlyRetryMs, heartbeatMs, sessionId },
  );

  return {
    close() {
      if (closed) return;
      closed = true;
      release();
    },
  };
}

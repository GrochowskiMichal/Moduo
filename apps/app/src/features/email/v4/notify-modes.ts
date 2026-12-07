// Notifications per account (specs/mail-v4.md §14, §15, AC64): All, People, Priority
// people or None for each account, and the Dock (and Windows taskbar) badge follows
// each account's mode. Kept per signed-in person on this computer (person-key.ts), as
// the accounts themselves are this computer's. Loaded only with Mail v4 on: the app's
// mail controller takes the policy through `setPolicy` (MailEngineProvider).

import { useSyncExternalStore } from "react";

import { mailViewKey } from "@/lib/runtime.types";
import type {
  MailAccount,
  MailCounts,
  MailEngine,
  MailThreadRow,
} from "@/lib/runtime.types.mail-engine";

import type { MailController, MailNotifyPolicy } from "../engine/controller";
import type { MailStore } from "../store/mail-store";
import { readPerson, writePerson } from "./person-key";

export const MAIL_NOTIFY_MODES = ["all", "people", "priority", "none"] as const;
export type MailNotifyMode = (typeof MAIL_NOTIFY_MODES)[number];
export type MailNotifyModes = Readonly<Record<string, MailNotifyMode>>;

/**
 * An account nobody set: Priority people, the quiet default (call 132 b), but only where
 * the engine counts Priority people's mail (`MailCounts.priorityByAccount`). Without that
 * count such an account would badge nothing, so it stays People. A mode someone chose is
 * kept as chosen.
 */
export function defaultNotifyMode(priorityCounted: boolean): MailNotifyMode {
  return priorityCounted ? "priority" : "people";
}

/** The engine counts Priority people's unread mail, per account. */
export const countsPriority = (counts: MailCounts | null | undefined): boolean =>
  counts?.priorityByAccount != null;

export const NOTIFY_MODE_LABEL: Record<MailNotifyMode, string> = {
  all: "All",
  people: "People",
  priority: "Priority people",
  none: "None",
};

const KEY = "moduo:mail:notify-modes";

function clean(raw: unknown): MailNotifyModes {
  const out: Record<string, MailNotifyMode> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [id, mode] of Object.entries(raw as Record<string, unknown>)) {
    if ((MAIL_NOTIFY_MODES as readonly unknown[]).includes(mode)) out[id] = mode as MailNotifyMode;
  }
  return out;
}

const cache = new Map<string, MailNotifyModes>();
const listeners = new Set<() => void>();
const NONE: MailNotifyModes = {};

export function readNotifyModes(userId: string | null): MailNotifyModes {
  if (!userId) return NONE;
  let got = cache.get(userId);
  if (!got) {
    got = clean(readPerson(KEY, userId));
    cache.set(userId, got);
  }
  return got;
}

export function notifyModeFor(
  modes: MailNotifyModes,
  accountId: string,
  priorityCounted = false,
): MailNotifyMode {
  return modes[accountId] ?? defaultNotifyMode(priorityCounted);
}

export function setNotifyMode(userId: string | null, accountId: string, mode: MailNotifyMode) {
  if (!userId) return;
  const next = { ...readNotifyModes(userId), [accountId]: mode };
  cache.set(userId, next);
  writePerson(KEY, userId, next);
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useNotifyModes(userId: string | null): MailNotifyModes {
  const get = () => readNotifyModes(userId);
  return useSyncExternalStore(subscribe, get, get);
}

/** Forgets the session's copies (tests). */
export function resetNotifyModesForTest(): void {
  cache.clear();
}

/** One account's share of the badge for its mode. */
function countFor(
  counts: MailCounts,
  account: string,
  inboxId: string | undefined,
  mode: MailNotifyMode,
): number {
  if (mode === "none") return 0;
  if (mode === "priority") return counts.priorityByAccount?.[account] ?? 0;
  if (!inboxId) return 0;
  const box = { kind: "mailbox", mailboxId: inboxId } as const;
  const key = mode === "all" ? mailViewKey(box) : mailViewKey(box, { kind: "personal" });
  return counts.byViewKey[key] ?? 0;
}

/** New mail that the account's mode lets through. */
export function notifiesFor(row: MailThreadRow, mode: MailNotifyMode): boolean {
  if (!row.unread || row.muted || row.snoozedUntilMs !== null) return false;
  if (mode === "all") return true;
  if (mode === "people") return row.tab === "personal";
  return mode === "priority" && row.priority;
}

/** A held row (New senders) that the account's badge would otherwise count. */
function heldCounts(row: MailThreadRow, mode: MailNotifyMode): boolean {
  if (!row.unread || row.snoozedUntilMs !== null || mode === "none") return false;
  if (mode === "priority") return row.priority;
  return mode === "all" || row.tab === "personal";
}

/**
 * The policy for these accounts: `inboxIds` maps each account to its Inbox mailbox.
 * `held` are the conversations the Screener holds in New senders (S22): the engine's
 * counts include them, so the badge takes them out. `priorityCounted` says whether the
 * engine counts Priority people (the default for an account nobody set, call 132 b); the
 * badge reads it from the counts it is given.
 */
export function notifyPolicy(
  accounts: readonly Pick<MailAccount, "id">[],
  inboxIds: Readonly<Record<string, string>>,
  modes: MailNotifyModes,
  held: readonly MailThreadRow[] = [],
  priorityCounted: () => boolean = () => false,
): MailNotifyPolicy {
  return {
    badge(counts) {
      if (!counts) return 0;
      let total = 0;
      const counted = countsPriority(counts);
      for (const a of accounts) {
        const mode = notifyModeFor(modes, a.id, counted);
        const own = countFor(counts, a.id, inboxIds[a.id], mode);
        const out = held.filter((r) => r.accountId === a.id && heldCounts(r, mode)).length;
        total += Math.max(0, own - out);
      }
      return total;
    },
    notify: (row) => notifiesFor(row, notifyModeFor(modes, row.accountId, priorityCounted())),
  };
}

const NEW_SENDERS = { kind: "new_senders" } as const;
/** New senders read for the badge, at most. */
const HELD_READ = 500;
/** A new-mail check re-reads New senders when its copy is older than this. */
const HELD_FRESH_MS = 1000;

/**
 * Keeps the controller on the person's modes: re-made when a mode or the accounts
 * change. Returns the stop, which hands the controller back to the behavior's rules.
 */
export function followNotifyModes(a: {
  userId: string;
  engine: Pick<MailEngine, "listMailboxes" | "listThreads">;
  store: MailStore;
  controller: Pick<MailController, "setPolicy"> | null;
}): () => void {
  const { userId, engine, store, controller } = a;
  let stopped = false;
  let accounts = store.getState().accounts;
  const inboxIds: Record<string, string> = {};
  /** What the Screener holds in New senders (none while it is off). */
  let held: readonly MailThreadRow[] = [];
  let heldAt = 0;
  const screening = () => store.getState().behavior.screener;
  const readHeld = async (): Promise<readonly MailThreadRow[]> => {
    if (!screening()) return [];
    const page = await engine
      .listThreads({ view: NEW_SENDERS, limit: HELD_READ })
      .catch(() => null);
    return page?.rows ?? held;
  };
  const apply = () => {
    if (stopped || !controller) return;
    const policy = notifyPolicy(accounts, inboxIds, readNotifyModes(userId), held, () =>
      countsPriority(store.getState().counts),
    );
    controller.setPolicy({
      badge: policy.badge,
      // New mail the Screener holds waits in New senders, unannounced (S22).
      notify: async (row) => {
        if (!policy.notify(row)) return false;
        if (!screening()) return true;
        // One read serves a burst (its rows are checked one after another).
        if (Date.now() - heldAt > HELD_FRESH_MS) {
          held = await readHeld();
          heldAt = Date.now();
        }
        return !held.some((h) => h.threadId === row.threadId);
      },
    });
  };
  const refreshHeld = async () => {
    held = await readHeld();
    apply();
  };
  const readInboxes = async () => {
    for (const acc of accounts) {
      if (inboxIds[acc.id]) continue;
      const boxes = await engine.listMailboxes(acc.id).catch(() => []);
      const inbox = boxes.find((b) => b.role === "inbox");
      if (inbox) inboxIds[acc.id] = inbox.id;
    }
    apply();
  };
  // Applied once each account's Inbox is known, so the badge never reads 0 first.
  void readHeld().then((rows) => {
    held = rows;
    return readInboxes();
  });
  let version = store.getState().threadsVersion;
  let screen = screening();
  const offStore = store.subscribe(() => {
    const s = store.getState();
    // Mail moved (an Allow, a Block, new mail) or the Screener flipped: re-read what it holds.
    if (s.threadsVersion !== version || s.behavior.screener !== screen) {
      version = s.threadsVersion;
      screen = s.behavior.screener;
      heldAt = 0;
      void refreshHeld();
    }
    if (s.accounts === accounts) return;
    accounts = s.accounts;
    void readInboxes();
  });
  const offModes = subscribe(apply);
  return () => {
    stopped = true;
    offStore();
    offModes();
    controller?.setPolicy(null);
  };
}

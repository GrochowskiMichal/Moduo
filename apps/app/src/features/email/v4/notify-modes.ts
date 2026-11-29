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

/** An account nobody set: People, as #settings-mail draws the first account. */
export const DEFAULT_NOTIFY_MODE: MailNotifyMode = "people";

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

export function notifyModeFor(modes: MailNotifyModes, accountId: string): MailNotifyMode {
  return modes[accountId] ?? DEFAULT_NOTIFY_MODE;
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

/** The policy for these accounts: `inboxIds` maps each account to its Inbox mailbox. */
export function notifyPolicy(
  accounts: readonly Pick<MailAccount, "id">[],
  inboxIds: Readonly<Record<string, string>>,
  modes: MailNotifyModes,
): MailNotifyPolicy {
  return {
    badge(counts) {
      if (!counts) return 0;
      let total = 0;
      for (const a of accounts)
        total += countFor(counts, a.id, inboxIds[a.id], notifyModeFor(modes, a.id));
      return total;
    },
    notify: (row) => notifiesFor(row, notifyModeFor(modes, row.accountId)),
  };
}

/**
 * Keeps the controller on the person's modes: re-made when a mode or the accounts
 * change. Returns the stop, which hands the controller back to the behavior's rules.
 */
export function followNotifyModes(a: {
  userId: string;
  engine: Pick<MailEngine, "listMailboxes">;
  store: MailStore;
  controller: Pick<MailController, "setPolicy"> | null;
}): () => void {
  const { userId, engine, store, controller } = a;
  let stopped = false;
  let accounts = store.getState().accounts;
  const inboxIds: Record<string, string> = {};
  const apply = () => {
    if (!stopped) controller?.setPolicy(notifyPolicy(accounts, inboxIds, readNotifyModes(userId)));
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
  void readInboxes();
  const offStore = store.subscribe(() => {
    const next = store.getState().accounts;
    if (next === accounts) return;
    accounts = next;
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

// HW-18 — what Home's Inbox widget reads from the desktop mail engine, in one
// go: the accounts, the true counts and the three places the tile draws
// (the unified Inbox, Snoozed, Follow-ups). Home's data context calls it
// (`dashboard-data-context.tsx`, source "mail-home"); a widget never reads
// the mail store itself. On the web there is no engine: the web state.

import type {
  MailAccount,
  MailCounts,
  MailEngine,
  MailThreadRow,
} from "@/lib/runtime.types.mail-engine";

import type { MailStore } from "./store/mail-store";

/** What the data context reads from the engine for Home (nothing when on the web). */
export type MailHomeSnapshot = {
  /** No engine on this platform (Moduo on the web): "Mail lives on your Mac". */
  web: boolean;
  accounts: readonly MailAccount[];
  counts: MailCounts | null;
  /** The unified Inbox, newest first (read rows are skipped here). */
  inbox: readonly MailThreadRow[];
  /** The Snoozed place. */
  snoozed: readonly MailThreadRow[];
  /** The Follow-ups place. */
  followups: readonly MailThreadRow[];
};

export const EMPTY_MAIL_HOME: MailHomeSnapshot = {
  web: false,
  accounts: [],
  counts: null,
  inbox: [],
  snoozed: [],
  followups: [],
};

/** Rows read per place: far more than the largest tile draws; the counts stay true. */
export const MAIL_HOME_ROWS = 200;

async function rows(
  engine: MailEngine,
  view: Parameters<MailEngine["listThreads"]>[0]["view"],
): Promise<MailThreadRow[]> {
  return (await engine.listThreads({ view, limit: MAIL_HOME_ROWS })).rows;
}

export async function readMailHome(
  engine: MailEngine | null,
  web: boolean,
): Promise<MailHomeSnapshot> {
  if (web) return { ...EMPTY_MAIL_HOME, web: true };
  if (!engine) return EMPTY_MAIL_HOME;
  const [accounts, counts, inbox, snoozed, followups] = await Promise.all([
    engine.listAccounts(),
    engine.counts(),
    rows(engine, { kind: "unified", role: "inbox" }),
    rows(engine, { kind: "snoozed" }),
    rows(engine, { kind: "followups" }),
  ]);
  return { web: false, accounts, counts, inbox, snoozed, followups };
}

/** The engine once Mail's provider has bound it (at once when it already has). */
function boundEngine(store: MailStore): Promise<MailEngine> {
  const now = store.getState().engine;
  if (now) return Promise.resolve(now);
  return new Promise((resolve) => {
    const stop = store.subscribe(() => {
      const engine = store.getState().engine;
      if (!engine) return;
      stop();
      resolve(engine);
    });
  });
}

/** Home's read: the web state at once, else waits for the engine, then reads it. */
export async function readMailHomeFrom(store: MailStore, web: boolean): Promise<MailHomeSnapshot> {
  if (web) return readMailHome(null, true);
  return readMailHome(await boundEngine(store), false);
}

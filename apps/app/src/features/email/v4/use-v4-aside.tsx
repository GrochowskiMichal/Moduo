// Set aside's reply boxes, on the page's compose session (specs/mail-v4.md §7, MV4-6).
// The selected card's box is the v4 composer on its reply: the saved draft when there
// is one, else a new reply. Leaving a card closes its reply; a reply left as it opened
// saves nothing (no empty drafts while you walk the cards with j, and a failed draft
// keeps its reason). The other cards show their saved draft (and a failed send's
// banner with Retry) read from the compose port. Idle while v4 is off or elsewhere.

import { type ReactNode, useEffect, useReducer, useRef, useState } from "react";

import type { MailComposeEngine, MailDraftRow } from "@/lib/runtime.types.mail-compose";
import type { MailAccount, MailEngine, MailView } from "@/lib/runtime.types.mail-engine";

import type { ComposeOpenSpec, ComposeSession } from "../compose/session";
import type { MailKeyId } from "../keys";
import type { V4AsideHandle } from "./mail-composer-v4";
import { v4SendFailure } from "./send-failed-banner";
import type { V4AsideCard } from "./set-aside-page";

/** The card's newest saved draft, read from the port (the drafts map as a fallback). */
async function savedDraft(
  port: MailComposeEngine | null,
  threadId: string,
  known: ReadonlyMap<string, MailDraftRow>,
): Promise<MailDraftRow | null> {
  if (!port) return known.get(threadId) ?? null;
  const rows = await port.listDrafts().catch(() => null);
  if (!rows) return known.get(threadId) ?? null;
  return rows.find((d) => d.threadId === threadId) ?? null;
}

/** What Set aside's page (the shell's centre) asks of the page. */
export type V4AsideSlot = {
  /** The selected card's reply box while its reply is open, else null. */
  composer(threadId: string): ReactNode | null;
  /** Opens the card's reply; `focus` puts the caret in its box. */
  open(threadId: string, focus: boolean): void;
  /** No card is selected: the open reply closes (saved only if written in). */
  leave(): void;
  /** Send & next on the open reply (nothing written: the caret goes into the box);
   *  answers whether it went. */
  sendNext(): Promise<boolean>;
  /** The caret into the open reply's box (Enter, r, a click). */
  focusBox(): void;
  /** What a card's closed box shows: its saved reply and a failed send. */
  draftFor(row: { threadId: string; accountId: string }): V4AsideCard["draft"];
  /** The first card: the right panel follows it while none is selected. */
  first: string | null;
};

const SET_ASIDE = { kind: "set_aside" } as const;

/** Set aside's page shows: Mail v4 on, the place open, an engine with the verb. */
export const onAsidePage = (v4: boolean, view: MailView | null, engine: MailEngine | null) =>
  v4 && view?.kind === "set_aside" && !!engine?.setAside;

/** The thread the right panel follows: the open one, else Set aside's first card. */
export const asidePanelThread = (current: string | null, slot: V4AsideSlot | null) =>
  current ?? slot?.first ?? null;

/** Esc in a card's reply box: the keyboard goes back to the card (j, e, s work again). */
export const focusAsideCard = () =>
  document.querySelector<HTMLElement>("[data-aside-card][data-current]")?.focus();

/** ⇧S anywhere (on Set aside's page: back to the Inbox) and r on that page (the caret into
 *  the card's box); true when handled. */
export function v4AsideKey(
  intent: MailKeyId,
  threadIds: string[],
  o: {
    v4: boolean;
    engine: MailEngine | null;
    slot: V4AsideSlot | null;
    act: (kind: "set_aside" | "unset_aside", ids: string[]) => void;
  },
): boolean {
  if (intent === "email.set-aside") {
    if (o.v4 && o.engine?.setAside) o.act(o.slot ? "unset_aside" : "set_aside", threadIds);
    return true;
  }
  if (intent !== "email.reply" || !o.slot) return false;
  o.slot.focusBox();
  return true;
}

export function useV4Aside(a: {
  /** Mail v4 on, on Set aside's page, with an engine that has it. */
  enabled: boolean;
  session: ComposeSession | null;
  port: MailComposeEngine | null;
  engine: MailEngine | null;
  accounts: readonly MailAccount[];
  version: number;
  refreshKey: string;
  composer: (threadId: string) => ReactNode | null;
  handle: { current: V4AsideHandle | null };
  replySpec: (threadId: string) => Promise<ComposeOpenSpec | null>;
  draftSpec: (draft: MailDraftRow) => ComposeOpenSpec;
  retry: (draft: MailDraftRow) => void;
}): V4AsideSlot | null {
  const { enabled, port, engine, version, refreshKey } = a;
  const [drafts, setDrafts] = useState<ReadonlyMap<string, MailDraftRow>>(() => new Map());
  const [saved, bump] = useReducer((n: number) => n + 1, 0);
  const [first, setFirst] = useState<string | null>(null);
  const live = useRef(a);
  const draftsRef = useRef(drafts);
  useEffect(() => {
    live.current = a;
    draftsRef.current = drafts;
  });
  // The compose this page opened (so a new email opened meanwhile is never taken over),
  // the card it's on, and the card whose reply was just sent (it doesn't reopen).
  const opened = useRef<string | null>(null);
  const card = useRef<string | null>(null);
  const sentFrom = useRef<string | null>(null);
  const opening = useRef(false);
  const seq = useRef(0);

  useEffect(() => {
    if (!enabled || !port) return;
    let gone = false;
    void port.listDrafts().then(
      (rows) => {
        if (gone) return;
        const byThread = new Map<string, MailDraftRow>();
        for (const d of rows)
          if (d.threadId && !byThread.has(d.threadId)) byThread.set(d.threadId, d);
        setDrafts(byThread);
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [enabled, port, refreshKey, saved]);

  useEffect(() => {
    if (!enabled || !engine?.setAside) return;
    let gone = false;
    void engine.listThreads({ view: SET_ASIDE, limit: 1 }).then(
      (page) => !gone && setFirst(page.rows[0]?.threadId ?? null),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [enabled, engine, version]);

  /** Closes the reply this page opened (the session saves it only after a change). */
  const leaveNow = async () => {
    const session = live.current.session;
    const mine = opened.current;
    opened.current = null;
    card.current = null;
    const cur = session?.active;
    if (!session || !mine || !cur || cur.key !== mine) return;
    await session.close({ keepDraft: true });
    bump();
  };

  const open = async (threadId: string, focus: boolean) => {
    opening.current = true;
    try {
      await openCard(threadId, focus);
    } finally {
      opening.current = false;
    }
  };
  const openCard = async (threadId: string, focus: boolean) => {
    const my = ++seq.current;
    const session = live.current.session;
    if (!session) return;
    sentFrom.current = null;
    // Already open on this card (Undo send reopened it): it's this page's now.
    if (session.active?.threadId === threadId) {
      opened.current = session.active.key;
      card.current = threadId;
      if (focus) live.current.handle.current?.focus();
      return;
    }
    await leaveNow();
    if (my !== seq.current) return;
    card.current = threadId;
    // The card's draft as saved now (a reply just left may still be saving).
    await session.flush();
    const before = session.active?.key ?? null;
    const draft = await savedDraft(live.current.port, threadId, draftsRef.current);
    const spec = draft ? live.current.draftSpec(draft) : await live.current.replySpec(threadId);
    const now = session.active;
    // Another card was picked meanwhile, a new email holds the centre, or a compose opened
    // during this open (Undo send's): it stays.
    if (!spec || my !== seq.current || (now && (!now.threadId || now.key !== before))) return;
    const state = await session.open({ ...spec, quiet: !focus, saveOnlyIfChanged: true });
    if (my === seq.current) opened.current = state.key;
  };
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });

  // Something else closed the card's reply (a new email, Reply all or Forward, a send's
  // Undo elsewhere): the selected card gets its box back, unless it was just sent.
  const session = a.session;
  useEffect(() => {
    if (!enabled || !session) return;
    const off = session.subscribe(() => {
      const at = card.current;
      if (session.active || !at || opening.current || sentFrom.current === at) return;
      opened.current = null;
      void openRef.current(at, false);
    });
    return () => {
      off();
    };
  }, [enabled, session]);

  if (!enabled) return null;
  return {
    composer: a.composer,
    open: (threadId, focus) => void open(threadId, focus),
    leave: () => {
      seq.current++;
      void leaveNow();
    },
    sendNext: async () => {
      const handle = live.current.handle.current;
      if (!handle) return false;
      sentFrom.current = card.current;
      const ok = await handle.sendNext();
      if (!ok) sentFrom.current = null;
      return ok;
    },
    focusBox: () => a.handle.current?.focus(),
    draftFor: (row) => {
      const d = drafts.get(row.threadId);
      if (!d) return null;
      const provider = a.accounts.find((x) => x.id === row.accountId)?.provider ?? null;
      const files = d.doc.attachments.filter((x) => !x.contentId);
      return {
        text: d.doc.text.trim(),
        failure: d.doc.lastError ? v4SendFailure(d.doc.lastError, files, provider) : null,
        onRetry: () => live.current.retry(d),
      };
    },
    first,
  };
}

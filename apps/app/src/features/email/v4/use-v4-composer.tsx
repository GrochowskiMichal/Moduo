// Where Mail v4's composer renders (specs/mail-v4.md §4–§5): a reply under its
// conversation (the reader's last child, so its Send row sticks to the reader's
// bottom), a new email or a forward in the centre titled "New email" with Back, and a
// popped-out draft in its own window. The popped-out draft has its own compose
// session, so `r` on another email starts a second draft instead of swallowing it.
// Idle (renders nothing) while v4 is off.

import { ChevronLeft } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import type { MailComposeEngine } from "@/lib/runtime.types.mail-compose";
import type { MailAccount, MailEngine } from "@/lib/runtime.types.mail-engine";

import type { MailAlias } from "../compose/aliases";
import type { Person, RecipientGroup, SuggestPeople } from "../compose/recipient-field";
import { composePlacement, type ComposeSession, type ComposeState } from "../compose/session";
import type { MailSnippet } from "../compose/snippets";
import { fromAccounts } from "../ui/use-composer-slot";
import type { BookingLink } from "./composer-editor";
import { MailComposerV4, type V4AsideHandle, type V4ComposerMode } from "./mail-composer-v4";
import { V4PoppedDraftWindow } from "./popped-draft";
import type { V4Template } from "./templates";

const NO_SESSION = () => () => {};
const NONE = () => null;

function useActive(session: ComposeSession | null): ComposeState | null {
  return useSyncExternalStore(
    session?.subscribe ?? NO_SESSION,
    session ? () => session.active : NONE,
  );
}

/** The account's send limit for a session's compose. */
function useLimit(port: MailComposeEngine | null, accountId: string | null) {
  const [got, setGot] = useState<{ id: string; bytes: number } | null>(null);
  useEffect(() => {
    if (!port || !accountId) return;
    let gone = false;
    void port.sizeLimit(accountId).then(
      (bytes) => !gone && setGot({ id: accountId, bytes }),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [port, accountId]);
  return got && got.id === accountId ? got.bytes : null;
}

export type UseV4ComposerArgs = {
  enabled: boolean;
  session: ComposeSession | null;
  popSession: ComposeSession | null;
  port: MailComposeEngine | null;
  engine: MailEngine | null;
  accounts: readonly MailAccount[];
  aliases?: MailAlias[];
  snippets?: MailSnippet[];
  templates: readonly V4Template[];
  contacts: Person[];
  suggestPeople?: SuggestPeople;
  groups: readonly RecipientGroup[];
  loadBookingLinks?: () => Promise<BookingLink[]>;
  onOpenCalendar?: () => void;
  spellCheck: boolean;
  now: () => number;
  /** "‹ Inbox": where Back from a new email goes. */
  backLabel: string;
  /** The put-back draft's conversation opens again (Full opens it in place). */
  openThread: (threadId: string) => void;
  /** The conversation the reader shows: Esc closes only a reply you can see. */
  visibleThread: string | null;
  /** Set aside's open reply box (MV4-6): its Send & next, and Esc back to the card. */
  asideRef?: { current: V4AsideHandle | null };
  onAsideEscape?: () => void;
};

export function useV4Composer(a: UseV4ComposerArgs): {
  column: ReactNode | null;
  inline: (threadId: string | null) => ReactNode | null;
  /** A Set aside card's reply box, while that conversation's reply is open (MV4-6). */
  aside: (threadId: string) => ReactNode | null;
  popped: ReactNode | null;
  /** Esc after the selection: closes the composer, keeping the draft. */
  close: () => boolean;
} {
  const { session, popSession, port, engine } = a;
  const active = useActive(a.enabled ? session : null);
  const popped = useActive(a.enabled ? popSession : null);

  // The server has a draft once the engine reports its uid (AC10), in either window.
  useEffect(() => {
    if (!engine || !popSession || !a.enabled) return;
    return engine.subscribe((e) => {
      if (e.kind === "draft_changed" && e.serverUid != null) popSession.markUploaded(e.draftId);
    });
  }, [engine, popSession, a.enabled]);

  const accounts = useMemo(() => fromAccounts(a.accounts), [a.accounts]);
  const mainLimit = useLimit(port, active?.accountId ?? null);
  const popLimit = useLimit(port, popped?.accountId ?? null);

  const popOut = async () => {
    if (!session || !popSession) return;
    const state = await session.release();
    if (state) await popSession.adopt(state);
  };
  const putBack = async () => {
    if (!session || !popSession) return;
    const state = await popSession.release();
    if (!state) return;
    await session.adopt(state);
    if (state.threadId) a.openThread(state.threadId);
  };

  const element = (
    s: ComposeSession,
    state: ComposeState,
    mode: V4ComposerMode,
    limit: number | null,
  ) => {
    const account = a.accounts.find((x) => x.id === state.accountId);
    return (
      <MailComposerV4
        session={s}
        mode={mode}
        port={port}
        aliases={a.aliases ?? []}
        accounts={accounts}
        snippets={a.snippets ?? []}
        templates={a.templates}
        contacts={a.contacts}
        suggestPeople={a.suggestPeople}
        groups={a.groups}
        loadBookingLinks={a.loadBookingLinks}
        onOpenCalendar={a.onOpenCalendar}
        sizeLimit={limit ? { bytes: limit, provider: account?.provider ?? null } : null}
        provider={account?.provider ?? null}
        offline={account?.syncState === "offline"}
        spellCheck={a.spellCheck}
        now={a.now}
        onPopOut={mode === "popped" || mode === "aside" ? undefined : () => void popOut()}
        onPutBack={mode === "popped" ? () => void putBack() : undefined}
        asideRef={mode === "aside" ? a.asideRef : undefined}
        onEscape={mode === "aside" ? a.onAsideEscape : undefined}
      />
    );
  };

  const close = () => {
    const open = session?.active;
    if (!a.enabled || !session || !open) return false;
    if (composePlacement(open) === "inline" && open.threadId !== a.visibleThread) return false;
    void session.close({ keepDraft: true });
    return true;
  };

  const none = () => null;
  if (!a.enabled) return { column: null, inline: none, aside: none, popped: null, close };

  const poppedNode =
    popSession && popped ? (
      <V4PoppedDraftWindow
        subject={popped.subject}
        onClose={() => void popSession.close({ keepDraft: true })}
      >
        {element(popSession, popped, "popped", popLimit)}
      </V4PoppedDraftWindow>
    ) : null;

  if (!session || !active)
    return { column: null, inline: none, aside: none, popped: poppedNode, close };
  const placement = composePlacement(active);
  if (placement === "inline") {
    const node = element(session, active, "inline", mainLimit);
    return {
      column: null,
      inline: (threadId) => (threadId === active.threadId ? node : null),
      aside: (threadId) =>
        threadId === active.threadId ? element(session, active, "aside", mainLimit) : null,
      popped: poppedNode,
      close,
    };
  }
  const column = (
    <div className="flex min-h-0 flex-1 flex-col" data-v4-new-email>
      <div className="flex shrink-0 items-center gap-1 p-(--panel-pad)">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void session.close({ keepDraft: true })}
          className="gap-1.5 px-2 text-muted-foreground"
        >
          <ChevronLeft aria-hidden />
          {a.backLabel}
          <Kbd tone="inherit">Esc</Kbd>
        </Button>
        <h2 className="truncate px-1.5 text-sm font-semibold text-foreground">
          {active.kind === "forward" ? "Forward" : "New email"}
        </h2>
      </div>
      <div className="pane-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-(--measure-thread) px-7 pt-2 pb-10">
          {element(session, active, "column", mainLimit)}
        </div>
      </div>
    </div>
  );
  return { column, inline: none, aside: none, popped: poppedNode, close };
}

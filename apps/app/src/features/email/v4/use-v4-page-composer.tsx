// Mail v4's composer on the page (MV4-4): the composer's three places (under the
// conversation, the centre's New email, the popped-out window), a failed reply that
// reopens under its conversation with the banner (B7), and Send again (#sent).
// Idle while v4 is off.

import { type ReactNode, useMemo } from "react";

import type { MailComposeEngine, MailDraftRow } from "@/lib/runtime.types.mail-compose";
import type { MailAccount, MailEngine } from "@/lib/runtime.types.mail-engine";

import { plainToHtml } from "../compose";
import { personEntry } from "../compose/address-list";
import { type MailAlias, openWithAlias } from "../compose/aliases";
import { FILES_LEFT_OUT, originalFiles } from "../compose/quote";
import type { Person, RecipientGroup, SuggestPeople } from "../compose/recipient-field";
import {
  type ComposeDeps,
  type ComposeOpenSpec,
  type ComposeSession,
  createComposeSession,
} from "../compose/session";
import type { MailSnippet } from "../compose/snippets";
import { useComposeHold } from "../ui/use-compose-session";
import type { BookingLink } from "./composer-editor";
import { useOpenFailedDraft } from "./failed-draft";
import type { V4AsideHandle } from "./mail-composer-v4";
import { useSendAgainHandler } from "./send-again";
import type { V4Template } from "./templates";
import { useV4Composer } from "./use-v4-composer";

/** What the page takes for Mail v4's composer (the route's wiring fills them). */
export type V4ComposeProps = {
  /** Templates (⌘;) from Settings → Mail (14 a). */
  templates?: readonly V4Template[];
  /** Contacts groups a recipient field offers (16 b). */
  groups?: readonly RecipientGroup[];
  /** The person's booking links for `/book` (30 b). */
  loadBookingLinks?: () => Promise<BookingLink[]>;
  /** `/book` with no link offers Open Calendar. */
  onOpenCalendar?: () => void;
};

type Slot = { column: ReactNode | null; inline: (threadId: string | null) => ReactNode | null };

export type UseV4PageComposerArgs = V4ComposeProps & {
  enabled: boolean;
  /** Today's composer slot, used while v4 is off. */
  legacy: Slot;
  session: ComposeSession | null;
  /** The page session's deps: the popped-out draft gets its own session on them (24 a). */
  deps: ComposeDeps | null;
  port: MailComposeEngine | null;
  engine: MailEngine | null;
  accounts: readonly MailAccount[];
  aliases?: MailAlias[];
  snippets?: MailSnippet[];
  contacts: Person[];
  suggestPeople?: SuggestPeople;
  spellCheck: boolean;
  now: () => number;
  /** The shell's open (Full opens the conversation in place). */
  openThread: (threadId: string) => void;
  /** The conversation the reader shows. */
  current: string | null;
  /** Changes when drafts or the Outbox may have changed. */
  refreshKey: string;
  /** How a saved draft opens as a compose. */
  draftSpec: (draft: MailDraftRow) => ComposeOpenSpec;
  /** On Set aside's page (MV4-6): each card shows its own failed send, so a failed reply
   *  doesn't reopen by itself there. */
  onSetAside?: boolean;
  asideRef?: { current: V4AsideHandle | null };
  onAsideEscape?: () => void;
};

const NONE: never[] = [];

export function useV4PageComposer(a: UseV4PageComposerArgs) {
  const { session, engine, accounts, aliases, deps } = a;
  const popSession = useMemo(() => (deps ? createComposeSession(deps) : null), [deps]);
  // A popped-out draft holds a UI bundle reload too (SF-5), on its own token.
  useComposeHold(popSession);
  const v4 = useV4Composer({
    enabled: a.enabled,
    session,
    popSession,
    port: a.port,
    engine,
    accounts,
    aliases,
    snippets: a.snippets,
    templates: a.templates ?? NONE,
    contacts: a.contacts,
    suggestPeople: a.suggestPeople,
    groups: a.groups ?? NONE,
    loadBookingLinks: a.loadBookingLinks,
    onOpenCalendar: a.onOpenCalendar,
    spellCheck: a.spellCheck,
    now: a.now,
    backLabel: "Inbox",
    openThread: a.openThread,
    visibleThread: a.current,
    asideRef: a.asideRef,
    onAsideEscape: a.onAsideEscape,
  });
  useOpenFailedDraft({
    enabled: a.enabled && !a.onSetAside,
    port: a.port,
    session,
    threadId: a.current,
    refreshKey: a.refreshKey,
    open: (draft) => void session?.open({ ...a.draftSpec(draft), quiet: true }),
  });

  /** "Send again" (#sent): a copy of the email you sent opens as a new draft. */
  const sendAgain = async (threadId: string) => {
    if (!session || !engine) return;
    const thread = await engine.getThread(threadId);
    const mine = new Set([
      ...accounts.map((x) => x.address.toLowerCase()),
      ...(aliases ?? []).map((x) => x.address.toLowerCase()),
    ]);
    const sent = thread?.messages.filter((m) => mine.has(m.from.email.toLowerCase())).at(-1);
    const account = accounts.find((x) => x.id === thread?.row.accountId) ?? accounts[0];
    if (!thread || !sent || !account) return;
    const spec: ComposeOpenSpec = {
      kind: "new",
      accountId: account.id,
      threadId: null,
      fromAddr: account.address,
      fromName: account.displayName || null,
      to: sent.to.map(personEntry).join(", "),
      cc: sent.cc.map(personEntry).join(", "),
      // The engine keeps no Bcc on a sent message (MailMessage has none): it can't be copied.
      bcc: "",
      subject: sent.subject || thread.row.subject,
      bodyHtml: sent.html ?? plainToHtml(sent.text ?? ""),
      inReplyTo: null,
      references: [],
      attachments: [],
      fromInbox: false,
      // Its files can't be staged again yet (no port re-stages a message's attachment).
      ...(originalFiles(sent) > 0 ? { notice: FILES_LEFT_OUT } : {}),
    };
    await session.open(openWithAlias(spec, aliases ?? [], [sent.from.email], { atEnd: true }));
  };

  // A Sent row's Send again chip runs this same action (MV4-9).
  useSendAgainHandler(a.enabled, (id) => void sendAgain(id));

  const composer: Slot = a.enabled ? v4 : a.legacy;
  return {
    composer,
    aside: v4.aside,
    popped: v4.popped,
    close: v4.close,
    sendAgain,
    /** The popped-out draft's session: Outbox actions close it too when they take its draft. */
    popSession,
  };
}

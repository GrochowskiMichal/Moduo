// `/email` on the rebuilt engine (MR-16 cutover): the shell (MR-9), the reader
// (MR-10), compose (MR-11) and the connect dialog, all reading the mail store
// the app-chrome `MailEngineProvider` fills. Search is ⌘K (MR-13) and the
// settings live in Settings → Mail (MR-15).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { onCreateNew } from "@/components/app/create-events";
import { onSearchRequest } from "@/components/app/search-events";
import { usePreferencesValue } from "@/lib/preferences";
import { getRuntime } from "@/lib/runtime";
import type { MailDraftRow } from "@/lib/runtime.types.mail-compose";
import type { MailMailbox, MailThreadRow, MailView } from "@/lib/runtime.types.mail-engine";

import { openReferenceFull } from "../../spine/references/open";
import type { MailDropTarget, SpineResult } from "../commands/spine";
import { createMailCommands } from "../commands/triage";
import { openWithAlias } from "../compose/aliases";
import { onBarCompose } from "../compose/bar-compose";
import { draftForThread } from "../compose/drafts";
import { applyMailtoPrefill, drainMailto, type MailtoPrefill } from "../compose/mailto";
import { type ComposeKind } from "../compose/session";
import type { MailKeyId } from "../keys";
import {
  createEventAllowed,
  MailSidePanel,
  type MailSidePanelProps,
  showMailPanel,
  toggleMailPanel,
  useMailPanelFirstView,
  useMailPanelFrame,
} from "../panels/side-panel";
import { MailReader } from "../reader/mail-reader";
import { useThreadLinks } from "../reader/thread-links";
import { onMailSearchPage, openMailSearch } from "../search/open";
import { type MailPanelView, mailStore } from "../store/mail-store";
import { useMailStore } from "../store/use-mail-store";
import type { V4AsideHandle } from "../v4/mail-composer-v4";
import { MoveSlot } from "../v4/move-dialog-v4";
import { useV4Toasts } from "../v4/op-failed-toast";
import { useV4Panel } from "../v4/panel-card";
import { useV4PanelFollow, useWritingTo } from "../v4/panel-follow";
import { SubscriptionsSlot } from "../v4/subscriptions-v4";
import {
  asidePanelThread,
  focusAsideCard,
  onAsidePage,
  useV4Aside,
  v4AsideKey,
} from "../v4/use-v4-aside";
import { useV4Outbox, useV4ScheduledToast } from "../v4/use-v4-outbox";
import { useV4PageComposer } from "../v4/use-v4-page-composer";
import { useV4Reader } from "../v4/use-v4-reader";
import { useSubscriptionUnsubscribe } from "../views/use-subscription-unsubscribe";
import { composeSpec } from "./compose-spec";
import { ConnectSlot, type MailConnectRequest } from "./connect-slot";
import { useSnoozePicker } from "./email-snooze-picker";
import { useMailLabels } from "./mail-labels";
import { errText, runConvert, runGesture } from "./mail-page-gestures";
import {
  COMPOSE_INTENTS,
  firstRun,
  forThread,
  knownName,
  NO_CONTACTS,
  readSubscriptions,
  selPlaceKey,
  todayView,
  useWhyNames,
} from "./mail-page-helpers";
import type { MailPageProps } from "./mail-page-types";
import { localDate, nextEventSlot } from "./mail-page-wiring";
import { AttachmentsPlace, FailedSends, OutboxPlace, useNotSentThreadIds } from "./mail-places";
import { MailShell, type MailShellApi } from "./mail-shell";
import { makeTasks } from "./make-tasks";
import { useUndoSendToast } from "./undo-send-toast";
import { draftOpenSpec, useComposeExtras } from "./use-compose-extras";
import { useComposeSession } from "./use-compose-session";
import { useComposerSlot } from "./use-composer-slot";
import { useReaderWiring } from "./use-reader-wiring";

export type { MailLinkPickerArgs, MailPageProps } from "./mail-page-types";

export function MailPage({
  store = mailStore,
  compose,
  initialThreadId = null,
  onConsumeThreadDeepLink,
  spine = null,
  todayTasks = [],
  todayEvents = [],
  readerEvents,
  renderLinkPicker,
  aliases,
  snippets,
  customTabs,
  rules,
  priorityPeople,
  syncAccount,
  contacts = NO_CONTACTS,
  onAddContact,
  whoFor,
  contactDetailFor,
  suggestProjectFor,
  taskFor,
  onRenameTask,
  loadInvite,
  onRsvp,
  now = Date.now,
  v4 = false,
  completeTask,
  ...v4Compose
}: MailPageProps) {
  const engine = useMailStore((s) => s.engine, store);
  const behavior = useMailStore((s) => s.behavior, store);
  const accounts = useMailStore((s) => s.accounts, store);
  const version = useMailStore((s) => s.threadsVersion, store);
  const panelOpen = useMailStore((s) => s.panel !== null, store);
  const commands = useMemo(() => createMailCommands(store), [store]);
  const shell = useRef<MailShellApi | null>(null);
  const [connect, setConnect] = useState<MailConnectRequest | null>(null);
  // Through the shell so the list advances like Done (AC14).
  const snooze = useSnoozePicker(now, (ids, untilMs) => {
    void shell.current?.act("snooze", ids, { untilMs });
  });
  const [move, setMove] = useState<{ ids: string[]; boxes: MailMailbox[] } | null>(null);
  const [linkFor, setLinkFor] = useState<MailThreadRow | null>(null);
  const [current, setCurrent] = useState<string | null>(initialThreadId);
  // What the right panel follows with nothing open (call 159).
  const follow = useV4PanelFollow(setCurrent);
  const [subs, setSubs] = useState<MailThreadRow[] | null>(null);
  const [files, setFiles] = useState(false);
  const [view, setView] = useState<MailView | null>(null);
  // The task `t` just made: its title opens editable in the Task view.
  const [editTitleFor, setEditTitleFor] = useState<string | null>(null);

  useEffect(() => {
    if (initialThreadId) onConsumeThreadDeepLink?.();
  }, [initialThreadId, onConsumeThreadDeepLink]);

  const names = useRef<(email: string) => string | null>(() => null);
  const undoSend = useUndoSendToast({
    now,
    nameFor: (email) => names.current(email),
    v4,
    // Offline, a send waits in the Outbox: the toast says so instead of counting down (W16).
    offline: (accountId) => accounts.find((a) => a.id === accountId)?.syncState === "offline",
  });
  // v4's Send later says when it goes, with Undo (MV4-7).
  const scheduled = useV4ScheduledToast(v4, now, undoSend.track);
  const { port, session, deps } = useComposeSession(
    compose,
    store,
    shell,
    engine,
    undoSend.sent,
    scheduled,
  );
  const extras = useComposeExtras({ port, session, engine, accounts });
  const legacyComposer = useComposerSlot({
    session,
    port,
    engine,
    accounts,
    extras,
    aliases,
    snippets,
    contacts,
    spellCheck: behavior.spellCheck,
    now,
  });
  names.current = (email) =>
    knownName(email, [contacts, current ? shell.current?.row(current)?.senders : undefined]);
  const placeKey = useMailStore(selPlaceKey, store);
  // Set aside's page (MV4-6): its selected card's reply box is the v4 composer.
  const asideHandle = useRef<V4AsideHandle | null>(null);
  const onAside = onAsidePage(v4, view, engine);
  const notSent = useNotSentThreadIds(port, placeKey);
  // Mail v4's composer (MV4-4); with v4 off, today's.
  const v4c = useV4PageComposer({
    ...v4Compose,
    enabled: v4,
    legacy: legacyComposer,
    session,
    deps,
    port,
    engine,
    accounts,
    aliases,
    snippets,
    contacts,
    suggestPeople: extras.suggestPeople,
    spellCheck: behavior.spellCheck,
    now,
    openThread: (threadId) => shell.current?.open(threadId),
    current,
    refreshKey: placeKey,
    draftSpec: draftOpenSpec,
    onSetAside: onAside,
    asideRef: asideHandle,
    onAsideEscape: focusAsideCard,
  });
  const composer = v4c.composer;
  // A New email's first To person shows in Contact (call 159).
  const writingTo = useWritingTo(session, composer.column);

  /** Reopens a saved draft (Fix and send, Outbox Edit; AC11); a reply opens under its thread. */
  const openDraft = (draft: MailDraftRow) => {
    if (draft.threadId) shell.current?.open(draft.threadId);
    void session?.open(draftOpenSpec(draft));
  };
  /** A draft an Outbox action takes: a compose still holding it closes unsaved (W3). */
  const takeDraft = async (draftId: string | null | undefined) => {
    if (!draftId) return;
    await Promise.all([session?.taken(draftId), v4c.popSession?.taken(draftId)]);
  };
  /** Sends a failed draft again, optionally without one file (AC19). */
  const resend = async (draft: MailDraftRow, without?: string) => {
    if (!port) return;
    try {
      await takeDraft(draft.id);
      const attachments = without
        ? draft.doc.attachments.filter((a) => a.filename !== without)
        : draft.doc.attachments;
      await port.saveDraft({
        draftId: draft.id,
        accountId: draft.accountId,
        threadId: draft.threadId,
        doc: { ...draft.doc, attachments, lastError: null },
      });
      await port.queueSend({
        draftId: draft.id,
        undoSeconds: store.getState().behavior.undoSendSeconds,
      });
      toast(without ? `Sending without ${without}` : "Sending again");
    } catch (e) {
      toast.error(errText(e, "Couldn't send it. It's still in Drafts."));
    }
  };
  const editOutbox = async (outboxId: string) => {
    if (!port) return;
    const { draftId } = await port.undoSend(outboxId);
    await takeDraft(draftId);
    const draft = draftId ? await port.getDraft(draftId) : null;
    if (draft) openDraft(draft);
  };
  // Mail v4's Outbox (MV4-7): the compose port's sends, failed ones included.
  const outbox = useV4Outbox({
    enabled: v4,
    port,
    session,
    popSession: v4c.popSession,
    refreshKey: placeKey,
    now,
    accounts,
    undoSeconds: () => store.getState().behavior.undoSendSeconds,
    openDraft: (draft) => openDraft(draft),
    showSent: (handle, actions, info) => undoSend.sent.current?.(handle, actions, info),
    track: undoSend.track,
  });
  // An unconfirmed send (the server may already have it) is never resent on its own.
  const [outboxReads, setOutboxReads] = useState(0);
  const resendOutbox = async (outboxId: string) => {
    if (!port) return;
    try {
      if (await port.resendUnconfirmed(outboxId)) toast("Sending again");
    } catch (e) {
      toast.error(errText(e, "Couldn't resend it."));
    }
    setOutboxReads((n) => n + 1);
  };
  const discardOutbox = async (outboxId: string) => {
    if (!port) return;
    try {
      await port.discardUnconfirmed(outboxId);
    } catch (e) {
      toast.error(errText(e, "Couldn't discard it."));
    }
    setOutboxReads((n) => n + 1);
  };
  const retryAccount = (accountId: string) =>
    void Promise.resolve(
      (syncAccount ?? ((id: string) => getRuntime()?.email?.syncNow({ accountId: id })))(accountId),
    ).catch((e) => toast.error(errText(e, "Couldn't sync that account.")));

  /** A thread's row: the loaded window first, else the engine. */
  const rowOf = async (threadId: string): Promise<MailThreadRow | null> =>
    shell.current?.row(threadId) ??
    (engine ? ((await engine.getThread(threadId))?.row ?? null) : null);

  const specFor = async (kind: ComposeKind, threadId: string | null, messageId?: string) => {
    const thread = threadId && engine ? await engine.getThread(threadId) : null;
    const accountId = thread?.row.accountId ?? accounts[0]?.id;
    const account = accounts.find((a) => a.id === accountId);
    if (!account) return null;
    // The alias the original was addressed to (else the default), its signature inserted.
    const orig = thread?.messages.find((m) => m.id === messageId) ?? thread?.messages.at(-1);
    const addressed = orig ? [...orig.to, ...orig.cc].map((p) => p.email) : [];
    const self = [...accounts.map((a) => a.address), ...(aliases ?? []).map((a) => a.address)];
    return openWithAlias(
      {
        ...composeSpec(kind, thread, account, messageId, { self, quote: v4 }),
        addressedTo: addressed,
      },
      aliases ?? [],
      addressed,
      { atEnd: v4 },
    );
  };
  /**
   * r / a on a conversation whose reply is open puts the caret back in it; one with a
   * saved reply draft opens that draft. Answers whether it did (W4). A forward is new.
   */
  const resumeReply = async (kind: ComposeKind, threadId: string | null) => {
    if (!v4 || !session || !threadId || (kind !== "reply" && kind !== "reply-all")) return false;
    const open = session.active;
    if (open && open.threadId === threadId && open.kind !== "forward") {
      shell.current?.open(threadId);
      session.focus();
      return true;
    }
    // Popped out, it waits in its own window.
    if (v4c.popSession?.active?.threadId === threadId) return true;
    if (!port) return false;
    const drafts = await port.listDrafts().catch(() => [] as MailDraftRow[]);
    // A reply just discarded (its Undo still showing) stays discarded.
    const live = drafts.filter((d) => !session.isDiscarding(d.id));
    const draft = draftForThread(live, threadId);
    if (!draft) return false;
    openDraft(draft);
    return true;
  };
  const openCompose = async (
    kind: ComposeKind,
    threadId: string | null,
    to?: string,
    prefill?: MailtoPrefill,
    messageId?: string,
  ) => {
    // v4's first run: New (the bar's, c, ⌘N) opens Connect (§11, A).
    if (v4 && firstRun(store)) return setConnect({ reconnect: null });
    if (!prefill && !to && (await resumeReply(kind, threadId))) return;
    const spec = session ? await specFor(kind, threadId, messageId) : null;
    if (!session || !spec) return;
    // v4: a reply opens under its conversation, opened in place in Full (r from the list).
    if (v4 && spec.threadId) shell.current?.open(spec.threadId);
    await session.open(prefill ? applyMailtoPrefill(spec, prefill) : to ? { ...spec, to } : spec);
  };

  const aside = useV4Aside({
    enabled: onAside,
    session,
    port,
    engine,
    accounts,
    version,
    refreshKey: placeKey,
    composer: v4c.aside,
    handle: asideHandle,
    replySpec: (id) => specFor("reply", id),
    draftSpec: draftOpenSpec,
    retry: (d) => void resend(d),
  });
  useV4Toasts({
    enabled: v4,
    store,
    engine,
    accounts,
    retry: (ids) => void Promise.all(ids.map((id) => commands.retry(id))).catch(() => {}),
  });

  const openComposeRef = useRef(openCompose);
  openComposeRef.current = openCompose;

  // v4: the bottom bar's New writes a new email and its Search opens Mail's
  // search (call 49 a); the panel card follows both its switches.
  useEffect(() => {
    if (!v4) return;
    const offNew = onCreateNew(() => void openComposeRef.current("new", null));
    const offSearch = onSearchRequest(() => {
      if (shell.current) shell.current.search();
      else openMailSearch();
      return true;
    });
    // The bar's "See all in Email" (SN-3): Mail's search on the same query.
    let pageTimer: ReturnType<typeof setTimeout> | undefined;
    const offPage = onMailSearchPage((q) => {
      pageTimer = setTimeout(() => shell.current?.search(q), 0);
    });
    return () => {
      offNew();
      offSearch();
      offPage();
      clearTimeout(pageTimer);
    };
  }, [v4]);
  useMailPanelFrame(store, v4);
  useMailPanelFirstView(store, v4);

  // `mailto:` deep links from macOS (AC24): drain what is pending now (a cold
  // launch delivers it before this mounts), then on every nudge from Rust.
  const canCompose = !!session && accounts.length > 0;
  // The bar's New → Email (SN-10): a new email with its recipients and subject, once Mail
  // can write one (taken before then, the request would open nothing).
  useEffect(() => {
    if (!canCompose) return;
    return onBarCompose((p) => void openComposeRef.current("new", null, undefined, p));
  }, [canCompose]);
  useEffect(() => {
    const take = port?.takeMailto?.bind(port);
    if (!canCompose || !take) return;
    const drain = () =>
      void drainMailto(take, (p) => openComposeRef.current("new", null, undefined, p)).catch(
        () => {},
      );
    drain();
    return port?.onMailto?.(drain);
  }, [port, canCompose]);

  const gesture = (
    label: string,
    threadIds: string[],
    run: (row: MailThreadRow) => Promise<SpineResult>,
  ) => {
    const id = threadIds[0];
    if (!spine || !id) return;
    void rowOf(id).then((row) => (row ? runGesture(label, () => run(row)) : undefined));
  };

  const openMove = async (threadIds: string[]) => {
    if (!engine || threadIds.length === 0) return;
    const rows = await Promise.all(threadIds.map((id) => rowOf(id)));
    // Folders are an account's own: a pick across accounts has no one list to move into.
    if (new Set(rows.flatMap((r) => (r ? [r.accountId] : []))).size > 1) {
      toast("Move works one account at a time.");
      return;
    }
    const row = rows[0];
    const accountId = row?.accountId ?? accounts[0]?.id;
    if (!accountId) return;
    const boxes = await engine.listMailboxes(accountId);
    setMove({ ids: threadIds, boxes });
  };

  const whyNames = useWhyNames(rules, customTabs);
  const openPanel = useCallback((view: MailPanelView) => showMailPanel(store, view), [store]);
  const reader = useReaderWiring({
    engine,
    commands,
    spine,
    port,
    placeKey,
    view,
    contacts,
    whoFor,
    onAddContact,
    loadInvite,
    onRsvp,
    onIntent: (intent, ids) => onIntent(intent, ids),
    openPanel,
    openCompose: (kind, threadId, messageId) =>
      void openCompose(kind, threadId, undefined, undefined, messageId),
    act: (kind, ids, args) => void shell.current?.act(kind, ids, args),
    rowOf,
    openDraft,
    retrySend: (d) => void resend(d),
    removeAndSend: (d, file) => void resend(d, file),
    editOutbox: (id) => void editOutbox(id),
    runGesture: (label, run) => void runGesture(label, run),
    now,
    whyNames,
    priorityPeople,
  });
  const linked = useThreadLinks(reader.links, linkFor?.threadId ?? null);

  const onIntent = (intent: MailKeyId, threadIds: string[]) => {
    // ⇧S, the row's and the bar's Set aside, and r on its page (MV4-6).
    const act = (k: "set_aside" | "unset_aside", ids: string[]) => void shell.current?.act(k, ids);
    if (v4AsideKey(intent, threadIds, { v4, engine, slot: aside, act })) return;
    if (v4r.onKey(intent, threadIds)) return;
    if (v4p.onKey(intent, threadIds)) return;
    if (reader.onKey(intent, threadIds)) return;
    const kind = COMPOSE_INTENTS[intent];
    if (kind) {
      void openCompose(kind, threadIds[0] ?? null);
      return;
    }
    if (intent === "email.snooze") snooze.open(threadIds);
    else if (intent === "email.move") void openMove(threadIds);
    // `t` on a selection: one task per thread, one Undo (spec §6).
    else if (intent === "email.convert" && spine && threadIds.length > 1)
      void makeTasks(spine, threadIds, rowOf);
    else if (intent === "email.convert" && spine && threadIds[0])
      void rowOf(threadIds[0]).then((row) =>
        row
          ? runConvert(spine, row, (taskId) => {
              setEditTitleFor(taskId);
              showMailPanel(store, "task");
            })
          : undefined,
      );
    else if (intent === "email.note") gesture("Note created", threadIds, (row) => spine!.note(row));
    else if (intent === "email.link" && spine && threadIds[0])
      void rowOf(threadIds[0]).then((row) => setLinkFor(row));
  };

  const onDropThread = (threadId: string, target: MailDropTarget) =>
    gesture(target.kind === "day" ? "Task due today" : "Linked to task", [threadId], (row) =>
      spine!.drop(row, target),
    );

  const createEvent = (
    threadId: string,
    at = nextEventSlot(now()),
    guests?: { email: string; name?: string }[],
    withText?: boolean,
  ) =>
    gesture("Event created", [threadId], (row) =>
      spine!.createEvent(row, at, undefined, guests, { withText }),
    );

  const openSubscriptions = async () => {
    if (!engine) return;
    const rows = await readSubscriptions(engine, v4);
    if (!rows) {
      toast.error("Couldn't read your subscriptions. Try again.");
      return;
    }
    setFiles(false);
    setSubs(rows);
  };

  const subsUnsub = useSubscriptionUnsubscribe(engine);
  const labels = useMailLabels({
    engine,
    accounts,
    rowOf,
    act: (kind, ids, args) => void shell.current?.act(kind, ids, args),
  });

  const contactSet = useMemo(() => new Set(contacts.map((c) => c.email.toLowerCase())), [contacts]);
  const own = useMemo(() => accounts.map((a) => a.address.toLowerCase()), [accounts]);
  // Mail v4's reader (MV4-3): idle while v4 is off.
  const v4r = useV4Reader({
    enabled: v4,
    store,
    engine,
    version,
    behavior,
    accounts,
    selfAddresses: own,
    contacts: contactSet,
    now,
    view,
    whyNames,
    wiring: reader,
    onIntent: (intent, ids) => onIntent(intent, ids),
    openCompose: (kind, threadId, messageId) =>
      void openCompose(kind, threadId, undefined, undefined, messageId),
    act: (kind, ids) => void shell.current?.act(kind, ids),
    schedule: (id, guests, withText, at) => createEvent(id, at, guests, withText),
    canSchedule: !!spine,
    sendAgain: (id) => void v4c.sendAgain(id),
    calendarEvents: readerEvents,
    // A mailto: link in an email starts a new email (E1).
    openMailto: (prefill) => void openCompose("new", null, undefined, prefill),
  });

  const sidePanel: MailSidePanelProps = {
    store,
    // On Set aside's page with no card selected the panel follows the first card; an
    // Outbox email shows its conversation's (a reply), else none.
    threadId: outbox.panelThread(current, asidePanelThread(current, aside)),
    engine,
    version,
    nowMs: now(),
    today: todayView(spine, {
      tasks: todayTasks,
      events: todayEvents,
      date: localDate(now()),
      onDropThread,
      // Not for a draft, an Outbox message or a new message (AC18).
      onCreateEvent: createEventAllowed({
        view,
        composingNew: !!composer.column,
        threadId: current,
      })
        ? forThread(current, createEvent)
        : undefined,
    }),
    links: reader.links,
    rowOf,
    selfAddresses: own,
    contacts: contactSet,
    whoFor: reader.props.who?.lookup,
    contactDetailFor,
    taskFor,
    editTitleFor: onRenameTask ? editTitleFor : null,
    onRenameTask,
    onEditTitleDone: () => setEditTitleFor(null),
    onAddContact,
    onOpenContact: (id) => openReferenceFull({ type: "contact", id }),
    onOpenItem: (type, id) => openReferenceFull({ type, id }),
    onOpenTask: (id) => openReferenceFull({ type: "task", id }),
    onMakeTask: forThread(current, (id) => onIntent("email.convert", [id])),
    onOpenThread: (id) => shell.current?.open(id),
    onPreview: (entry) => shell.current?.open(entry.threadId),
  };
  // Mail v4's right card (MV4-5): its five views, and `t` and `n` landing in them.
  const v4p = useV4Panel({
    enabled: v4,
    store,
    engine,
    version,
    now,
    world: v4r.world,
    base: sidePanel,
    day: v4r.day,
    idleToday: aside?.first === null || firstRun(store),
    todayEvents,
    spine,
    done: (id) => void shell.current?.act("done", [id]),
    onIntent: (intent, ids) => onIntent(intent, ids),
    completeTask,
    more: reader.props.more,
    unsubscribe: subsUnsub.unsubscribe,
    follow: {
      ...follow.follow,
      first: outbox.panelThread(follow.follow.first, follow.follow.first),
    },
    writingTo,
    suggestProject: suggestProjectFor,
  });

  const { keyHints } = usePreferencesValue();
  return (
    <div className="relative flex h-full min-h-0 w-full flex-col" data-slot="mail-page">
      {/* v4: the shared shell sizes itself to this box (a block, not a flex row). */}
      <div className={v4 ? "min-h-0 flex-1" : "flex min-h-0 flex-1"}>
        <MailShell
          store={store}
          now={now}
          density={behavior.density}
          previewLines={behavior.previewLines}
          // "Show keyboard hints" (Settings → Keyboard, SN-2): one switch, synced per person.
          showHints={keyHints}
          screenerOn={behavior.screener}
          initialThreadId={initialThreadId}
          apiRef={shell}
          onUndoFirst={undoSend.undoFirst}
          customTabs={customTabs}
          linkedKindsFor={spine?.linkedKindsFor}
          notSentThreadIds={notSent}
          onConnect={(provider) => setConnect({ reconnect: null, provider })}
          onReconnect={(id) => setConnect({ reconnect: accounts.find((a) => a.id === id) ?? null })}
          onRetryAccount={retryAccount}
          renderPlace={(view) =>
            view.kind === "outbox" && port ? (
              <OutboxPlace
                port={port}
                refreshKey={`${placeKey}:${outboxReads}`}
                nowMs={now()}
                onEdit={(id) => void editOutbox(id)}
                onResend={(id) => void resendOutbox(id)}
                onDiscard={(id) => void discardOutbox(id)}
              />
            ) : null
          }
          renderListTop={(view) =>
            view.kind === "unified" && view.role === "drafts" && port ? (
              <FailedSends
                port={port}
                refreshKey={placeKey}
                onFix={openDraft}
                onRetry={(d) => void resend(d)}
                onRemoveAndSend={(d, file) => void resend(d, file)}
              />
            ) : null
          }
          onIntent={onIntent}
          onOpenSubscriptions={engine ? () => void openSubscriptions() : undefined}
          subscriptionsActive={subs !== null}
          onOpenAttachments={
            engine
              ? () => {
                  setSubs(null);
                  setFiles(true);
                }
              : undefined
          }
          attachmentsActive={files}
          onSyncNow={() => accounts.forEach((a) => retryAccount(a.id))}
          onViewChange={(v) => {
            setView(v);
            setSubs(null);
            setFiles(false);
          }}
          onCursorChange={follow.onCursorChange}
          v4={v4}
          closeComposer={v4c.close}
          aside={aside}
          v4Outbox={outbox.state}
          right={v4 ? v4p.card : undefined}
          readerTaken={!!composer.column || subs !== null || files}
          onCloseReaderSlot={
            subs !== null || files
              ? () => {
                  setSubs(null);
                  setFiles(false);
                }
              : undefined
          }
          renderSelectionActions={labels.selectionActions}
          renderReader={(threadId, ctx = { listEmpty: false, empty: null }) => {
            const { listEmpty, empty } = ctx;
            // A New message takes the reader column; the list stays beside it (decision 17).
            if (composer.column) return composer.column;
            if (files && engine) {
              return (
                <AttachmentsPlace
                  engine={engine}
                  refreshKey={String(version)}
                  onPreview={(entry) => {
                    setFiles(false);
                    shell.current?.open(entry.threadId);
                  }}
                />
              );
            }
            if (subs) {
              return (
                <SubscriptionsSlot
                  v4={v4}
                  confirm={subsUnsub.confirm}
                  rows={subs}
                  nowMs={now()}
                  facts={(id) => v4r.world.extras(id)?.newsletter ?? null}
                  unsubscribed={subsUnsub.unsubscribed}
                  onUnsubscribe={(g) => void subsUnsub.unsubscribe(g.email, g.threadIds)}
                  onDoneAll={(g) => {
                    void shell.current?.act("done", g.threadIds);
                    setSubs(
                      (rows) => rows?.filter((r) => !g.threadIds.includes(r.threadId)) ?? null,
                    );
                  }}
                />
              );
            }
            // An empty list: inbox zero's next tabs, else a blank reader (spec §4, AC22).
            if (!threadId && listEmpty) return empty;
            // v4's Outbox opens its email as you wrote it (MV4-7).
            if (ctx.v4 && view?.kind === "outbox") return outbox.render(threadId, ctx.v4);
            if (ctx.v4) return v4r.render(threadId, ctx.v4, composer.inline(threadId));
            return (
              <MailReader
                engine={engine}
                threadId={threadId}
                version={version}
                behavior={behavior}
                menuItems={labels.readerMenuItems}
                now={now}
                accounts={accounts}
                selfAddresses={own}
                contacts={contactSet}
                {...reader.props}
                panel={{ open: panelOpen, onToggle: () => toggleMailPanel(store) }}
                composer={composer.inline(threadId)}
              />
            );
          }}
        />
        {v4 ? null : <MailSidePanel {...sidePanel} />}
      </div>
      {v4c.popped}
      {v4p.sheets}
      {outbox.quit}
      {snooze.picker}
      <MoveSlot
        v4={v4}
        engine={engine}
        move={move}
        accountName={(id) => accounts.find((a) => a.id === id)?.displayName ?? ""}
        onClose={() => setMove(null)}
        onPick={(ids, mailboxId) => void shell.current?.act("move", ids, { mailboxId })}
      />
      {labels.dialog}
      {reader.remindPicker}
      {renderLinkPicker && linkFor
        ? renderLinkPicker({
            open: true,
            onOpenChange: (o) => (o ? null : setLinkFor(null)),
            onPick: (target) => {
              const row = linkFor;
              setLinkFor(null);
              if (spine) void runGesture("Linked", () => spine.link(row, target));
            },
            linked: linked.map((l) => l.entity),
            suggested: v4p.suggestedFor(linkFor.threadId),
            onUnlink: (target) => {
              setLinkFor(null);
              const link = linked.find(
                (l) => l.entity.type === target.type && l.entity.id === target.id,
              );
              if (link) reader.links?.unlink(link);
            },
          })
        : null}
      <ConnectSlot request={connect} onClose={() => setConnect(null)} />
    </div>
  );
}

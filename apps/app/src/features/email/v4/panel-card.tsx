// Mail v4's right card (specs/mail-v4.md §8, MV4-5; #contact, #switcher, #today, #task,
// #details, #note and the 2a:panel frames): the app's RightPanel with Mail v4's views,
// Contact ⌥1 (first), Today ⌥2, Task ⌥3, Details ⌥4 and Note ⌥5 ("after n"), then "Hide
// the panel ⌥0". It follows the focused email. An invite's day (MV4-3) shows Today on
// that date until the email changes, a view is picked or ⌥ is pressed. `t` and `n` land
// here: the task made opens in Task (its failure says so with Retry), the note made in
// Note on Notes' own editor.

import { ArrowLeft, PanelRightClose, WifiOff } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { RightPanel } from "@/components/app/right-panel";
import { Button } from "@/components/ui/button";
import { isMacPlatform } from "@/lib/hotkeys/use-app-hotkeys";
import type { MailAccount, MailEngine, MailThreadRow } from "@/lib/runtime.types.mail-engine";
import { undoToast } from "@/lib/undo-toast";
import { useAuth } from "@/providers/auth-provider";

import type { MailSpineCommands } from "../commands/spine";
import { cleanTaskTitle } from "../convert";
import type { MailKeyId } from "../keys";
import { type MailWithPerson, useMailWithPerson } from "../panels/mail-with-person";
import {
  mailPanelComeback,
  type MailPanelDay,
  type MailSidePanelProps,
  showMailPanel,
  toggleMailPanel,
} from "../panels/side-panel";
import type { TodayEvent } from "../panels/today-events";
import { TodayDayGrid } from "../panels/today-panel";
import type { ReaderMoreActions } from "../reader/more-menu";
import { bumpThreadLinks, useThreadLinks } from "../reader/thread-links";
import type { MailWho } from "../reader/who-card";
import type { MailPanelView, MailStore } from "../store/mail-store";
import { useMailStore } from "../store/use-mail-store";
import { groupSenderFor } from "./grouped-senders";
import { offlineNow } from "./offline";
import { type V4ContactState, V4ContactView } from "./panel-contact";
import { PanelBanner, PanelBody } from "./panel-kit";
import {
  dayHeading,
  dayHours,
  dayNote,
  excerptOf,
  factsFromLinks,
  NO_FACTS,
  noteBodyFor,
  personFromContacts,
  recentWith,
  selectionIn,
  strangerFrom,
  type V4PanelFacts,
  type V4PanelPerson,
  type V4PanelTask,
} from "./panel-model";
import { V4NoteView, type V4PanelNote } from "./panel-note";
import { emailV4PanelViews } from "./panel-views-v4";
import { V4DetailsView, type V4TaskState, V4TaskView } from "./panel-work";
import { useAgentHistory } from "./use-agent-history";
import type { V4ReaderWorld } from "./use-reader-extras";
import { useV4Work } from "./use-v4-work";

const NO_MAIL: MailWithPerson = { rows: [], messages: [] };
const TASK_FAILED = "Task couldn't be created. Tasks didn't answer.";
const NOTE_FAILED = "Note couldn't be made. Notes didn't answer.";

type Read<T> = { state: "idle" | "loading" | "ready" | "error"; value: T | null };
const IDLE: Read<never> = { state: "idle", value: null };
const LOADING: Read<never> = { state: "loading", value: null };
const FAILED: Read<never> = { state: "error", value: null };

/**
 * One async read per key. It re-runs when its source changes (Contacts loaded, a contact
 * added) or on Retry, and the last answer for the same key stays on screen meanwhile.
 */
function useRead<T>(
  key: string | null,
  read: (() => Promise<T>) | null,
  source: unknown,
  again: number,
): Read<T> {
  const [got, setGot] = useState<{ key: string; ok: boolean; value: T | null } | null>(null);
  const run = useRef(read);
  useLayoutEffect(() => {
    run.current = read;
  });
  const has = !!read;
  useEffect(() => {
    const go = run.current;
    if (!key || !go) return;
    let gone = false;
    // The same answer again changes nothing (no redraw, so no read loop).
    const put = (ok: boolean, value: T | null) =>
      setGot((g) =>
        g && g.key === key && g.ok === ok && Object.is(g.value, value) ? g : { key, ok, value },
      );
    void go().then(
      (value) => !gone && put(true, value),
      () => !gone && put(false, null),
    );
    return () => {
      gone = true;
    };
  }, [key, has, source, again]);
  if (!key || !has) return IDLE;
  if (!got || got.key !== key) return LOADING;
  return got.ok ? { state: "ready", value: got.value } : FAILED;
}

/** The open email's row, re-read as the mail changes; the last one stays on screen while
 *  a re-read runs (the page's `rowOf` changes every render, so it rides a ref). */
function useRow(
  threadId: string | null,
  rowOf: MailSidePanelProps["rowOf"],
  version: number,
  /** Re-read once the engine is there (a deep link opens before it is). */
  engine: MailEngine | null,
) {
  const [got, setGot] = useState<{ threadId: string; row: MailThreadRow | null } | null>(null);
  const read = useRef(rowOf);
  useLayoutEffect(() => {
    read.current = rowOf;
  });
  useEffect(() => {
    if (!threadId) return;
    let gone = false;
    void read.current(threadId).then(
      (row) => !gone && setGot({ threadId, row }),
      () => !gone && setGot({ threadId, row: null }),
    );
    return () => {
      gone = true;
    };
  }, [threadId, version, engine]);
  return got && got.threadId === threadId ? got.row : null;
}

/** The email's other person: the newest sender who isn't you; on mail only you wrote
 *  (Sent, #sent-late), the person it went to. */
function senderOf(row: MailThreadRow | null, self: readonly string[]) {
  if (!row) return null;
  const mine = new Set(self.map((a) => a.toLowerCase()));
  const other = (p: Sender) => !mine.has(p.email.toLowerCase());
  const senders = row.senders ?? [];
  return [...senders].reverse().find(other) ?? row.to?.find(other) ?? senders.at(-1) ?? null;
}

type Sender = { name: string; email: string };

type ContactInputs = {
  threadId: string | null;
  sender: Sender | null;
  row: MailThreadRow | null;
  world: V4ReaderWorld;
  who: Read<MailWho | null>;
  detail: Read<Parameters<typeof personFromContacts>[2]>;
  mail: readonly MailThreadRow[];
  self: readonly string[];
};

/** Who the email is from: the fixture's stand-in, or Contacts' answer once it's here. */
function personFor(x: ContactInputs & { sender: Sender }): V4PanelPerson | "loading" | "error" {
  if (x.world.panel.fixture)
    return x.world.panel.person(x.sender.email) ?? strangerFrom(x.sender, x.row);
  if (x.who.state === "loading" || x.who.state === "error") return x.who.state;
  if (!x.who.value) return strangerFrom(x.sender, x.row);
  return personFromContacts(x.sender, x.who.value, x.detail.value, x.self);
}

function contactState(x: ContactInputs): V4ContactState {
  if (!x.threadId) return { kind: "none" };
  const sender = x.sender;
  if (!sender) return { kind: "loading" };
  const lab = x.world.panel.contactState;
  const person = lab ?? personFor({ ...x, sender });
  if (person === "loading") return { kind: "loading" };
  if (person === "error") return { kind: "error", name: sender.name || sender.email };
  // A contact's own email is on screen; an unknown or automated sender's mail includes it.
  const keepOpen = !person.contact || person.automated;
  return { kind: "person", person, mail: recentWith(x.mail, x.threadId, keepOpen) };
}

/** Contact's reads: Contacts by address (re-read as Contacts changes), and the mail. */
function usePanelContact(a: UseV4PanelArgs, row: MailThreadRow | null, sender: Sender | null) {
  const [again, setAgain] = useState(0);
  const address = sender?.email.toLowerCase() ?? null;
  const realKey = a.enabled && address && !a.world.panel.fixture ? address : null;
  const whoFor = a.base.whoFor;
  const detailFor = a.base.contactDetailFor;
  const who = useRead(realKey, realKey && whoFor ? () => whoFor(realKey) : null, whoFor, again);
  const detail = useRead(
    realKey,
    realKey && detailFor ? () => detailFor(realKey) : null,
    detailFor,
    again,
  );
  const mail = useMailWithPerson(a.engine, a.enabled ? address : null, a.version, NO_MAIL, 0);
  const state = contactState({
    threadId: a.base.threadId,
    sender,
    row,
    world: a.world,
    who,
    detail,
    mail: mail.rows,
    self: a.base.selfAddresses,
  });
  return { state, retry: () => setAgain((n) => n + 1) };
}

/** "Your note on this email" (45 a), kept on this computer by the engine when it can. */
function usePrivateNote(engine: MailEngine | null, threadId: string | null, enabled: boolean) {
  // Values first, never `x!.prop` in a closure (docs/gotchas/email.md, React Compiler).
  const readNote = engine?.threadNote ? engine.threadNote.bind(engine) : null;
  const saveNote = engine?.setThreadNote ? engine.setThreadNote.bind(engine) : null;
  const [saved, setSaved] = useState(0);
  const key = enabled && readNote && saveNote && threadId ? threadId : null;
  const read = useRead<string | null>(
    key,
    key && readNote ? () => readNote(key) : null,
    engine,
    saved,
  );
  if (!key || !saveNote || read.state !== "ready") return null;
  return {
    key,
    text: read.value ?? "",
    onSave: (text: string) =>
      void saveNote(key, text).then(
        () => setSaved((n) => n + 1),
        () => toast.error("Couldn't save your note."),
      ),
  };
}

/** The Task view's state: the task, its check (a pending override until Tasks agrees) and
 *  "Also mark the email as Done". */
function usePanelTask(a: UseV4PanelArgs, facts: V4PanelFacts, row: MailThreadRow | null) {
  const threadId = a.base.threadId;
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [also, setAlso] = useState<Record<string, boolean>>({});
  const known = facts.task;
  const knownId = known?.id ?? null;
  const knownDone = known?.done ?? null;
  // Tasks caught up: the override goes.
  useEffect(() => {
    if (knownId === null || pending[knownId] !== knownDone) return;
    setPending(({ [knownId]: _done, ...rest }) => rest);
  }, [knownId, knownDone, pending]);
  const task: V4PanelTask | null = known
    ? { ...known, done: pending[known.id] ?? known.done }
    : null;
  const alsoDone = task ? (also[task.id] ?? true) : true;
  const state: V4TaskState = !threadId
    ? { kind: "none" }
    : task
      ? {
          kind: "task",
          task,
          source: {
            subject: row?.subject ?? "",
            excerpt: excerptOf(row, a.base.selfAddresses),
            newReplyAt: task.newReplyAtMs ? clockOf(task.newReplyAtMs) : null,
          },
        }
      : { kind: "no-task" };
  const complete = () => {
    if (!task || !threadId) return;
    const next = !task.done;
    const real = !task.id.startsWith("fixture:");
    if (real && !a.completeTask?.(task.id, next)) return;
    setPending((m) => ({ ...m, [task.id]: next }));
    if (next && alsoDone) a.done(threadId);
  };
  const setAlsoDone = (on: boolean) => {
    if (task) setAlso((m) => ({ ...m, [task.id]: on }));
  };
  return { task, state, alsoDone, setAlsoDone, complete };
}

const clockOf = (ms: number) => {
  const d = new Date(ms);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** `t` and `n` in v4: the task made opens in Task, the note made in Note. */
function usePanelGestures(a: UseV4PanelArgs) {
  const { store, base, spine, world } = a;
  const [notes, setNotes] = useState<Record<string, V4PanelNote>>({});
  const backTo = useRef<MailPanelView>("contact");
  // The email on screen when an answer lands: the panel follows only that one.
  const open = useRef(base.threadId);
  useLayoutEffect(() => {
    open.current = base.threadId;
  });
  const show = (id: string, view: MailPanelView) => {
    if (open.current === id) showMailPanel(store, view);
  };

  const makeTask = (id: string) => {
    const fail = () =>
      toast.error(TASK_FAILED, {
        id: "mail-task",
        action: { label: "Retry", onClick: () => makeTask(id) },
      });
    if (world.panel.taskFails) return fail();
    if (!spine) return;
    void base.rowOf(id).then(async (r) => {
      if (!r) return;
      try {
        const res = await spine.convert(r);
        bumpThreadLinks();
        show(id, "task");
        undoToast("Task made", {
          id: "mail-task",
          onUndo: () => void res.undo().then(bumpThreadLinks, () => {}),
        });
      } catch {
        fail();
      }
    });
  };

  const forget = (id: string) => setNotes(({ [id]: _gone, ...rest }) => rest);

  const makeNote = (id: string) => {
    if (!spine) return;
    const quote = selectionIn(document.querySelector("[data-reader-v4]"));
    const retry = () => makeNote(id);
    void base.rowOf(id).then(async (r) => {
      if (!r) return;
      try {
        const res = await spine.note(r, { body: noteBodyFor(quote) });
        bumpThreadLinks();
        const noteId = res.plan.noteId;
        if (!noteId) return;
        const shown = store.getState().panel;
        if (shown && shown !== "note") backTo.current = shown;
        setNotes((m) => ({
          ...m,
          [id]: {
            threadId: id,
            noteId,
            title: cleanTaskTitle(r.subject),
            quote,
            place: "Inbox",
            titleLine: !quote,
          },
        }));
        show(id, "note");
        undoToast("Note made", {
          onUndo: () =>
            void res.undo().then(
              () => (bumpThreadLinks(), forget(id)),
              () => {},
            ),
        });
      } catch {
        toast.error(NOTE_FAILED, { action: { label: "Retry", onClick: retry } });
      }
    });
  };

  /** v4's t and n; true when it took the key. */
  const onKey = (intent: MailKeyId, threadIds: string[]): boolean => {
    const id = threadIds[0];
    if (!a.enabled || !id || threadIds.length !== 1) return false;
    if (intent === "email.convert" && (spine || world.panel.taskFails)) {
      makeTask(id);
      return true;
    }
    if (intent === "email.note" && spine) {
      makeNote(id);
      return true;
    }
    return false;
  };
  return { onKey, notes, backTo };
}

export type UseV4PanelArgs = {
  enabled: boolean;
  store: MailStore;
  engine: MailEngine | null;
  version: number;
  now: () => number;
  world: V4ReaderWorld;
  /** The page's side-panel props (links, reads, opens). */
  base: MailSidePanelProps;
  /** An invite's day (MV4-3). */
  day: MailPanelDay | null;
  /** Nothing to show a person for (Set aside with nothing set aside, MV4-6): Today. */
  idleToday?: boolean;
  /** Calendar's events today (the Today view outside the fixture). */
  todayEvents: readonly TodayEvent[];
  spine: MailSpineCommands | null;
  /** Mail's Done on the email (Also mark the email as Done). */
  done: (threadId: string) => void;
  /** Hands a key on to the page (Link to… l). */
  onIntent: (intent: MailKeyId, threadIds: string[]) => void;
  /** Marks a Tasks task done or not; false when Tasks doesn't have it. */
  completeTask?: (taskId: string, done: boolean) => boolean;
  /** The reader's ⋯ actions (Block, for an automated sender). */
  more?: ReaderMoreActions | null;
  /** Unsubscribe from a sender (the Subscriptions page's). */
  unsubscribe?: (email: string, threadIds: string[]) => Promise<void> | void;
};

/** The day's events for Today: the fixture's Tuesday, else Calendar's. */
function todayOf(a: UseV4PanelArgs, nowMs: number) {
  const events = a.world.panel.fixture
    ? a.world.calendar.eventsOn(nowMs)
    : a.todayEvents.filter((e) => !e.allDay);
  return events.map((e, i) => ({
    id: `${i}:${e.startMs}`,
    title: e.title,
    startMs: e.startMs,
    endMs: e.endMs,
    look: "kind" in e && e.kind === "focus" ? ("focus" as const) : undefined,
  }));
}

/** The note the Note view shows: the one `n` made here, else the one linked to the email. */
function noteFor(
  threadId: string | null,
  made: Record<string, V4PanelNote>,
  facts: V4PanelFacts,
): V4PanelNote | null {
  if (!threadId) return null;
  const mine = made[threadId];
  if (mine) return mine;
  const linked = facts.note;
  if (!linked?.id) return null;
  return {
    threadId,
    noteId: linked.id,
    title: linked.title,
    quote: "",
    place: null,
    titleLine: false,
  };
}

type ViewsCtx = {
  a: UseV4PanelArgs;
  nowMs: number;
  threadId: string | null;
  row: MailThreadRow | null;
  sender: Sender | null;
  account: MailAccount | null;
  contact: ReturnType<typeof usePanelContact>;
  task: ReturnType<typeof usePanelTask>;
  facts: V4PanelFacts;
  privateNote: ReturnType<typeof usePrivateNote>;
  note: V4PanelNote | null;
  day: MailPanelDay | null;
  onKey: (intent: MailKeyId, threadIds: string[]) => boolean;
  /** The signed-in person (grouped senders are kept per person). */
  userId: string | null;
};

const openStandIn = (what: string) => () => toast(`The lab's ${what} isn't in Moduo.`);

function contactView(c: ViewsCtx) {
  const { a, contact, row, sender } = c;
  const person = contact.state.kind === "person" ? contact.state : null;
  const address = sender?.email ?? null;
  const fixture = a.world.panel.fixture;
  const more = a.more;
  const unsubscribe = a.unsubscribe;
  return (
    <V4ContactView
      state={contact.state}
      nowMs={c.nowMs}
      offline={c.account?.syncState === "offline"}
      actions={{
        onAddContact: a.base.onAddContact,
        onOpenContact: fixture ? openStandIn("contact") : a.base.onOpenContact,
        // The fixture's open work has no Tasks rows behind it.
        onOpenTask: fixture ? undefined : a.base.onOpenTask,
        onOpenThread: a.base.onOpenThread,
        onGroupSender: (email, name) => {
          groupSenderFor(c.userId, email);
          toast(`Mail from ${name} is grouped in the Inbox`);
        },
        onUnsubscribe:
          unsubscribe && address && person
            ? () =>
                void unsubscribe(
                  address,
                  person.mail.map((r) => r.threadId),
                )
            : undefined,
        onBlock: more && row && sender ? () => more.block(row, sender) : undefined,
        onRetry: contact.retry,
      }}
    />
  );
}

function todayView(c: ViewsCtx) {
  if (c.day) return <div className="pane-scroll h-full overflow-y-auto">{c.day.body}</div>;
  const events = todayOf(c.a, c.nowMs);
  const hours = dayHours(events);
  return (
    <PanelBody view="today">
      {offlineNow() ? (
        <PanelBanner icon={<WifiOff aria-hidden />}>
          Offline, showing what's on this computer
        </PanelBanner>
      ) : null}
      <TodayDayGrid
        heading={dayHeading(c.nowMs)}
        note={dayNote(events, c.nowMs, c.nowMs)}
        fromHour={hours.from}
        toHour={hours.to}
        events={events}
      />
    </PanelBody>
  );
}

/** Open in Tasks: Tasks' own task; the fixture's says it's a stand-in. */
function openTaskFor(c: ViewsCtx): (() => void) | undefined {
  const id = c.task.task?.id;
  if (!id) return undefined;
  if (id.startsWith("fixture:")) return openStandIn("task");
  const open = c.a.base.onOpenTask;
  return open ? () => open(id) : undefined;
}

function taskView(c: ViewsCtx) {
  const { task, threadId, account } = c;
  return (
    <V4TaskView
      state={task.state}
      alsoDone={task.alsoDone}
      onAlsoDone={task.setAlsoDone}
      onComplete={task.complete}
      onOpenTask={openTaskFor(c)}
      onMakeTask={threadId ? () => void c.onKey("email.convert", [threadId]) : undefined}
      makeKey="t"
      selfName={account?.displayName || account?.address || "You"}
    />
  );
}

function detailsView(c: ViewsCtx) {
  const { a, threadId } = c;
  const store = a.store;
  const noteId = c.note?.noteId ?? null;
  return (
    <V4DetailsView
      facts={{ ...c.facts, task: c.task.task }}
      open={!!threadId}
      note={c.privateNote}
      onLink={threadId ? () => a.onIntent("email.link", [threadId]) : undefined}
      onOpenTask={() => showMailPanel(store, "task")}
      onOpenNote={noteId ? () => showMailPanel(store, "note") : undefined}
      linkKey="l"
    />
  );
}

function noteView(c: ViewsCtx) {
  const open = c.a.base.onOpenItem;
  return (
    <V4NoteView
      note={c.note}
      editor={!!c.a.spine}
      noteKey="n"
      onOpenInNotes={open ? (id) => open("note", id) : undefined}
    />
  );
}

/** Assign, Discuss in chat, the drop targets and Quick capture's offer (MV4-10). */
function usePanelWork(
  a: UseV4PanelArgs,
  row: MailThreadRow | null,
  linked: ReturnType<typeof useThreadLinks>,
  contact: V4ContactState,
) {
  return useV4Work({
    enabled: a.enabled,
    fixture: a.world.panel.fixture,
    store: a.store,
    spine: a.spine,
    rowOf: a.base.rowOf,
    threadId: a.base.threadId,
    row,
    selfAddresses: a.base.selfAddresses,
    now: a.now,
    linked,
    person: contact.kind === "person" ? contact.person : null,
  });
}

/** The view on show: Details while rows are dragged (its "Drop to link"), an invite's
 *  day or nothing open on Set aside's page Today, else the one picked. */
function shownView(
  a: UseV4PanelArgs,
  s: {
    day: MailPanelDay | null;
    threadId: string | null;
    panel: MailPanelView | null;
    dropping: boolean;
  },
): MailPanelView {
  if (s.dropping) return "details";
  if (s.day || (a.idleToday && !s.threadId)) return "today";
  return s.panel ?? mailPanelComeback(a.store);
}

export function useV4Panel(a: UseV4PanelArgs) {
  const { store, base, world, enabled } = a;
  const mac = isMacPlatform();
  const nowMs = a.now();
  const threadId = base.threadId;
  const day = useInviteDay(store, enabled ? a.day : null);
  const panel = useMailStore((s) => s.panel, store);
  const accounts = useMailStore((s) => s.accounts, store);
  const row = useRow(enabled ? threadId : null, base.rowOf, a.version, a.engine);
  const sender = senderOf(row, base.selfAddresses);
  const contact = usePanelContact(a, row, sender);
  const linked = useThreadLinks(base.links, enabled ? threadId : null);
  const fixtureFacts = threadId && world.panel.fixture ? world.panel.facts(threadId) : null;
  const { userId } = useAuth();
  // History is the agents' queue's (MV4-11), whatever the links say.
  const history = useAgentHistory(a.engine, enabled ? threadId : null, a.version, userId, nowMs);
  const known = factsFromLinks(linked, base.taskFor) ?? fixtureFacts ?? NO_FACTS;
  const facts = history ? { ...known, history } : known;
  const task = usePanelTask(a, facts, row);
  const privateNote = usePrivateNote(a.engine, threadId, enabled);
  const gestures = usePanelGestures(a);
  const work = usePanelWork(a, row, linked, contact.state);
  const onKey = (intent: MailKeyId, ids: string[]) =>
    gestures.onKey(intent, ids) || work.onKey(intent, ids);

  const ctx: ViewsCtx = {
    a,
    nowMs,
    threadId,
    row,
    sender,
    account: accounts.find((acc) => acc.id === row?.accountId) ?? null,
    contact,
    task,
    facts,
    privateNote,
    note: noteFor(threadId, gestures.notes, facts),
    day,
    onKey: gestures.onKey,
    userId,
  };
  const views: Record<string, () => ReactNode> = {
    contact: () => contactView(ctx),
    today: () => todayView(ctx),
    task: () => taskView(ctx),
    details: () => work.dropBody ?? detailsView(ctx),
    note: () => noteView(ctx),
  };
  const shown = shownView(a, { day, threadId, panel, dropping: !!work.dropBody });
  const backTo = gestures.backTo;
  const card = (
    <div data-mail-panel={shown} className="flex h-full min-h-0 flex-col">
      <RightPanel
        module="email"
        viewDefs={emailV4PanelViews}
        activeId={shown}
        title={day && shown === "today" ? day.title : undefined}
        onChange={(id) => showMailPanel(store, id as MailPanelView)}
        onHide={() => toggleMailPanel(store)}
        hideItem={{
          label: "Hide the panel",
          shortcut: mac ? "⌥0" : "Alt 0",
          icon: PanelRightClose,
        }}
        titleLeading={
          shown === "note" ? (
            <Button
              variant="ghost"
              size="sm"
              aria-label="Back to the email"
              className="gap-1 px-2 text-muted-foreground"
              onClick={() => showMailPanel(store, backTo.current)}
            >
              <ArrowLeft aria-hidden />
              email
            </Button>
          ) : null
        }
        views={views}
      />
    </div>
  );
  return { card, onKey, sheets: work.sheets };
}

/** An invite's day shows until the email changes, a view is picked or ⌥ is pressed. */
export function useInviteDay(store: MailStore, day: MailPanelDay | null): MailPanelDay | null {
  const [dismissed, setDismissed] = useState<string | null>(null);
  const asked = useMailStore((s) => s.panelAsked, store);
  const askedAt = useRef(asked);
  const dayKey = day?.key ?? null;
  useEffect(() => {
    if (asked === askedAt.current) return;
    askedAt.current = asked;
    if (dayKey) setDismissed(dayKey);
  }, [asked, dayKey]);
  useEffect(() => {
    if (!dayKey) setDismissed(null);
  }, [dayKey]);
  return useMemo(() => (day && dismissed !== day.key ? day : null), [day, dismissed]);
}

// Mail v4's right card (specs/mail-v4.md §8, MV4-5; #contact, #switcher, #today, #task,
// #details, #note and the 2a:panel frames): the app's RightPanel with Mail v4's views,
// Contact ⌥1 (first), Today ⌥2, Task ⌥3, Details ⌥4 and Note ⌥5 ("after n"), then "Hide
// the panel ⌥0". It follows the focused email. An invite's day (MV4-3) shows Today on
// that date until the email changes, a view is picked or ⌥ is pressed. `t` and `n` land
// here: the task made opens in Task (its failure says so with Retry), the note made in
// Note on Notes' own editor.

import { ArrowLeft, PanelRightClose, WifiOff } from "lucide-react";
import {
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { RightPanel } from "@/components/app/right-panel";
import { Button } from "@/components/ui/button";
import { isMacPlatform } from "@/lib/hotkeys/use-app-hotkeys";
import type { MailAccount, MailEngine, MailThreadRow } from "@/lib/runtime.types.mail-engine";
import { undoToast } from "@/lib/undo-toast";
import { useAuth } from "@/providers/auth-provider";

import { WorkspaceContext } from "../../workspaces/workspace-context";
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
import { readerExcerpt } from "./frame-selection";
import { groupSenderFor, isGroupedSender, useGroupedSenders } from "./grouped-senders";
import { type ProjectHint, useLinkSuggestion } from "./link-suggest";
import { offlineNow } from "./offline";
import { type V4ContactState, V4ContactView } from "./panel-contact";
import { usePanelIds, type V4PanelFollow } from "./panel-follow";
import { PanelBanner, PanelBody } from "./panel-kit";
import {
  dayHeading,
  dayHours,
  dayNote,
  excerptOf,
  factsFromLinks,
  isPermissionRefusal,
  NO_FACTS,
  noteBodyFor,
  personFromContacts,
  recentWith,
  strangerFrom,
  type V4PanelFacts,
  type V4PanelPerson,
  type V4PanelTask,
} from "./panel-model";
import { V4NoteView, type V4PanelNote } from "./panel-note";
import { type Read, useRead, useRow } from "./panel-reads";
import { emailV4PanelViews } from "./panel-views-v4";
import { V4DetailsView, type V4TaskState, V4TaskView } from "./panel-work";
import { useAgentHistory } from "./use-agent-history";
import type { V4ReaderWorld } from "./use-reader-extras";
import { useV4Work } from "./use-v4-work";

const NO_MAIL: MailWithPerson = { rows: [], messages: [] };
const TASK_FAILED = "Task couldn't be created. Tasks didn't answer.";
const NOTE_FAILED = "Note couldn't be made. Notes didn't answer.";
/** A refusal is about you, not the other module (Tasks and Notes answered: no). */
const TASK_REFUSED = "You can't add tasks in this workspace.";
const NOTE_REFUSED = "You can't add notes in this workspace.";

/** The email's other person: the newest sender who isn't you; on mail only you wrote
 *  (Sent, #sent-late), the person it went to. Never you: a draft to no one has none. */
export function senderOf(row: MailThreadRow | null, self: readonly string[]) {
  if (!row) return null;
  const mine = new Set(self.map((a) => a.toLowerCase()));
  const other = (p: Sender) => !!p.email && !mine.has(p.email.toLowerCase());
  const senders = row.senders ?? [];
  return [...senders].reverse().find(other) ?? row.to?.find(other) ?? null;
}

type Sender = { name: string; email: string };

export type ContactInputs = {
  threadId: string | null;
  sender: Sender | null;
  row: MailThreadRow | null;
  /** The row was read (it may be null: an email it can't read). */
  rowRead: boolean;
  world: V4ReaderWorld;
  who: Read<MailWho | null>;
  detail: Read<Parameters<typeof personFromContacts>[2]>;
  mail: readonly MailThreadRow[];
  self: readonly string[];
  /** A New email is being written: `sender` is its first To person (call 159). */
  writing?: boolean;
};

/** Who the email is from: the fixture's stand-in, or Contacts' answer once it's here. */
function personFor(x: ContactInputs & { sender: Sender }): V4PanelPerson | "loading" | "error" {
  if (x.world.panel.fixture)
    return x.world.panel.person(x.sender.email) ?? strangerFrom(x.sender, x.row);
  if (x.who.state === "loading" || x.who.state === "error") return x.who.state;
  if (!x.who.value) return strangerFrom(x.sender, x.row);
  return personFromContacts(x.sender, x.who.value, x.detail.value, x.self);
}

export function contactState(x: ContactInputs): V4ContactState {
  if (x.writing && !x.sender) return { kind: "writing" };
  if (!x.threadId && !x.writing) return { kind: "none" };
  const sender = x.sender;
  // Read and no one else on it: a quiet line, not a skeleton that never resolves.
  if (!sender) return x.rowRead ? { kind: "nobody" } : { kind: "loading" };
  const lab = x.world.panel.contactState;
  const person = lab ?? personFor({ ...x, sender });
  if (person === "loading") return { kind: "loading" };
  if (person === "error") return { kind: "error", name: sender.name || sender.email };
  // A contact's own email is on screen; an unknown or automated sender's mail includes it.
  const keepOpen = !person.contact || person.automated;
  return { kind: "person", person, mail: recentWith(x.mail, x.threadId, keepOpen) };
}

/** Contact's reads: Contacts by address (re-read as Contacts changes), and the mail. */
function usePanelContact(
  a: UseV4PanelArgs,
  x: {
    threadId: string | null;
    row: MailThreadRow | null;
    rowRead: boolean;
    sender: Sender | null;
    writing: boolean;
  },
) {
  const { row, rowRead, sender } = x;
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
    threadId: x.threadId,
    sender,
    row,
    rowRead,
    world: a.world,
    who,
    detail,
    mail: mail.rows,
    self: a.base.selfAddresses,
    writing: x.writing,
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
  // A teammate's task is theirs to tick: the check shows its state but doesn't change it.
  const theirs = !!task?.assignee && !task.assignee.you;
  const complete = () => {
    if (!task || !threadId || theirs) return;
    const next = !task.done;
    const id = task.id;
    const markEmail = next && alsoDone;
    setPending((m) => ({ ...m, [id]: next }));
    // The email goes Done only once Tasks took the change; a refusal clears the check.
    const settle = (ok: boolean) => {
      if (!ok) return setPending(({ [id]: _asked, ...rest }) => rest);
      if (markEmail) a.done(threadId);
    };
    if (id.startsWith("fixture:")) return settle(true);
    const asked = a.completeTask ? a.completeTask(id, next) : false;
    if (typeof asked === "boolean") settle(asked);
    else void asked.then(settle, () => settle(false));
  };
  const setAlsoDone = (on: boolean) => {
    if (task) setAlso((m) => ({ ...m, [task.id]: on }));
  };
  return { task, state, alsoDone, setAlsoDone, complete: theirs ? undefined : complete };
}

const clockOf = (ms: number) => {
  const d = new Date(ms);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** `t` and `n` in v4: the task made opens in Task, the note made in Note. `t` on an
 *  email that already has a task opens that task instead of making a second one. */
function usePanelGestures(
  a: UseV4PanelArgs,
  /** The open email's task, as the panel knows it (links, or the lab's facts). */
  openHasTask: boolean,
  workspaceId: string | null,
) {
  const { store, base, spine, world } = a;
  const [notes, setNotes] = useState<Record<string, V4PanelNote>>({});
  // The note `n` just made takes the keyboard once: not again as you move through the list.
  const [focus, setFocus] = useState<{ threadId: string; noteId: string } | null>(null);
  const backTo = useRef<MailPanelView>("contact");
  // The email on screen when an answer lands: the panel follows only that one.
  const open = useRef(base.threadId);
  const hasTask = useRef(openHasTask);
  useLayoutEffect(() => {
    open.current = base.threadId;
    hasTask.current = openHasTask;
  });
  // Another email opened: the note no longer takes the keyboard when you come back.
  const [seen, setSeen] = useState(base.threadId);
  if (seen !== base.threadId) {
    setSeen(base.threadId);
    if (focus) setFocus(null);
  }
  // One `t` at a time per email, so a quick second press can't make a second task.
  const making = useRef(new Set<string>());
  const show = (id: string, view: MailPanelView) => {
    if (open.current === id) showMailPanel(store, view);
  };
  const noteKey = (id: string) => `${workspaceId ?? ""}:${id}`;

  /** A task already linked to the email (the open one's facts, else its links). */
  const taskThere = async (id: string): Promise<boolean> => {
    if (id === open.current && hasTask.current) return true;
    const links = await (spine ? spine.linksFor(id).catch(() => []) : Promise.resolve([]));
    return links.some((l) => l.entity.type === "task");
  };

  const makeTask = (id: string) => {
    const fail = (err?: unknown) =>
      isPermissionRefusal(err)
        ? toast.error(TASK_REFUSED, { id: "mail-task" })
        : toast.error(TASK_FAILED, {
            id: "mail-task",
            action: { label: "Retry", onClick: () => makeTask(id) },
          });
    if (world.panel.taskFails) return fail();
    if (!spine || making.current.has(id)) return;
    making.current.add(id);
    void (async () => {
      try {
        if (await taskThere(id)) return show(id, "task");
        const r = await base.rowOf(id);
        if (!r) return;
        const res = await spine.convert(r);
        bumpThreadLinks();
        show(id, "task");
        undoToast("Task made", {
          id: "mail-task",
          onUndo: () => void res.undo().then(bumpThreadLinks, () => {}),
        });
      } catch (err) {
        fail(err);
      } finally {
        making.current.delete(id);
      }
    })();
  };

  const forget = (key: string) => setNotes(({ [key]: _gone, ...rest }) => rest);

  const makeNote = (id: string) => {
    if (!spine) return;
    const quote = readerExcerpt(id);
    const retry = () => makeNote(id);
    const key = noteKey(id);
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
          [key]: {
            threadId: id,
            noteId,
            title: cleanTaskTitle(r.subject),
            quote,
            place: "Inbox",
            titleLine: !quote,
          },
        }));
        if (open.current === id) setFocus({ threadId: id, noteId });
        show(id, "note");
        undoToast("Note made", {
          onUndo: () =>
            void res.undo().then(
              () => (bumpThreadLinks(), forget(key)),
              () => {},
            ),
        });
      } catch (err) {
        if (isPermissionRefusal(err)) toast.error(NOTE_REFUSED);
        else toast.error(NOTE_FAILED, { action: { label: "Retry", onClick: retry } });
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
  /** The note `n` made for this email, kept per workspace. */
  const madeFor = (threadId: string | null) => (threadId ? notes[noteKey(threadId)] : undefined);
  return { onKey, madeFor, focus, backTo };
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
  /** Marks a Tasks task done or not; false (now or once it settles) when Tasks didn't
   *  take the change (it doesn't have the task, or refused the write). */
  completeTask?: (taskId: string, done: boolean) => boolean | Promise<boolean>;
  /** The reader's ⋯ actions (Block, for an automated sender). */
  more?: ReaderMoreActions | null;
  /** Unsubscribe from a sender (the Subscriptions page's). */
  unsubscribe?: (email: string, threadIds: string[]) => Promise<void> | void;
  /** The shell's cursor beside `base.threadId`: open or not, and the first row (159). */
  follow?: V4PanelFollow;
  /** While a New email is written, its first To person (null before one); else undefined. */
  writingTo?: Sender | null;
  /** "Link to {project}" for a sender's domain (call 169); the fixture's stands in. */
  suggestProject?: (address: string) => ProjectHint | null;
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
  made: V4PanelNote | undefined,
  facts: V4PanelFacts,
): V4PanelNote | null {
  if (!threadId) return null;
  if (made) return made;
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
  /** That person's grouped senders: one already grouped isn't offered again. */
  grouped: ReturnType<typeof useGroupedSenders>;
  /** The note `n` just made for this email: its editor takes the keyboard. */
  focusNote: { threadId: string; noteId: string } | null;
  /** "Link to {project}" (call 169). */
  suggestion: ReturnType<typeof useLinkSuggestion>;
};

const openStandIn = (what: string) => () => toast(`The lab's ${what} isn't in Moduo.`);

function contactView(c: ViewsCtx) {
  const { a, contact, row, sender } = c;
  const person = contact.state.kind === "person" ? contact.state : null;
  const address = sender?.email ?? null;
  const fixture = a.world.panel.fixture;
  const more = a.more;
  const unsubscribe = a.unsubscribe;
  const hint = c.suggestion.hint;
  const threadId = c.threadId;
  return (
    <V4ContactView
      state={contact.state}
      suggestion={
        hint && threadId
          ? {
              label: hint.label,
              onLink: () => a.onIntent("email.link", [threadId]),
              onDismiss: c.suggestion.dismiss,
            }
          : null
      }
      nowMs={c.nowMs}
      offline={c.account?.syncState === "offline"}
      actions={{
        onAddContact: a.base.onAddContact,
        onOpenContact: fixture ? openStandIn("contact") : a.base.onOpenContact,
        // The fixture's open work has no Tasks rows behind it.
        onOpenTask: fixture ? undefined : a.base.onOpenTask,
        onOpenThread: a.base.onOpenThread,
        onGroupSender:
          address && isGroupedSender(c.grouped, address)
            ? undefined
            : (email, name) => {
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
  const focus = c.focusNote;
  return (
    <V4NoteView
      note={c.note}
      editor={!!c.a.spine}
      noteKey="n"
      takeFocus={!!focus && focus.threadId === c.threadId && focus.noteId === c.note?.noteId}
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

/** Which email the panel reads and who Contact shows (call 159): the views read on the
 *  settled email (a held j reads none of the rows it passes) while `t` and `n` act on
 *  the live one; Contact alone may follow the first row, or a New email's To person. */
function usePanelSubject(a: UseV4PanelArgs) {
  const { base } = a;
  const pick = usePanelIds(base.threadId, a.follow, a.writingTo);
  const threadId = pick.threadId;
  const r = threadId === base.threadId ? a : { ...a, base: { ...base, threadId } };
  const rowRead = useRow(a.enabled ? pick.readId : null, base.rowOf, a.version, a.engine);
  const read = rowRead?.row ?? null;
  const contactRow = pick.writing ? null : read;
  const sender = pick.writing ? (a.writingTo ?? null) : senderOf(read, base.selfAddresses);
  const contact = usePanelContact(r, {
    threadId: pick.contactId,
    row: contactRow,
    rowRead: !!rowRead,
    sender,
    writing: pick.writing,
  });
  return { pick, threadId, r, read, row: threadId ? read : null, contactRow, sender, contact };
}

/** "Link to {project}" for the email on show (call 169). */
function usePanelSuggestion(
  a: UseV4PanelArgs,
  s: ReturnType<typeof usePanelSubject>,
  linked: boolean,
  who: { userId: string | null; workspaceId: string | null },
) {
  const state = s.contact.state;
  const person = state.kind === "person" ? state.person : null;
  return useLinkSuggestion({
    ...who,
    threadId: s.pick.writing ? null : s.threadId,
    email: person?.email ?? null,
    automated: !person || person.automated,
    self: a.base.selfAddresses,
    linked,
    suggest: a.world.panel.fixture ? a.world.panel.suggestProject : a.suggestProject,
  });
}

export function useV4Panel(a: UseV4PanelArgs) {
  const { store, base, world, enabled } = a;
  const mac = isMacPlatform();
  const nowMs = a.now();
  const subject = usePanelSubject(a);
  const { threadId, r, read, row, contactRow, sender, contact } = subject;
  const day = useInviteDay(store, enabled ? a.day : null);
  const panel = useMailStore((s) => s.panel, store);
  const accounts = useMailStore((s) => s.accounts, store);
  const linked = useThreadLinks(base.links, enabled ? threadId : null);
  const fixtureFacts = threadId && world.panel.fixture ? world.panel.facts(threadId) : null;
  const { userId } = useAuth();
  const grouped = useGroupedSenders(userId);
  // History is the agents' queue's (MV4-11), whatever the links say.
  const history = useAgentHistory(a.engine, enabled ? threadId : null, a.version, userId, nowMs);
  const known = factsFromLinks(linked, base.taskFor) ?? fixtureFacts ?? NO_FACTS;
  const facts = history ? { ...known, history } : known;
  const task = usePanelTask(r, facts, row);
  const privateNote = usePrivateNote(a.engine, threadId, enabled);
  const workspaceId = useContext(WorkspaceContext)?.selectedWorkspaceId ?? null;
  // The live email's task only: a settling one's facts aren't about it.
  const gestures = usePanelGestures(a, !!facts.task && r === a, workspaceId);
  const work = usePanelWork(r, row, linked, contact.state);
  const suggestion = usePanelSuggestion(a, subject, !!facts.project, { userId, workspaceId });
  const onKey = (intent: MailKeyId, ids: string[]) =>
    gestures.onKey(intent, ids) || work.onKey(intent, ids);

  const ctx: ViewsCtx = {
    a,
    nowMs,
    threadId,
    row: contactRow,
    sender,
    account: accounts.find((acc) => acc.id === read?.accountId) ?? null,
    contact,
    task,
    facts,
    privateNote,
    note: noteFor(threadId, gestures.madeFor(threadId), facts),
    day,
    onKey: gestures.onKey,
    userId,
    grouped,
    focusNote: gestures.focus,
    suggestion,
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
  /** What `l` offers first on the email (its "Link to {project}"). */
  const suggestedFor = (id: string) => {
    const hint = id === threadId ? suggestion.hint : null;
    // A project's registry type is Tasks' `bucket` (as the picker's own rows carry it).
    return hint ? { type: "bucket", id: hint.id, label: hint.label } : null;
  };
  return { card, onKey, sheets: work.sheets, suggestedFor };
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

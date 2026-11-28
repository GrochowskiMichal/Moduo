// Mail v4's right card (specs/mail-v4.md §8, MV4-5; #contact, #switcher, #today, #task,
// #details, #note and the 2a:panel frames): the app's RightPanel with Mail v4's views,
// Contact ⌥1 (first), Today ⌥2, Task ⌥3, Details ⌥4 and Note ⌥5 ("after n"), then "Hide
// the panel ⌥0". It follows the focused email. An invite's day (MV4-3) shows Today on
// that date until the email changes, a view is picked or ⌥ is pressed. `t` and `n` land
// here: the task made opens in Task (its failure says so with Retry), the note made in
// Note on Notes' own editor.

import { ArrowLeft, PanelRightClose } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { RightPanel } from "@/components/app/right-panel";
import { Button } from "@/components/ui/button";
import { isMacPlatform } from "@/lib/hotkeys/use-app-hotkeys";
import type { MailEngine, MailThreadRow } from "@/lib/runtime.types.mail-engine";
import { undoToast } from "@/lib/undo-toast";

import type { MailSpineCommands, MailThreadLink } from "../commands/spine";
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
import type { MailTaskDetail } from "../panels/task-view";
import type { TodayEvent } from "../panels/today-events";
import { TodayDayGrid } from "../panels/today-panel";
import { bumpThreadLinks, useThreadLinks } from "../reader/thread-links";
import type { MailWho } from "../reader/who-card";
import type { MailPanelView, MailStore } from "../store/mail-store";
import { useMailStore } from "../store/use-mail-store";
import { groupSender } from "./grouped-senders";
import { type V4ContactState, V4ContactView } from "./panel-contact";
import { PanelBody } from "./panel-kit";
import {
  companyKindFor,
  dayHeading,
  dayHours,
  dayNote,
  firstName,
  isAutomatedSender,
  NO_FACTS,
  noteBodyFor,
  recentWith,
  selectionIn,
  type V4PanelFacts,
  type V4PanelPerson,
  type V4PanelTask,
} from "./panel-model";
import { V4NoteView, type V4PanelNote } from "./panel-note";
import { emailV4PanelViews } from "./panel-views-v4";
import { V4DetailsView, type V4TaskSource, type V4TaskState, V4TaskView } from "./panel-work";
import type { V4ReaderWorld } from "./use-reader-extras";

const NO_MAIL: MailWithPerson = { rows: [], messages: [] };
const TASK_FAILED = "Task couldn't be created. Tasks didn't answer.";

/** One async read keyed by `key`, with its state: loading, failed, or its value. */
function useRead<T>(key: string | null, read: (() => Promise<T>) | null, again: number) {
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
    void go().then(
      (value) => !gone && setGot({ key: `${key}#${again}`, ok: true, value }),
      () => !gone && setGot({ key: `${key}#${again}`, ok: false, value: null }),
    );
    return () => {
      gone = true;
    };
  }, [key, has, again]);
  if (!key || !has) return { state: "idle" as const, value: null };
  if (!got || got.key !== `${key}#${again}`) return { state: "loading" as const, value: null };
  return got.ok
    ? { state: "ready" as const, value: got.value }
    : { state: "error" as const, value: null };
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

/** The email's other person: the newest sender who isn't you. */
function senderOf(row: MailThreadRow | null, self: readonly string[]) {
  if (!row) return null;
  const mine = new Set(self.map((a) => a.toLowerCase()));
  const senders = row.senders ?? [];
  return (
    [...senders].reverse().find((s) => !mine.has(s.email.toLowerCase())) ?? senders.at(-1) ?? null
  );
}

/** Contacts' facts as Contact shows them (the who-card's and the side panel's reads). */
function personFromContacts(
  sender: { name: string; email: string },
  who: MailWho,
  detail: {
    tasks: { id: string; title: string; due: string | null }[];
    meetings: { id: string; title: string; when: string }[];
  } | null,
  self: readonly string[],
): V4PanelPerson {
  const meeting = detail?.meetings[0] ?? null;
  return {
    name: who.name || sender.name || sender.email,
    email: sender.email,
    role: who.role,
    company: who.company,
    companyKind: who.company ? companyKindFor(sender.email, self) : null,
    contact: true,
    automated: false,
    contactId: who.contactId,
    openWork: detail?.tasks ?? [],
    openCount: detail ? detail.tasks.length : who.openTasks,
    nextMeeting: meeting
      ? { id: meeting.id, title: meeting.title, when: meeting.when }
      : who.nextMeeting
        ? { id: null, title: "Next meeting", when: who.nextMeeting }
        : null,
    companyPeople: null,
  };
}

/** A sender Contacts doesn't know: a person to add, or an automated sender. */
function stranger(
  sender: { name: string; email: string },
  row: MailThreadRow | null,
): V4PanelPerson {
  return {
    name: sender.name.trim() || sender.email,
    email: sender.email,
    role: null,
    company: null,
    companyKind: null,
    contact: false,
    automated: isAutomatedSender(sender.email, row),
    contactId: null,
    openWork: [],
    openCount: 0,
    nextMeeting: null,
    companyPeople: null,
  };
}

/** The real modules' facts about the email: its links, with the linked task from Tasks. */
function factsFromLinks(
  links: readonly MailThreadLink[],
  taskFor: ((taskId: string) => MailTaskDetail | null) | undefined,
): V4PanelFacts | null {
  if (links.length === 0) return null;
  const of = (type: string) => links.filter((l) => l.entity.type === type);
  const t = of("task")[0];
  const detail = t ? (taskFor?.(t.entity.id) ?? null) : null;
  const task: V4PanelTask | null = t
    ? {
        id: t.entity.id,
        title: detail?.title ?? t.entity.label ?? "Task",
        done: detail?.status === "Done",
        status: detail?.status ?? "To do",
        due: detail?.due ?? null,
        dueShort: detail?.due ?? null,
        assignee: null,
        project: detail?.project ?? null,
        newReplyAtMs: null,
        offline: false,
      }
    : null;
  const label = (l: MailThreadLink | undefined) => l?.entity.label ?? null;
  const project = of("project")[0];
  const event = of("calendar_event")[0];
  const note = of("note")[0];
  return {
    ...NO_FACTS,
    task,
    project: project ? { name: label(project) ?? "Project", emails: null } : null,
    people: of("contact").map((l) => ({
      name: l.entity.label ?? "Contact",
      email: l.entity.id,
      kind: "Contact" as const,
    })),
    event: event ? { title: label(event) ?? "Event", when: "" } : null,
    note: note ? { title: label(note) ?? "Note" } : null,
  };
}

/** "Ana: “Could we see two more crops of the harbour shot before Friday?”". */
function excerptOf(row: MailThreadRow | null, sender: { name: string } | null): string | null {
  const text = row?.snippet?.trim();
  if (!text) return null;
  const first = text.match(/^.*?[.?!](\s|$)/)?.[0]?.trim() ?? text;
  return sender ? `${firstName(sender.name)}: “${first}”` : `“${first}”`;
}

const clock = (ms: number) => {
  const d = new Date(ms);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};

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
  /** Calendar's events today (the Today view outside the fixture). */
  todayEvents: readonly TodayEvent[];
  spine: MailSpineCommands | null;
  /** Mail's Done on the email (Also mark the email as Done). */
  done: (threadId: string) => void;
  /** Hands a key on to the page (Link to… l). */
  onIntent: (intent: MailKeyId, threadIds: string[]) => void;
  /** Completes a Tasks task; false when Tasks doesn't have it. */
  completeTask?: (taskId: string) => boolean;
  block?: (row: MailThreadRow, sender: { name: string; email: string }) => void;
  unsubscribe?: (email: string, threadIds: string[]) => void;
};

export function useV4Panel(a: UseV4PanelArgs) {
  const { store, base, world, enabled, spine } = a;
  const day = useInviteDay(store, enabled ? a.day : null);
  const mac = isMacPlatform();
  const nowMs = a.now();
  const threadId = base.threadId;
  const panel = useMailStore((s) => s.panel, store);
  const accounts = useMailStore((s) => s.accounts, store);
  const [notes, setNotes] = useState<Record<string, V4PanelNote>>({});
  const [doneTasks, setDoneTasks] = useState<Record<string, boolean>>({});
  const [alsoDone, setAlsoDone] = useState<Record<string, boolean>>({});
  const [again, setAgain] = useState(0);
  const backTo = useRef<MailPanelView>("contact");

  const row = useRow(enabled ? threadId : null, base.rowOf, a.version, a.engine);
  const sender = senderOf(row, base.selfAddresses);
  const address = sender?.email.toLowerCase() ?? null;
  const fixturePerson = address && world.panel.fixture ? world.panel.person(address) : null;
  const realKey = enabled && address && !world.panel.fixture ? address : null;
  const whoFor = base.whoFor;
  const detailFor = base.contactDetailFor;
  const who = useRead(realKey, realKey && whoFor ? () => whoFor(realKey) : null, again);
  const detail = useRead(realKey, realKey && detailFor ? () => detailFor(realKey) : null, again);
  const mail = useMailWithPerson(a.engine, enabled ? address : null, a.version, NO_MAIL, 0);
  const linked = useThreadLinks(base.links, enabled ? threadId : null);

  const contact = ((): V4ContactState => {
    if (!threadId || !sender) return threadId ? { kind: "loading" } : { kind: "none" };
    if (world.panel.contactState === "loading") return { kind: "loading" };
    if (world.panel.contactState === "error")
      return { kind: "error", name: sender.name || sender.email };
    let person: V4PanelPerson;
    if (world.panel.fixture) person = fixturePerson ?? stranger(sender, row);
    else if (who.state === "loading") return { kind: "loading" };
    else if (who.state === "error") return { kind: "error", name: sender.name || sender.email };
    else if (who.value)
      person = personFromContacts(sender, who.value, detail.value, base.selfAddresses);
    else person = stranger(sender, row);
    const keepOpen = !person.contact || person.automated;
    return { kind: "person", person, mail: recentWith(mail.rows, threadId, keepOpen) };
  })();
  const account = accounts.find((acc) => acc.id === row?.accountId) ?? null;
  const offline = account?.syncState === "offline";

  const realFacts = factsFromLinks(linked, base.taskFor);
  const facts: V4PanelFacts =
    realFacts ?? (threadId && world.panel.fixture ? world.panel.facts(threadId) : null) ?? NO_FACTS;
  const task = facts.task
    ? { ...facts.task, done: doneTasks[facts.task.id] ?? facts.task.done }
    : null;

  // The private note (45 a): kept on this computer by the engine, when it can.
  // Values first, never `x!.prop` in a closure (docs/gotchas/email.md, React Compiler).
  const engine = a.engine;
  const readNote = engine?.threadNote?.bind(engine) ?? null;
  const saveNote = engine?.setThreadNote?.bind(engine) ?? null;
  const canNote = !!readNote && !!saveNote;
  const [noteSaved, setNoteSaved] = useState(0);
  const noteKey = enabled && canNote && threadId ? threadId : null;
  const noteRead = useRead<string | null>(
    noteKey ? `${noteKey}:${noteSaved}` : null,
    noteKey && readNote ? () => readNote(noteKey) : null,
    0,
  );

  // ── t and n ────────────────────────────────────────────────────────────────
  const makeTask = (id: string) => {
    const fail = () =>
      toast.error(TASK_FAILED, {
        id: "mail-task",
        action: { label: "Retry", onClick: () => makeTask(id) },
      });
    if (world.panel.taskFails) {
      fail();
      return;
    }
    if (!spine) return;
    void base.rowOf(id).then(async (r) => {
      if (!r) return;
      try {
        const res = await spine.convert(r);
        bumpThreadLinks();
        showMailPanel(store, "task");
        undoToast("Task made", {
          id: "mail-task",
          onUndo: () => void res.undo().then(bumpThreadLinks, () => {}),
        });
      } catch {
        fail();
      }
    });
  };

  const makeNote = (id: string) => {
    if (!spine) return false;
    const quote = selectionIn(document.querySelector("[data-reader-v4]"));
    void base.rowOf(id).then(async (r) => {
      if (!r) return;
      try {
        const res = await spine.note(r, { body: noteBodyFor(quote) });
        const noteId = res.plan.noteId;
        bumpThreadLinks();
        if (!noteId) return;
        const shown = store.getState().panel;
        if (shown && shown !== "note") backTo.current = shown;
        setNotes((m) => ({
          ...m,
          [id]: { threadId: id, noteId, title: cleanTaskTitle(r.subject), quote, place: "Inbox" },
        }));
        showMailPanel(store, "note");
        undoToast("Note made", {
          onUndo: () =>
            void res.undo().then(
              () => {
                bumpThreadLinks();
                setNotes((m) => {
                  const { [id]: _gone, ...rest } = m;
                  return rest;
                });
              },
              () => {},
            ),
        });
      } catch (e) {
        toast.error(e instanceof Error && e.message ? e.message : "Note couldn't be made.");
      }
    });
    return true;
  };

  /** v4's t and n; true when it took the key. */
  const onKey = (intent: MailKeyId, threadIds: string[]): boolean => {
    if (!enabled) return false;
    const id = threadIds[0];
    if (!id) return false;
    if (intent === "email.convert" && threadIds.length === 1) {
      if (!spine && !world.panel.taskFails) return false;
      makeTask(id);
      return true;
    }
    if (intent === "email.note" && threadIds.length === 1) return makeNote(id);
    return false;
  };

  // ── the views ──────────────────────────────────────────────────────────────
  const taskState: V4TaskState = !threadId
    ? { kind: "none" }
    : task
      ? {
          kind: "task",
          task,
          source: {
            subject: row?.subject ?? "",
            excerpt: excerptOf(row, sender),
            newReplyAt: task.newReplyAtMs ? clock(task.newReplyAtMs) : null,
          } satisfies V4TaskSource,
        }
      : { kind: "no-task" };
  const taskId = task?.id ?? null;
  const also = taskId ? (alsoDone[taskId] ?? true) : true;
  const completeTask = () => {
    if (!task || !threadId) return;
    const real = !task.id.startsWith("fixture:");
    if (real && a.completeTask && !a.completeTask(task.id)) return;
    const nowDone = !task.done;
    setDoneTasks((m) => ({ ...m, [task.id]: nowDone }));
    if (nowDone && also) a.done(threadId);
  };

  const events = world.panel.fixture
    ? world.calendar.eventsOn(nowMs)
    : a.todayEvents.filter((e) => !e.allDay);
  const hours = dayHours(events);
  const note = threadId ? (notes[threadId] ?? null) : null;
  const key = (n: number) => (mac ? `⌥${n}` : `Alt ${n}`);

  const views: Record<string, () => ReactNode> = {
    contact: () => (
      <V4ContactView
        state={contact}
        nowMs={nowMs}
        offline={offline}
        actions={{
          onAddContact: base.onAddContact,
          onOpenContact: base.onOpenContact,
          // The fixture's open work has no Tasks rows behind it.
          onOpenTask: world.panel.fixture ? undefined : base.onOpenTask,
          onOpenThread: base.onOpenThread,
          onGroupSender: (email, name) => {
            groupSender(email);
            toast(`Mail from ${name} is grouped in the Inbox`);
          },
          onUnsubscribe:
            a.unsubscribe && address && contact.kind === "person"
              ? () =>
                  a.unsubscribe?.(
                    address,
                    contact.mail.map((r) => r.threadId),
                  )
              : undefined,
          onBlock: a.block && row && sender ? () => a.block?.(row, sender) : undefined,
          onRetry: () => setAgain((n) => n + 1),
        }}
      />
    ),
    today: () =>
      day ? (
        <div className="pane-scroll h-full overflow-y-auto">{day.body}</div>
      ) : (
        <PanelBody view="today">
          <TodayDayGrid
            heading={dayHeading(nowMs)}
            note={dayNote(events, nowMs, nowMs)}
            fromHour={hours.from}
            toHour={hours.to}
            events={events.map((e, i) => ({
              id: `${i}:${e.startMs}`,
              title: e.title,
              startMs: e.startMs,
              endMs: e.endMs,
              look: "kind" in e && e.kind === "focus" ? ("focus" as const) : undefined,
            }))}
          />
        </PanelBody>
      ),
    task: () => (
      <V4TaskView
        state={taskState}
        alsoDone={also}
        onAlsoDone={(on) => taskId && setAlsoDone((m) => ({ ...m, [taskId]: on }))}
        onComplete={completeTask}
        onOpenTask={
          taskId && !taskId.startsWith("fixture:") && base.onOpenTask
            ? () => base.onOpenTask?.(taskId)
            : taskId && world.panel.fixture
              ? () => toast("The lab's task isn't in Tasks.")
              : undefined
        }
        onMakeTask={threadId ? () => onKey("email.convert", [threadId]) || undefined : undefined}
        makeKey="t"
        selfName={account?.displayName || account?.address || "You"}
      />
    ),
    details: () => (
      <V4DetailsView
        facts={{ ...facts, task }}
        open={!!threadId}
        note={
          canNote && threadId && noteRead.state === "ready"
            ? {
                key: threadId,
                text: (noteRead.value as string | null) ?? "",
                onSave: (text) => {
                  if (!saveNote) return;
                  void saveNote(threadId, text).then(
                    () => setNoteSaved((n) => n + 1),
                    () => toast.error("Couldn't save your note."),
                  );
                },
              }
            : null
        }
        onLink={threadId ? () => a.onIntent("email.link", [threadId]) : undefined}
        onOpenTask={
          taskId && !taskId.startsWith("fixture:") && base.onOpenTask
            ? () => base.onOpenTask?.(taskId)
            : () => showMailPanel(store, "task")
        }
        linkKey="l"
      />
    ),
    note: () => (
      <V4NoteView
        note={note}
        editor={!!spine}
        noteKey="n"
        onOpenInNotes={(id) => base.onOpenItem?.("note", id)}
      />
    ),
  };

  const shown = day ? "today" : (panel ?? mailPanelComeback(store));
  const card = (
    <div data-mail-panel={shown} className="flex h-full min-h-0 flex-col">
      <RightPanel
        module="email"
        viewDefs={emailV4PanelViews}
        activeId={shown}
        title={day && shown === "today" ? day.title : undefined}
        onChange={(id) => showMailPanel(store, id as MailPanelView)}
        onHide={() => toggleMailPanel(store)}
        hideItem={{ label: "Hide the panel", shortcut: key(0), icon: PanelRightClose }}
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
  return { card, onKey };
}

/** The panel's card with the invite's day ended by a new email, a picked view or ⌥. */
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

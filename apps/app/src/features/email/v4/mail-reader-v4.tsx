// Mail v4's reader (specs/mail-v4.md §3; #reader, #split, #reader-long, #newsletter,
// #invite, #finished, 2a:reader-*): the toolbar on the email, then in one centred
// column the subject, the one line under it (the summary, Why here, the invite bar,
// a newsletter's lines, a teammate's finished task), the conversation and the reply.
// Split with nothing open says so with its two keys.

import { type ReactNode, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";

import { Kbd } from "@/components/ui/kbd";
import type {
  MailAccount,
  MailEngine,
  MailExplain,
  MailInviteInfo,
  MailRsvp,
  MailRsvpScope,
  MailThread,
} from "@/lib/runtime.types.mail-engine";
import { useTimeRegion } from "@/lib/time-region";
import { cn } from "@/lib/utils";

import type { MailtoPrefill } from "../compose/mailto";
import type { MailBehavior } from "../engine/behavior";
import { useAttachmentFiles } from "../reader/engine-reader";
import type { ReaderSendNotes } from "../reader/mail-reader";
import type { MessageAction } from "../reader/message-card";
import { useOriginalColours } from "../reader/original-colours";
import { isDarkTheme } from "../reader/reader-format";
import { useSendNote } from "../reader/send-note";
import { type ReaderLinks, useThreadLinks } from "../reader/thread-links";
import { explainWhy, tabName, type WhyNames } from "../reader/why-here";
import { type V4InviteApi, V4InviteBar } from "./invite-bar";
import { V4LateLine, V4SendNote } from "./outbox-lines";
import { V4Conversation, type V4ConversationApi } from "./reader-conversation";
import { FinishedLine, NewsletterLines, SummaryLine, WhyLine } from "./reader-lines";
import { inviteDay, neighbours, positionText, summaryFromLinks, summaryText } from "./reader-model";
import { type V4ReaderAction, V4ReaderToolbar } from "./reader-toolbar";
import type { V4CalendarEvent, V4ReaderWorld } from "./use-reader-extras";
import { useReaderThread } from "./use-reader-thread";

/** What the keys ask of the open reader: `o`, and y / ⇧Y / ⇧N on an invite. */
export type V4ReaderApi = {
  expandAll(): void;
  /** True when an invite took the answer. */
  answer(a: MailRsvp): boolean;
};

/** Today on the invite's date, for the right panel (MV4-5 folds it into Today). */
export type V4InviteDay = {
  key: string;
  title: string;
  heading: string;
  /** Calendar's events for the day were read: the count and free time can be said (E6). */
  eventsKnown: boolean;
  events: {
    id: string;
    title: string;
    startMs: number;
    endMs: number;
    look?: "focus" | "ghost" | "clash";
  }[];
};

export type MailReaderV4Props = {
  engine: MailEngine | null;
  threadId: string | null;
  version: number;
  behavior: Pick<MailBehavior, "remoteImages" | "trackerBlocking">;
  accounts: readonly MailAccount[];
  selfAddresses: readonly string[];
  contacts: ReadonlySet<string>;
  now: () => number;
  /** Full: the toolbar's Back and "1 of 7". */
  full: boolean;
  backLabel: string;
  /** Opened from Sent: the toolbar has Send again and Forward (#sent-late). */
  sent?: boolean;
  onBack: () => void;
  /** The list's order, for "1 of 7", previous and next, and read-ahead. */
  ids: readonly string[];
  onGo: (threadId: string) => void;
  world: V4ReaderWorld;
  links: ReaderLinks | null;
  /** Opened from Archive: a teammate's finished task offers no Done. */
  done: boolean;
  onAction: (action: V4ReaderAction, thread: MailThread) => void;
  onMessageAction: (action: MessageAction, threadId: string, messageId: string) => void;
  onOpenDetails: () => void;
  onOpenTask?: (threadId: string) => void;
  why: { names: WhyNames; onEditRule: () => void; onMoveToPersonal?: (address: string) => void };
  onConnectCalendar: () => void;
  /** Absent hides "Remove from calendar" on a cancelled invite (E9). */
  onRemoveFromCalendar?: (threadId: string) => void;
  /** A mailto: link in an email opens a new email (E1); absent, the system's mail app. */
  onMailto?: (prefill: MailtoPrefill) => void;
  sendNotes: ReaderSendNotes | null;
  composer?: ReactNode;
  apiRef?: { current: V4ReaderApi | null };
  onInviteDay: (day: V4InviteDay | null) => void;
  detailsKey: string;
  /** Anchored under the toolbar like its ⋯ menu: Schedule's guests step (⇧M). */
  toolbarAside?: ReactNode;
};

function NothingOpen() {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <h3 className="text-base font-medium text-muted-foreground">Nothing open</h3>
      <div className="flex gap-4 text-xs text-subtle-foreground">
        <span className="flex items-center gap-1">
          <Kbd>j</Kbd> <Kbd>k</Kbd> move
        </span>
        <span className="flex items-center gap-1">
          <Kbd>↵</Kbd> open
        </span>
      </div>
    </div>
  );
}

function useExplain(engine: MailEngine | null, thread: MailThread | null, version: number) {
  const [got, setGot] = useState<{ key: string; why: MailExplain | null } | null>(null);
  const threadId = thread?.row.threadId ?? null;
  const tab = thread?.row.tab ?? "personal";
  const key = `${threadId}:${version}`;
  const on = !!threadId && tab !== "personal" && tab !== "newsletters" && !!engine?.explainThread;
  useEffect(() => {
    if (!on || !engine?.explainThread || !threadId) return;
    let gone = false;
    void engine.explainThread(threadId).then(
      (why) => !gone && setGot({ key, why }),
      () => !gone && setGot({ key, why: null }),
    );
    return () => {
      gone = true;
    };
  }, [on, engine, threadId, key]);
  return on && got?.key === key ? got.why : null;
}

function useInvite(engine: MailEngine | null, thread: MailThread | null, version: number) {
  const [got, setGot] = useState<{ key: string; info: MailInviteInfo | null } | null>(null);
  const threadId = thread?.row.threadId ?? null;
  const messageId = thread
    ? ([...thread.messages].reverse().find((m) => m.hasInvite)?.id ?? null)
    : null;
  const key = `${threadId}:${messageId}:${version}`;
  useEffect(() => {
    if (!engine?.getInvite || !threadId || !messageId) return;
    let gone = false;
    void engine.getInvite(threadId, messageId).then(
      (info) => !gone && setGot({ key, info }),
      () => !gone && setGot({ key, info: null }),
    );
    return () => {
      gone = true;
    };
  }, [engine, threadId, messageId, key]);
  // Keep the last answer on screen while a re-read is on its way (no flash).
  const info = got && got.key.startsWith(`${threadId}:${messageId}:`) ? got.info : null;
  return { info, messageId };
}

const overlaps = (e: { startMs: number; endMs: number }, i: { startMs: number; endMs: number }) =>
  e.startMs < i.endMs && e.endMs > i.startMs;

/** The day's events with the invite drawn dashed and its clash marked. */
function inviteDayOf(
  info: MailInviteInfo,
  events: readonly V4CalendarEvent[],
  eventsKnown: boolean,
  nowMs: number,
): V4InviteDay {
  const others = events.filter((e) => e.kind !== "invite");
  const clashTitle = others.find((e) => overlaps(e, info))?.title ?? null;
  return {
    key: `${info.uid}:${info.startMs}`,
    title: inviteDay(info.startMs, true, nowMs),
    heading: inviteDay(info.startMs, false, nowMs),
    eventsKnown,
    events: [
      ...others.map((e, i) => ({
        id: `e${i}`,
        title: e.title,
        startMs: e.startMs,
        endMs: e.endMs,
        look:
          e.title === clashTitle
            ? ("clash" as const)
            : e.kind === "focus"
              ? ("focus" as const)
              : undefined,
      })),
      {
        id: "invite",
        title: info.summary,
        startMs: info.startMs,
        endMs: info.endMs,
        look: info.myStatus ? undefined : ("ghost" as const),
      },
    ],
  };
}

export function MailReaderV4(props: MailReaderV4Props) {
  if (!props.threadId) return props.full ? null : <NothingOpen />;
  return <ReaderBody key={props.threadId} {...props} />;
}

function ReaderBody(p: MailReaderV4Props) {
  const { engine, threadId, version } = p;
  const near = neighbours(p.ids, threadId);
  const { thread, loading } = useReaderThread(engine, threadId, version, [near.next, near.prev]);
  const invite = useInvite(engine, thread, version);
  const convo = useRef<V4ConversationApi | null>(null);
  const inviteApi = useRef<V4InviteApi | null>(null);
  useImperativeHandle(
    p.apiRef as React.Ref<V4ReaderApi> | undefined,
    () => ({
      expandAll: () => convo.current?.expandAll(),
      answer: (a) => inviteApi.current?.answer(a) ?? false,
    }),
    [],
  );
  useInviteDay(p, invite.info);
  if (!thread) {
    return (
      <div aria-busy={loading} className="flex-1 p-4 text-sm text-muted-foreground">
        {loading ? null : "This conversation is no longer here."}
      </div>
    );
  }
  return (
    <ReaderOpen
      p={p}
      thread={thread}
      near={near}
      invite={invite}
      convo={convo}
      inviteApi={inviteApi}
    />
  );
}

/** The right panel shows Today on the invite's date while this one is open. */
function useInviteDay(p: MailReaderV4Props, info: MailInviteInfo | null) {
  const calendar = p.world.calendar;
  const region = useTimeRegion();
  const known = calendar.eventsKnown;
  const day =
    info && calendar.connected
      ? inviteDayOf(info, known ? calendar.eventsOn(info.startMs) : [], known, p.now())
      : null;
  const dayKey = day
    ? `${day.key}:${day.events.length}:${known}:${info?.myStatus ?? ""}:${region.hour12}:${region.dateOrder}`
    : null;
  const onInviteDay = p.onInviteDay;
  const dayRef = useRef(day);
  dayRef.current = day;
  useEffect(() => {
    onInviteDay(dayKey ? dayRef.current : null);
  }, [dayKey, onInviteDay]);
  useEffect(() => () => onInviteDay(null), [onInviteDay]);
}

/** The event an invite overlaps on that day, by title. */
function clashOf(world: V4ReaderWorld, info: MailInviteInfo | null): string | null {
  if (!info || !world.calendar.connected || !world.calendar.eventsKnown) return null;
  const hit = world.calendar
    .eventsOn(info.startMs)
    .find((e) => e.kind !== "invite" && overlaps(e, info));
  return hit?.title ?? null;
}

function ToolbarFor({
  p,
  thread,
  near,
  sender,
}: {
  p: MailReaderV4Props;
  thread: MailThread;
  near: { prev: string | null; next: string | null };
  sender: { name: string; email: string } | null;
}) {
  const row = thread.row;
  const position = p.full ? positionText(p.ids, row.threadId) : null;
  const { prev, next } = near;
  const go = p.onGo;
  const original = useOriginalColours(row.threadId);
  const dark = isDarkTheme();
  return (
    <V4ReaderToolbar
      back={p.full ? { label: p.backLabel, onBack: p.onBack } : null}
      position={
        position
          ? {
              text: position,
              onPrev: prev ? () => go(prev) : undefined,
              onNext: next ? () => go(next) : undefined,
            }
          : null
      }
      onAction={(a) => p.onAction(a, thread)}
      composing={!!p.composer}
      canSetAside={!!p.engine?.setAside}
      sent={!!p.sent && sentByYou(thread, p.selfAddresses)}
      menu={{
        sender: sender ? sender.name.trim() || sender.email : null,
        pinned: row.pinned,
        unread: row.unread,
        muted: row.muted,
        sentByYou: sentByYou(thread, p.selfAddresses),
        replyAll: othersOn(thread, p.selfAddresses) > 1,
        colours: dark && thread.messages.some((m) => !!m.html) ? original : null,
      }}
    />
  );
}

/** How many people besides you are on the newest message (Reply all's audience). */
export function othersOn(thread: MailThread, self: readonly string[]): number {
  const last = thread.messages.at(-1);
  if (!last) return 0;
  const mine = new Set(self.map((a) => a.toLowerCase()));
  const people = new Set<string>();
  for (const a of [last.from, ...last.to, ...last.cc]) {
    const email = a.email.toLowerCase();
    if (email && !mine.has(email)) people.add(email);
  }
  return people.size;
}

/** The newest message is one you sent (the ⋯ menu's Send again, #sent). */
function sentByYou(thread: MailThread, self: readonly string[]): boolean {
  const last = thread.messages.at(-1);
  if (!last) return false;
  return self.some((a) => a.toLowerCase() === last.from.email.toLowerCase());
}

type OpenProps = {
  p: MailReaderV4Props;
  thread: MailThread;
  near: { prev: string | null; next: string | null };
  invite: { info: MailInviteInfo | null; messageId: string | null };
  convo: React.RefObject<V4ConversationApi | null>;
  inviteApi: React.RefObject<V4InviteApi | null>;
};

function ReaderOpen({ p, thread, near, invite, convo, inviteApi }: OpenProps) {
  const { engine } = p;
  const row = thread.row;
  // "Always" on the images bar (W12): this sender's images load now and from now on.
  const [allowed, setAllowed] = useState(false);
  const senderAllowed = allowed || !!thread.imagesAllowed;
  const setImageAllow = engine?.setImageAllow?.bind(engine);
  const nowMs = p.now();
  const files = useAttachmentFiles(engine, row.threadId, thread.messages);
  const self = useMemo(
    () => new Set(p.selfAddresses.map((a) => a.toLowerCase())),
    [p.selfAddresses],
  );
  const account = p.accounts.find((a) => a.id === row.accountId);
  const offline = account?.syncState === "offline";
  const newsletter = row.tab === "newsletters" || thread.messages.some((m) => m.listUnsubscribe);
  const proxied = thread.messages.some((m) => m.imagesProxied);
  const sender = [...thread.messages]
    .reverse()
    .find((m) => !self.has(m.from.email.toLowerCase()))?.from;
  // Values first, never `x!.prop` in a closure (docs/gotchas/email.md, React Compiler).
  const readAhead = engine?.readAhead?.bind(engine);
  const rawMessage = engine?.getRawMessage?.bind(engine);
  return (
    <div className="@container flex min-h-0 flex-1 flex-col" data-reader-v4={row.threadId}>
      <div className="relative shrink-0">
        <ToolbarFor p={p} thread={thread} near={near} sender={sender ?? null} />
        {p.toolbarAside}
      </div>
      <div className="pane-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-(--measure-thread) flex-col gap-3 px-7 pt-5 pb-10">
          <h1
            data-reader-title
            className={cn(
              "font-semibold tracking-tight text-balance break-words text-foreground",
              // A long subject wraps fully, a size down (#reader-long).
              row.subject.length > 80 ? "text-md leading-normal" : "text-xl",
            )}
          >
            {row.subject || "(no subject)"}
          </h1>
          <ReaderLines
            p={p}
            thread={thread}
            invite={invite}
            inviteApi={inviteApi}
            sender={sender ?? null}
            offline={offline}
            newsletter={newsletter}
            proxied={proxied}
            nowMs={nowMs}
          />
          <V4Conversation
            threadId={row.threadId}
            automated={row.tab === "notifications" || row.tab === "newsletters"}
            messages={thread.messages}
            nowMs={nowMs}
            self={self}
            images={(m) => ({
              policy: p.behavior.remoteImages,
              senderIsContact: p.contacts.has(m.from.email.toLowerCase()),
              senderAllowed,
              loadedForMessage: !!m.imagesProxied,
            })}
            trackerBlocking={p.behavior.trackerBlocking}
            offline={offline}
            darkSurface={isDarkTheme()}
            newsletter={newsletter}
            proxied={proxied}
            onAction={(a, id) => p.onMessageAction(a, row.threadId, id)}
            onAlwaysImages={
              setImageAllow
                ? (address) => {
                    setAllowed(true);
                    void setImageAllow(address, true).catch(() => setAllowed(false));
                  }
                : undefined
            }
            onMailto={p.onMailto}
            onRetryBody={
              readAhead ? () => void readAhead([row.threadId]).catch(() => {}) : undefined
            }
            loadOriginal={rawMessage ? (id) => rawMessage(id, row.threadId) : undefined}
            files={{
              fileUrl: files.available ? files.fileUrl : undefined,
              previewUrl: files.available ? files.previewUrl : undefined,
              onAttachment: files.available
                ? (a) => void files.ensure(a).catch(() => {})
                : undefined,
              onReveal: files.reveal,
            }}
            apiRef={convo}
          />
          {p.composer}
        </div>
      </div>
    </div>
  );
}

type LinesProps = {
  p: MailReaderV4Props;
  thread: MailThread;
  invite: { info: MailInviteInfo | null; messageId: string | null };
  inviteApi: React.RefObject<V4InviteApi | null>;
  sender: { name: string; email: string } | null;
  offline: boolean;
  newsletter: boolean;
  proxied: boolean;
  nowMs: number;
};

/** The one line under the subject and the lines that join it (§3). */
function ReaderLines(l: LinesProps) {
  return (
    <>
      <LateFor {...l} />
      <NoteLine {...l} />
      <SummaryFor {...l} />
      <WhyFor {...l} />
      <InviteFor {...l} />
      <NewsletterFor {...l} />
      <FinishedFor {...l} />
    </>
  );
}

function NoteLine({ p, thread, offline }: LinesProps) {
  const sendNotes = p.sendNotes;
  const note = useSendNote(sendNotes?.port, thread.row, sendNotes?.refreshKey ?? "");
  if (!note || !sendNotes) return null;
  // A failed reply open under the conversation says it in the composer's banner (MV4-4,
  // B7); when it isn't open here, the note says it.
  if (note.kind === "failed" && p.composer) return null;
  const provider = p.accounts.find((a) => a.id === thread.row.accountId)?.provider ?? null;
  // v4's words and its one banner style (AC33), never today's "Not sent · …" line.
  return (
    <V4SendNote
      note={note}
      offline={offline}
      provider={provider}
      onRetry={sendNotes.onRetry}
      onRemoveAndSend={sendNotes.onRemoveAndSend}
    />
  );
}

/** "Sent 40 min late: your computer was asleep at 9:00. It went at 9:40." (#sent-late) */
function LateFor({ thread }: LinesProps) {
  const late = [...thread.messages].reverse().find((m) => m.sentLate)?.sentLate ?? null;
  return late ? <V4LateLine late={late} /> : null;
}

function SummaryFor({ p, thread, invite }: LinesProps) {
  const linked = useThreadLinks(p.links, thread.row.threadId);
  const work = p.world.extras(thread.row.threadId)?.work ?? null;
  const summary = summaryText(work) ?? summaryFromLinks(linked);
  // An invite's bar takes the line's place (#invite).
  if (!summary || invite.info) return null;
  return <SummaryLine text={summary} onOpen={p.onOpenDetails} keyHint={p.detailsKey} />;
}

function WhyFor({ p, thread, sender }: LinesProps) {
  const why = useExplain(p.engine, thread, p.version);
  if (!why) return null;
  const onMove = p.why.onMoveToPersonal;
  const reason = explainWhy(why, p.why.names, sender?.name ?? "").sentence;
  return (
    <WhyLine
      tab={tabName(why.tab, why.customTabId, p.why.names.customTabs)}
      reasons={[reason]}
      onEditRule={p.why.onEditRule}
      onMoveToPersonal={onMove && sender ? () => onMove(sender.email) : undefined}
    />
  );
}

function InviteFor({ p, thread, invite, inviteApi, offline, nowMs }: LinesProps) {
  const info = invite.info;
  if (!info) return null;
  const rsvp = p.engine?.rsvp?.bind(p.engine);
  const messageId = invite.messageId;
  const threadId = thread.row.threadId;
  const remove = p.onRemoveFromCalendar;
  const answer = async (a: MailRsvp, scope: MailRsvpScope) => {
    if (!rsvp || !messageId) throw new Error("Answers aren't available here.");
    await rsvp(threadId, messageId, a, { scope });
  };
  return (
    <V4InviteBar
      info={info}
      nowMs={nowMs}
      calendar={p.world.calendar.connected}
      clash={clashOf(p.world, info)}
      offline={offline}
      onAnswer={answer}
      onConnectCalendar={p.onConnectCalendar}
      onRemoveFromCalendar={remove ? () => remove(threadId) : undefined}
      apiRef={inviteApi}
    />
  );
}

function NewsletterFor({ p, thread, newsletter, proxied }: LinesProps) {
  if (!newsletter) return null;
  const trackers = thread.messages.reduce((n, m) => n + m.trackerCount, 0);
  return (
    <NewsletterLines
      engine={p.engine}
      thread={thread}
      trackers={trackers}
      proxied={proxied}
      stats={p.world.extras(thread.row.threadId)?.newsletter ?? null}
    />
  );
}

function FinishedFor({ p, thread, nowMs }: LinesProps) {
  const finished = p.world.extras(thread.row.threadId)?.finished;
  if (!finished) return null;
  const openTask = p.onOpenTask;
  const threadId = thread.row.threadId;
  return (
    <FinishedLine
      by={finished.by}
      atMs={finished.atMs}
      task={finished.task}
      nowMs={nowMs}
      // Archived first: the line shows, without a Done offer (edge cases).
      onDone={p.done ? undefined : () => p.onAction("done", thread)}
      onOpenTask={openTask ? () => openTask(threadId) : undefined}
    />
  );
}

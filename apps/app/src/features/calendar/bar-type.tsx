// New → Event and New → Booking link in the bar (specs/search-and-new.md §4.3, AC24, AC27,
// AC28, SN-9; frames #new-event, #new-booking).
//
// Event: the line is read by Calendar's composer (CALR-9), so "Lunch with @ana thu 1pm"
// means here what it means on the grid. Under the line, the day strip: the named day (the
// grid's cursor day from Calendar, else today), your events on it, the new one placed, and
// "Overlaps {event}" when it clashes. What it reads becomes pills (a click gives the words
// back); the adds are Calendar C10's: When, Guests, Repeat, Place or video, Notes (⇧↵).
// ↵ adds it and closes with Open and Undo; ⌘↵ adds it and keeps the bar.
//
// Booking link (⌘ the Calendar number twice): the line is its name; a length (30 min
// selected), your working hours, and the link it makes. ↵ makes it and closes; ⌘↵ makes it
// and keeps the bar. More (questions, a buffer) can be added here or later in Calendar.

import { Clock, CornerDownRight, Link2, Plus, TriangleAlert } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { buttonVariants } from "../../components/ui/button";
import { ChipButton, ChipHint, PickerPill } from "../../components/ui/chip";
import { DropdownMenuItem } from "../../components/ui/dropdown-menu";
import type { ModuoRuntime } from "../../lib/runtime.types";
import { formatTime, formatWeekdayDate } from "../../lib/time-format";
import { undoToast } from "../../lib/undo-toast";
import { cn } from "../../lib/utils";
import { useAuth } from "../../providers/auth-provider";
import { useWorkspace } from "../../providers/workspace-provider";
import { openReferenceFull } from "../spine/references/open";
import { dayStrip, type EventPill, eventPills, readEventLine, REPEATS } from "./bar-event";
import { emptyLinkDraft, insertLink } from "./booking/link-write";
import { newQuestionId, slugFor } from "./booking/model";
import { bookingPublicUrl } from "./booking/public-origin";
import type { VideoProvider } from "./booking/video";
import { busyReader, loadContacts } from "./composer/busy";
import { type ComposerAccount, planComposer } from "./composer/defaults";
import type {
  ComposerCalendar,
  ComposerContext,
  ComposerParse,
  ComposerPerson,
} from "./composer/parse";
import type { CalendarAccountModel, CalendarEventModel } from "./events";
import { getGoogleWebEvent, pushGoogleWebEvent } from "./google-web";
import { createNewEvent, type NewEventDraft, type NewEventPorts } from "./new-event-create";
import { chosenNewEventsTo, resolveNewEventsTo } from "./new-events-to";
import { readCalendarPrefs } from "./prefs";
import { BOOKING_LINKS_CHANGED_EVENT } from "./ui/use-booking-panel";
import { removeByGoogleId } from "./ui/use-create-event";
import { busyWindowFor, type CalendarWindow, windowCovers } from "./window";

const DAY = 86_400_000;

function startOfDay(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

type Loaded = {
  /** Null after a failed read: nothing is covered, so the next attempt reads again. */
  window: CalendarWindow | null;
  events: CalendarEventModel[];
  accounts: CalendarAccountModel[];
  /** The read failed: nothing here is known (a booking link mustn't guess your calendars). */
  failed?: boolean;
};

/**
 * Your events around a day and your calendar accounts, read for the bar (the Calendar page
 * needn't be open). One read covers the day before to three weeks after (`busyWindowFor`);
 * a day outside it reads again.
 */
function useCalendarAround(
  runtime: ModuoRuntime | null,
  workspaceId: string | null,
  dayStartMs: number,
  /** Bumped to read again after a failure. */
  attempt = 0,
): Loaded | null {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const covered = windowCovers(
    loaded?.window ?? null,
    new Date(dayStartMs),
    new Date(dayStartMs + DAY),
  );
  useEffect(() => {
    if (!runtime || !workspaceId || covered) return;
    let live = true;
    const window = busyWindowFor(new Date(dayStartMs), new Date(dayStartMs + DAY));
    // Unread (the web port resolves `degraded` rather than failing): the strip shows the day
    // with nothing on it and an event can still be added; a booking link waits. No window is
    // kept, so a later attempt reads again.
    const unread = (was: Loaded | null): Loaded =>
      was ?? { window: null, events: [], accounts: [], failed: true };
    runtime.calendar.listModule(workspaceId, window).then(
      (bundle) => {
        if (!live) return;
        // Degraded (often the accounts read alone): Event keeps the events it got; with no
        // window kept, a booking link's next ↵ reads again.
        if (bundle.degraded) {
          setLoaded({
            window: null,
            events: bundle.events,
            accounts: bundle.accounts,
            failed: true,
          });
        } else setLoaded({ window, events: bundle.events, accounts: bundle.accounts });
      },
      () => {
        if (live) setLoaded(unread);
      },
    );
    return () => {
      live = false;
    };
  }, [runtime, workspaceId, dayStartMs, covered, attempt]);
  return loaded;
}

export type CalendarNewBodyProps = {
  token: ReactNode;
  tabsRow: ReactNode;
  draft: string;
  onDraftChange: (draft: string) => void;
  onDone: () => void;
};

/** Where it lands, at the line's right (the calendar it goes to). */
function Destination({ children }: { children: ReactNode }) {
  return (
    <span
      data-slot="capture-destination"
      className={cn(
        buttonVariants({ variant: "outline", size: "sm" }),
        "pointer-events-none max-w-48 shrink-0 gap-1.5 text-muted-foreground",
      )}
    >
      <CornerDownRight aria-hidden />
      <span className="truncate">{children}</span>
    </span>
  );
}

const LINE =
  "min-h-(--ctrl-h-lg) min-w-0 flex-1 bg-transparent py-2 font-display text-xl text-foreground outline-none placeholder:text-muted-foreground";

// ── Event ─────────────────────────────────────────────────────────────────────

/** The accounts an event can go to (the default one marked) and the calendars the line can name. */
function useEventTargets(
  accountsRaw: CalendarAccountModel[] | undefined,
  prefs: ReturnType<typeof readCalendarPrefs>,
  workspaceId: string | null,
): { accounts: ComposerAccount[]; calendars: ComposerCalendar[] } {
  const newEventsTo = resolveNewEventsTo(
    chosenNewEventsTo(prefs, workspaceId ?? ""),
    accountsRaw ?? [],
  ).accountId;
  const accounts: ComposerAccount[] = useMemo(
    () =>
      (accountsRaw ?? [])
        .filter((a) => !a.deletedAt && !a.readOnly && a.status !== "reauth")
        .map((a) => ({
          id: a.id,
          provider: a.provider,
          externalId: a.externalId,
          label: a.displayLabel || "Google",
          isDefaultTarget: a.id === newEventsTo,
        })),
    [accountsRaw, newEventsTo],
  );
  const calendars: ComposerCalendar[] = useMemo(
    () => [
      { id: "moduo", name: "Your calendar", google: false },
      ...accounts
        .filter((a) => a.provider === "google")
        .map((a) => ({ id: a.id, name: a.label, google: true })),
    ],
    [accounts],
  );
  return { accounts, calendars };
}

/** What a pill says: When as the day and times, a person's full name, the place, the calendar. */
function pillLabelFor(p: EventPill, parsed: ComposerParse, calendarLabel: string): string {
  if (p.kind === "when") {
    const start = new Date(parsed.startMs);
    return `${formatWeekdayDate(start)}, ${formatTime(parsed.startMs)} to ${formatTime(parsed.endMs)}`;
  }
  const words = p.words.join(" ");
  if (p.kind === "person") {
    const want = words.replace(/^@/, "").toLowerCase();
    return parsed.people.find((x) => x.name.toLowerCase().startsWith(want))?.name ?? words;
  }
  if (p.kind === "where") return parsed.online ? words : (parsed.place ?? words);
  if (p.kind === "calendar") return calendarLabel;
  return words;
}

export function EventNewBody({
  token,
  tabsRow,
  draft,
  onDraftChange,
  onDone,
  day,
}: CalendarNewBodyProps & {
  /** Calendar's "here": the grid's cursor day (local midnight); absent: today. */
  day: number | undefined;
}) {
  const { runtime, userId } = useAuth();
  const { selectedWorkspaceId: workspaceId, members } = useWorkspace();
  const prefs = useMemo(() => readCalendarPrefs(userId ?? ""), [userId]);
  const [line, setLine] = useState(draft);
  const [kept, setKept] = useState<string[]>([]);
  const [notes, setNotes] = useState<string | null>(null);
  const [repeat, setRepeat] = useState<string | null>(null);
  const [open, setOpen] = useState<"repeat" | "place" | null>(null);
  const [contacts, setContacts] = useState<ComposerPerson[]>([]);
  const lineRef = useRef<HTMLInputElement | null>(null);
  const notesRef = useRef<HTMLTextAreaElement | null>(null);
  // "Now" once per open: the reading doesn't drift while you type.
  const [nowMs] = useState(() => Date.now());
  const baseDay = day ?? startOfDay(nowMs);

  useEffect(() => {
    if (runtime && workspaceId) void loadContacts(runtime, workspaceId).then(setContacts);
  }, [runtime, workspaceId]);

  // Read once with the base day's events, then again once the words name another day.
  const [shownDay, setShownDay] = useState(baseDay);
  const loaded = useCalendarAround(runtime, workspaceId, shownDay);
  const events = loaded?.events;
  const accountsRaw = loaded?.accounts;
  const busyOn = useMemo(() => busyReader(events ?? [], userId), [events, userId]);
  const { accounts, calendars } = useEventTargets(accountsRaw, prefs, workspaceId);
  const people: ComposerPerson[] = useMemo(
    () => [
      ...members
        .filter((m) => m.isActive && !m.removedAt && m.userId !== userId)
        .map((m) => ({ id: m.userId, name: m.displayName || "Member", email: null, member: true })),
      ...contacts,
    ],
    [members, contacts, userId],
  );
  const ctx: ComposerContext = {
    nowMs,
    base: { dayStartMs: baseDay, startMinute: null },
    workStartMinute: prefs.workStartMinute,
    workEndMinute: prefs.workEndMinute,
    busyOn,
    calendars,
    people,
  };
  const parsed = readEventLine(line, kept, ctx);
  const plan = planComposer(parsed, { accounts });
  const strip = dayStrip({
    startMs: parsed.startMs,
    endMs: parsed.endMs,
    title: parsed.title || "New event",
    workStartMinute: prefs.workStartMinute,
    workEndMinute: prefs.workEndMinute,
    busyOn,
  });
  // The strip reads the day the line names (adjusted in render, no extra draw).
  if (shownDay !== strip.dayStartMs) setShownDay(strip.dayStartMs);
  const pills = eventPills(line, parsed);
  const has = (kind: EventPill["kind"]) => pills.some((p) => p.kind === kind);

  const calendarLabel = calendarLabelFor(plan.target, accounts);

  const type = (next: string) => {
    setLine(next);
    onDraftChange(next);
  };
  /** An add that has typing puts its words on the line, ready to finish. */
  const insert = (words: string) => {
    const next = `${line.trimEnd()}${line.trim() ? " " : ""}${words}`;
    type(next);
    requestAnimationFrame(() => {
      const el = lineRef.current;
      el?.focus();
      el?.setSelectionRange(next.length, next.length);
    });
  };

  const add = (more: boolean) => {
    if (!runtime || !workspaceId) return;
    const title = parsed.title.trim();
    if (!title) {
      lineRef.current?.focus();
      return;
    }
    const google = plan.target.kind === "google" ? plan.target.accountId : null;
    const native = plan.target.kind === "moduo" ? plan.target.calendarId : null;
    const event: NewEventDraft = {
      title,
      startsAt: new Date(parsed.startMs).toISOString(),
      endsAt: new Date(parsed.endMs).toISOString(),
      allDay: false,
      rrule: repeat,
      calendarId: google ?? "moduo",
      nativeCalendarId: native ?? undefined,
      location: parsed.place ?? undefined,
      attendees: plan.attendees.length > 0 ? plan.attendees : undefined,
      kind: parsed.kind === "focus" ? "focus" : undefined,
      meet: plan.meet ? "add" : undefined,
      description: notes?.trim() || undefined,
    };
    const when = `${formatWeekdayDate(new Date(parsed.startMs))}, ${formatTime(parsed.startMs)}`;
    void makeEvent({ runtime, workspaceId, accounts: accountsRaw ?? [], event, when });
    if (!more) {
      onDone();
      return;
    }
    // ⌘↵: the next one starts empty; its repeat goes too, its calendar is read again.
    type("");
    setKept([]);
    setNotes(null);
    setRepeat(null);
    lineRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    if (e.shiftKey && !(e.metaKey || e.ctrlKey)) {
      if (e.currentTarget === lineRef.current) {
        e.preventDefault();
        setNotes((n) => n ?? "");
        requestAnimationFrame(() => notesRef.current?.focus());
      }
      return;
    }
    e.preventDefault();
    add(e.metaKey || e.ctrlKey);
  };

  const pillLabel = (p: EventPill) => pillLabelFor(p, parsed, calendarLabel);

  return (
    <div className="flex flex-col" data-slot="bar-new-event">
      <div className="flex min-w-0 items-start gap-2 px-3 pt-2.5 pb-1">
        {token}
        <input
          ref={lineRef}
          // The bar opened on Event: the line is where you type.
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          value={line}
          onChange={(e) => type(e.target.value)}
          onKeyDown={onKeyDown}
          aria-label="Event"
          placeholder="Lunch with Ana fri 1pm"
          className={LINE}
        />
        <Destination>{calendarLabel}</Destination>
      </div>
      {notes !== null ? (
        <textarea
          ref={notesRef}
          value={notes}
          rows={2}
          onChange={(e) => setNotes(e.target.value)}
          onKeyDown={onKeyDown}
          aria-label="Event notes"
          placeholder="Notes"
          className="mx-3 min-h-(--ctrl-h-lg) resize-none bg-transparent py-1 text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
      ) : null}
      {tabsRow}
      <DayStripView strip={strip} />
      {pills.length > 0 || repeat ? (
        <div data-slot="bar-pills" className="flex flex-wrap items-center gap-1.5 px-3 pt-1.5">
          {pills.map((p) => (
            <ChipButton
              key={p.key}
              active
              title="Keep it as words"
              onClick={() => {
                setKept((k) => [...k, ...p.words]);
                lineRef.current?.focus();
              }}
            >
              {pillLabel(p)}
            </ChipButton>
          ))}
          {repeat ? (
            <ChipButton active title="Don't repeat" onClick={() => setRepeat(null)}>
              {REPEATS.find((r) => r.rrule === repeat)?.label ?? "Repeats"}
            </ChipButton>
          ) : null}
        </div>
      ) : null}
      <div data-slot="bar-adds" className="flex flex-wrap items-center gap-1.5 px-3 pt-1.5 pb-2.5">
        {has("when") ? null : (
          <ChipButton offer icon={Plus} onClick={() => insert("thu 14")}>
            When
            <ChipHint>thu 14</ChipHint>
          </ChipButton>
        )}
        {has("person") ? null : (
          <ChipButton offer icon={Plus} onClick={() => insert("@")}>
            Guests
            <ChipHint>@</ChipHint>
          </ChipButton>
        )}
        {repeat ? null : (
          <PickerPill
            label="Repeat"
            offer
            icon={Plus}
            value={null}
            open={open === "repeat"}
            onOpenChange={(next) => setOpen(next ? "repeat" : null)}
            content={REPEATS.map((r) => (
              <DropdownMenuItem key={r.rrule} onSelect={() => setRepeat(r.rrule)}>
                {r.label}
              </DropdownMenuItem>
            ))}
          />
        )}
        {has("where") ? null : (
          <PickerPill
            label="Place or video"
            offer
            icon={Plus}
            value={null}
            open={open === "place"}
            onOpenChange={(next) => setOpen(next ? "place" : null)}
            content={[
              <DropdownMenuItem key="place" onSelect={() => insert("at ")}>
                A place
              </DropdownMenuItem>,
              <DropdownMenuItem key="meet" onSelect={() => insert("on meet")}>
                Google Meet
              </DropdownMenuItem>,
              <DropdownMenuItem key="zoom" onSelect={() => insert("on zoom")}>
                Zoom
              </DropdownMenuItem>,
            ]}
          />
        )}
        {notes === null ? (
          <ChipButton
            offer
            icon={Plus}
            onClick={() => {
              setNotes("");
              requestAnimationFrame(() => notesRef.current?.focus());
            }}
          >
            Notes
            <ChipHint>⇧↵</ChipHint>
          </ChipButton>
        ) : null}
      </div>
    </div>
  );
}

/** The named day as one strip (frame #new-event): your events, the new one, a clash in amber. */
function DayStripView({ strip }: { strip: ReturnType<typeof dayStrip> }) {
  const day = new Date(strip.dayStartMs);
  return (
    <div data-slot="bar-day-strip" className="flex flex-col gap-1 px-3 pt-2">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span>{formatWeekdayDate(day)}</span>
        <span className="ms-auto" aria-live="polite">
          {strip.clash ? (
            <span className="flex items-center gap-1 text-warning-text">
              <TriangleAlert aria-hidden className="size-icon-xs" />
              Overlaps {strip.clash.title}
            </span>
          ) : (
            "Free"
          )}
        </span>
      </div>
      <div className="relative h-(--ctrl-h-lg) overflow-clip rounded-md bg-state-hover">
        {strip.marks.map((m) => (
          <span
            key={m.hour}
            aria-hidden
            className="absolute inset-y-0 border-s border-hairline ps-0.5 text-2xs text-subtle-foreground"
            style={{ insetInlineStart: `${m.left}%` }}
          >
            {m.hour}
          </span>
        ))}
        {strip.events.map((e, i) => (
          <span
            // eslint-disable-next-line react/no-array-index-key -- two events can share a start and a title
            key={`${e.left}:${e.title}:${i}`}
            className="absolute inset-y-1 flex items-center truncate rounded-sm bg-state-active px-1 text-2xs text-muted-foreground"
            style={{ insetInlineStart: `${e.left}%`, width: `${e.width}%` }}
          >
            {e.title}
          </span>
        ))}
        <span
          data-slot="bar-day-strip-new"
          data-clash={strip.clash ? "" : undefined}
          className={cn(
            "absolute inset-y-1 flex items-center truncate rounded-sm px-1 text-2xs font-medium",
            strip.clash
              ? "bg-warning text-warning-foreground ring-1 ring-warning-foreground"
              : "bg-primary text-primary-foreground",
          )}
          style={{ insetInlineStart: `${strip.placed.left}%`, width: `${strip.placed.width}%` }}
        >
          {strip.placed.title}
        </span>
      </div>
    </div>
  );
}

/**
 * Make the event through Calendar's one create path (one event, never two: on a Google
 * calendar it's made there first), then say so with Open and Undo.
 */
async function makeEvent(q: {
  runtime: ModuoRuntime;
  workspaceId: string;
  accounts: CalendarAccountModel[];
  event: NewEventDraft;
  when: string;
}): Promise<void> {
  const { runtime, workspaceId, event } = q;
  let made: CalendarEventModel | null = null;
  const ports: NewEventPorts = {
    accounts: q.accounts,
    createNative: async (native) => {
      made = await runtime.calendar.createEvent({ workspaceId, ...native });
      return made;
    },
    pushGoogle: pushGoogleWebEvent,
    findOnGoogle: (externalAccountId, eventId) => getGoogleWebEvent({ externalAccountId, eventId }),
    mirror: (accountId, mirrored) =>
      runtime.calendar.mirrorEvents({
        workspaceId,
        accountId,
        events: [mirrored],
        deletedExternalIds: [],
      }),
    onRefused: ({ reason, saveToYourCalendar }) => {
      toast.error(reason, {
        duration: Number.POSITIVE_INFINITY,
        action: {
          label: "Save to Your calendar instead",
          onClick: () => {
            saveToYourCalendar().then(
              () => toast(event.title, { description: q.when }),
              () =>
                toast.error(
                  "Couldn't ask Google whether it saved the event, so nothing was saved.",
                ),
            );
          },
        },
      });
    },
  };
  try {
    const out = await createNewEvent(event, ports);
    if (out.saved === "refused") return;
    if (out.saved === "google") {
      const account = q.accounts.find((a) => a.id === out.accountId);
      undoToast(event.title, {
        description: q.when,
        onUndo: () => {
          if (account)
            void removeByGoogleId(runtime, workspaceId, account, out).catch(() => {
              toast.error(`Couldn't undo ${event.title}.`);
            });
        },
      });
      return;
    }
    const id = (made as CalendarEventModel | null)?.id;
    undoToast(event.title, {
      description: q.when,
      onUndo: () => {
        if (id)
          void runtime.calendar.removeEvent({ workspaceId, eventId: id }).catch(() => {
            toast.error(`Couldn't undo ${event.title}.`);
          });
      },
      ...(id
        ? { link: { label: "Open", onClick: () => openReferenceFull({ type: "event", id }) } }
        : {}),
    });
  } catch (e) {
    toast.error(`Couldn't add ${event.title}.`, {
      description: e instanceof Error ? e.message : undefined,
    });
  }
}

// ── Booking link ──────────────────────────────────────────────────────────────

const LENGTHS = [15, 30, 45, 60] as const;
const BUFFERS = [5, 10, 15] as const;
const QUESTION_PRESETS = ["Phone number", "Company", "What would you like to talk about?"];

function lengthLabel(minutes: number): string {
  return minutes === 60 ? "1 hour" : `${minutes} min`;
}

/** The week's hours in words: "Mon to Fri, 09:00 to 17:00" when the weekdays match. */
export function hoursLine(hours: ReturnType<typeof emptyLinkDraft>["weeklyHours"]): string {
  const weekdays = (["mon", "tue", "wed", "thu", "fri"] as const).map((d) => hours[d]);
  const first = weekdays[0]?.[0];
  const same =
    first &&
    weekdays.every(
      (w) => w.length === 1 && w[0]?.start === first.start && w[0]?.end === first.end,
    ) &&
    hours.sat.length === 0 &&
    hours.sun.length === 0;
  return same ? `Mon to Fri, ${first.start} to ${first.end}` : "Your weekly hours";
}

export function BookingNewBody({
  token,
  tabsRow,
  draft,
  onDraftChange,
  onDone,
}: CalendarNewBodyProps) {
  const { runtime, userId } = useAuth();
  const { selectedWorkspaceId: workspaceId } = useWorkspace();
  const [line, setLine] = useState(draft);
  const [length, setLength] = useState<number>(30);
  const [buffer, setBuffer] = useState<number | null>(null);
  const [questions, setQuestions] = useState<string[]>([]);
  const [open, setOpen] = useState<"buffer" | "questions" | null>(null);
  // One address per name in this open: the link shown is the link made.
  const [suffix, setSuffix] = useState(() => Math.random().toString(36).slice(2, 6));
  const [video, setVideo] = useState<{ google_meet: boolean; zoom: boolean } | null>(null);
  const lineRef = useRef<HTMLInputElement | null>(null);
  const [today] = useState(() => startOfDay(Date.now()));
  // ↵ after a failed read reads again.
  const [attempt, setAttempt] = useState(0);
  const loaded = useCalendarAround(runtime, workspaceId, today, attempt);
  const [videoFailed, setVideoFailed] = useState(false);

  useEffect(() => {
    if (!runtime) return;
    let live = true;
    runtime.calendar.bookingVideo().then(
      (v) => {
        if (!live) return;
        setVideo(v);
        setVideoFailed(false);
      },
      () => {
        if (live) setVideoFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [runtime, attempt]);

  const name = line.trim();
  const slug = slugFor(name || "intro call", suffix);
  const url = bookingPublicUrl(slug, window.location);
  const base = emptyLinkDraft(loaded?.accounts ?? []);
  const provider = videoProviderOf(video);
  // ↵ before the video and calendar reads answer: say so rather than doing nothing.
  const [early, setEarly] = useState(false);
  const ready = video !== null && loaded !== null;
  const failed = loaded?.failed ? "calendars" : videoFailed ? "video" : null;
  const blocker = bookingBlocker({ video, provider, failed, early, ready });

  const type = (next: string) => {
    setLine(next);
    onDraftChange(next);
  };

  const make = (more: boolean) => {
    if (!runtime || !workspaceId || !userId) return;
    if (!name || blocker || !provider || !ready) {
      if (failed) setAttempt((n) => n + 1);
      else if (name && !ready) setEarly(true);
      lineRef.current?.focus();
      return;
    }
    const linkDraft = {
      ...base,
      name,
      durationMinutes: length,
      bufferAfter: buffer ?? 0,
      questions: questions.map((label) => ({ id: newQuestionId(), label, required: false })),
      video: provider,
    };
    const made = insertLink({
      calendar: runtime.calendar,
      draft: linkDraft,
      workspaceId,
      userId,
      slug,
    });
    made.then(
      () => {
        window.dispatchEvent(new Event(BOOKING_LINKS_CHANGED_EVENT));
        toast(name, {
          description: `Booking link, ${lengthLabel(length)}`,
          action: {
            label: "Copy link",
            onClick: () => void navigator.clipboard?.writeText(url).catch(() => {}),
          },
        });
      },
      (e: unknown) => {
        toast.error(`Couldn't make ${name}.`, {
          description: e instanceof Error ? e.message : undefined,
        });
      },
    );
    if (!more) {
      onDone();
      return;
    }
    // ⌘↵: the next one starts with a new name and address; its length is kept.
    type("");
    setSuffix(Math.random().toString(36).slice(2, 6));
    setBuffer(null);
    setQuestions([]);
    lineRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    make(e.metaKey || e.ctrlKey);
  };

  return (
    <div className="flex flex-col" data-slot="bar-new-booking">
      <div className="flex min-w-0 items-start gap-2 px-3 pt-2.5 pb-1">
        {token}
        <input
          ref={lineRef}
          // The bar opened on Booking link: the line is where you type.
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          value={line}
          onChange={(e) => type(e.target.value)}
          onKeyDown={onKeyDown}
          aria-label="Booking link name"
          placeholder="30-minute intro call"
          className={LINE}
        />
        <Destination>Your calendar</Destination>
      </div>
      {tabsRow}
      <div data-slot="bar-booking" className="flex flex-col gap-1.5 px-3 pt-2">
        <p className="text-xs text-muted-foreground">Length</p>
        <div role="radiogroup" aria-label="Length" className="flex flex-wrap gap-1.5">
          {LENGTHS.map((m) => (
            <ChipButton
              key={m}
              role="radio"
              aria-checked={m === length}
              active={m === length}
              onClick={() => setLength(m)}
            >
              {lengthLabel(m)}
            </ChipButton>
          ))}
        </div>
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <Clock aria-hidden className="size-icon-xs shrink-0" />
          <span className="truncate">Working hours, {hoursLine(base.weeklyHours)}</span>
          <span className="ms-auto flex min-w-0 items-center gap-1" data-slot="bar-booking-url">
            <Link2 aria-hidden className="size-icon-xs shrink-0" />
            <span className="truncate">{url.replace(/^https?:\/\//, "")}</span>
          </span>
        </div>
        {blocker ? (
          <p className="flex items-center gap-1.5 text-xs text-warning-text" role="status">
            <TriangleAlert aria-hidden className="size-icon-xs shrink-0" />
            {blocker}
          </p>
        ) : null}
      </div>
      {buffer || questions.length > 0 ? (
        <div data-slot="bar-pills" className="flex flex-wrap items-center gap-1.5 px-3 pt-1.5">
          {buffer ? (
            <ChipButton active title="No buffer" onClick={() => setBuffer(null)}>
              {`${buffer} min after`}
            </ChipButton>
          ) : null}
          {questions.map((q) => (
            <ChipButton
              key={q}
              active
              title="Don't ask"
              onClick={() => setQuestions((list) => list.filter((x) => x !== q))}
            >
              {q}
            </ChipButton>
          ))}
        </div>
      ) : null}
      <div data-slot="bar-adds" className="flex flex-wrap items-center gap-1.5 px-3 pt-1.5 pb-2.5">
        {questions.length < QUESTION_PRESETS.length ? (
          <PickerPill
            label="Questions"
            offer
            icon={Plus}
            value={null}
            open={open === "questions"}
            onOpenChange={(next) => setOpen(next ? "questions" : null)}
            content={QUESTION_PRESETS.filter((q) => !questions.includes(q)).map((q) => (
              <DropdownMenuItem key={q} onSelect={() => setQuestions((list) => [...list, q])}>
                {q}
              </DropdownMenuItem>
            ))}
          />
        ) : null}
        {buffer ? null : (
          <PickerPill
            label="Buffer"
            offer
            icon={Plus}
            value={null}
            open={open === "buffer"}
            onOpenChange={(next) => setOpen(next ? "buffer" : null)}
            content={BUFFERS.map((m) => (
              <DropdownMenuItem key={m} onSelect={() => setBuffer(m)}>
                {`${m} min after`}
              </DropdownMenuItem>
            ))}
          />
        )}
      </div>
    </div>
  );
}

/** The calendar an event lands in, as the line's destination names it. */
function calendarLabelFor(
  target: ReturnType<typeof planComposer>["target"],
  accounts: { id: string; label: string }[],
): string {
  if (target.kind !== "google") return "Your calendar";
  return accounts.find((a) => a.id === target.accountId)?.label ?? "Google";
}

/** Google Meet when it's connected, else Zoom, else none. */
function videoProviderOf(
  video: { google_meet: boolean; zoom: boolean } | null,
): VideoProvider | null {
  if (video?.google_meet) return "google_meet";
  if (video?.zoom) return "zoom";
  return null;
}

/** Why ↵ can't make the link yet, or null. */
function bookingBlocker(q: {
  video: { google_meet: boolean; zoom: boolean } | null;
  provider: VideoProvider | null;
  /** Which read failed (calendars first: they decide when you're busy). */
  failed: "calendars" | "video" | null;
  early: boolean;
  ready: boolean;
}): string | null {
  if (q.video && !q.provider) return "Connect Google or Zoom in Calendar's booking links first.";
  if (q.failed === "calendars") {
    return "Couldn't read your calendars, so the link can't tell when you're busy. Press ↵ to try again.";
  }
  if (q.failed === "video") return "Couldn't check your video connection. Press ↵ to try again.";
  if (q.early && !q.ready) return "Reading your calendars. Press ↵ again in a moment.";
  return null;
}

// The invite bar under the subject (specs/mail-v4.md §3, 31 a; #invite, 2a:invite-*):
// the date, time, place and people, the clash, and Yes y, No ⇧N, Maybe ⇧Y (the app's one
// set of answer words, Calendar C54 a). A repeating event asks "Yes to which?" first. Variants: no calendar (Connect a
// calendar), the answer failed (Retry), offline (it sends when you're back), answered
// (Change), updated ("You said yes" and the buttons), cancelled (Remove from calendar,
// once something can remove the event) and past (no buttons). One answer at a time. Answers go through the engine's RSVP (the iTIP reply).

import { AlertCircle, Check, WifiOff } from "lucide-react";
import { useImperativeHandle, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import type { MailInviteInfo, MailRsvp, MailRsvpScope } from "@/lib/runtime.types.mail-engine";
import { formatTime } from "@/lib/time-format";
import { useTimeRegion } from "@/lib/time-region";
import { cn } from "@/lib/utils";

import { keyText } from "./keys-platform";
import { V4Banner } from "./reader-lines";
import {
  ANSWER_CHIP,
  inviteDay,
  inviteNote,
  invitePeople,
  inviteState,
  inviteWhen,
  organizerFirst,
  type V4InviteState,
} from "./reader-model";

export type V4InviteApi = { answer(a: MailRsvp): boolean };

const STATUS = { accept: "ACCEPTED", maybe: "TENTATIVE", decline: "DECLINED" } as const;
const VERB = { accept: "Yes", maybe: "Maybe", decline: "No" } as const;

function Chip({ children, hot }: { children: React.ReactNode; hot?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center gap-1 rounded-sm bg-tag-chip-surface px-2 text-2xs font-medium whitespace-nowrap [&>svg]:size-icon-xs",
        hot ? "text-foreground" : "text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

function When({ info, struck, nowMs }: { info: MailInviteInfo; struck: boolean; nowMs: number }) {
  useTimeRegion();
  const moved = info.previousStartMs != null && info.previousStartMs !== info.startMs;
  if (struck) return <s>{inviteWhen(info, nowMs)}</s>;
  if (!moved) return <>{inviteWhen(info, nowMs)}</>;
  return (
    <>
      {inviteDay(info.startMs, false, nowMs)},{" "}
      <s className="text-subtle-foreground">{formatTime(info.previousStartMs ?? info.startMs)}</s>{" "}
      {formatTime(info.startMs)} – {formatTime(info.endMs)}
    </>
  );
}

/** The answer buttons show until it's answered (Change brings them back) or it can't be. */
function showsButtons(state: V4InviteState, queued: MailRsvp | null, changing: boolean): boolean {
  if (queued) return false;
  if (state === "answered") return changing;
  return state === "default" || state === "recurring" || state === "updated";
}

/** "Your answer couldn't be sent to Priya. Google said: try again later." with Retry. */
function AnswerFailed({
  who,
  why,
  sending,
  onRetry,
}: {
  who: string;
  why: string;
  sending: boolean;
  onRetry: () => void;
}) {
  return (
    <V4Banner
      tone="err"
      role="alert"
      className="basis-full"
      icon={<AlertCircle aria-hidden />}
      actions={
        <Button size="sm" variant="secondary" disabled={sending} onClick={onRetry}>
          Retry
        </Button>
      }
    >
      Your answer couldn't be sent to {who}. {why}
    </V4Banner>
  );
}

/** The people, then the clash or what changed. */
function InviteWho({
  info,
  note,
  clash,
}: {
  info: MailInviteInfo;
  note: string | null;
  clash: boolean;
}) {
  return (
    <div className="text-xs text-muted-foreground">
      {invitePeople(info)}
      {note ? (
        <span
          className={cn("flex items-center gap-1 [&>svg]:size-icon-xs", clash && "text-foreground")}
        >
          {clash ? <AlertCircle aria-hidden /> : null}
          {note}
        </span>
      ) : null}
    </div>
  );
}

export function V4InviteBar({
  info,
  nowMs,
  calendar,
  clash,
  offline,
  onAnswer,
  onConnectCalendar,
  onRemoveFromCalendar,
  apiRef,
}: {
  info: MailInviteInfo;
  nowMs: number;
  /** A calendar that can answer invites is connected. */
  calendar: boolean;
  /** The event it overlaps on that day ("Harbour Bank review"). */
  clash: string | null;
  /** The account is offline: an answer waits in the Outbox. */
  offline: boolean;
  onAnswer: (answer: MailRsvp, scope: MailRsvpScope) => Promise<void>;
  onConnectCalendar: () => void;
  /** Absent hides "Remove from calendar" (nothing can remove the event yet, E9). */
  onRemoveFromCalendar?: () => void;
  apiRef?: { current: V4InviteApi | null };
}) {
  useTimeRegion();
  const [asking, setAsking] = useState<MailRsvp | null>(null);
  // One answer at a time (S16): the buttons wait until the last one settles.
  const inFlight = useRef(false);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<{
    answer: MailRsvp;
    scope: MailRsvpScope;
    why: string;
  } | null>(null);
  const [queued, setQueued] = useState<MailRsvp | null>(null);
  const [changing, setChanging] = useState(false);
  const state = inviteState(info, { nowMs, calendar });
  const who = organizerFirst(info);

  const send = (answer: MailRsvp, scope: MailRsvpScope) => {
    setAsking(null);
    if (inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setFailed(null);
    const settle = () => {
      inFlight.current = false;
      setSending(false);
    };
    void onAnswer(answer, scope).then(
      () => {
        settle();
        setChanging(false);
        if (offline) setQueued(answer);
      },
      (e: unknown) => {
        settle();
        setFailed({
          answer,
          scope,
          why: e instanceof Error && e.message ? e.message : "Try again in a moment.",
        });
      },
    );
  };
  const buttonsShown = showsButtons(state, queued, changing);
  const answer = (a: MailRsvp) => {
    if (!buttonsShown) return false;
    if (inFlight.current) return true;
    if (info.recurrence) setAsking(a);
    else send(a, "one");
    return true;
  };
  useImperativeHandle(apiRef as React.Ref<V4InviteApi> | undefined, () => ({ answer }));

  const note = inviteNote(info, state, { nowMs, clash });
  const quiet = state === "cancelled" || state === "past";
  const thisOne = `Only ${inviteDay(info.startMs, true, nowMs)}`;
  const every = (info.recurrence ?? "").replace(/\s+from\s.+$/i, "") || "Every one";

  const right = (
    <InviteActions
      info={info}
      state={state}
      queued={queued}
      buttonsShown={buttonsShown}
      sending={sending}
      asking={asking}
      setAsking={setAsking}
      answer={answer}
      send={send}
      setChanging={setChanging}
      who={who}
      thisOne={thisOne}
      every={every}
      onConnectCalendar={onConnectCalendar}
      onRemoveFromCalendar={onRemoveFromCalendar}
    />
  );

  const d = new Date(info.startMs);
  const month = new Intl.DateTimeFormat(undefined, { month: "short" }).format(d);
  return (
    <section
      aria-label="Invitation"
      data-invite-state={queued ? "offline" : failed ? "error" : state}
      className={cn(
        "flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-3.5 py-3",
        quiet && "opacity-75",
      )}
    >
      <div
        aria-hidden
        className="grid h-11 w-10 shrink-0 place-items-center rounded-md bg-state-active text-center text-2xs leading-tight text-muted-foreground"
      >
        <span>
          {month}
          <b className="block text-md font-semibold text-foreground">{d.getDate()}</b>
        </span>
      </div>
      {/* The date line never breaks ("14:00 – 15:00" stays one piece): when the row is
          too narrow for it beside the buttons, the buttons wrap below instead. */}
      <div className="flex-1">
        <div className="font-semibold whitespace-nowrap text-foreground">
          <When info={info} struck={state === "cancelled"} nowMs={nowMs} />
        </div>
        <InviteWho info={info} note={note} clash={state === "default" && !!clash} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">{right}</div>
      {failed ? (
        <AnswerFailed
          who={who}
          why={failed.why}
          sending={sending}
          onRetry={() => send(failed.answer, failed.scope)}
        />
      ) : null}
    </section>
  );
}

type ActionsProps = {
  info: MailInviteInfo;
  state: ReturnType<typeof inviteState>;
  queued: MailRsvp | null;
  buttonsShown: boolean;
  /** An answer is on its way: the buttons wait. */
  sending: boolean;
  asking: MailRsvp | null;
  setAsking: (a: MailRsvp | null) => void;
  answer: (a: MailRsvp) => boolean;
  send: (a: MailRsvp, scope: MailRsvpScope) => void;
  setChanging: (on: boolean) => void;
  who: string;
  thisOne: string;
  every: string;
  onConnectCalendar: () => void;
  onRemoveFromCalendar?: () => void;
};

/** The bar's right side: the answer buttons, or what replaces them in each variant. */
function InviteActions({
  info,
  state,
  queued,
  buttonsShown,
  sending,
  asking,
  setAsking,
  answer,
  send,
  setChanging,
  who,
  thisOne,
  every,
  onConnectCalendar,
  onRemoveFromCalendar,
}: ActionsProps) {
  if (queued) {
    return (
      <>
        <Chip hot>
          <Check aria-hidden />
          {ANSWER_CHIP[STATUS[queued]]}
        </Chip>
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground [&>svg]:size-icon-xs">
          <WifiOff aria-hidden />
          Sends to {who} when you're back online
        </span>
      </>
    );
  }
  if (buttonsShown) {
    return (
      <>
        {state === "updated" && info.myStatus ? (
          <Chip>You said {ANSWER_CHIP[info.myStatus].toLowerCase()}</Chip>
        ) : null}
        <Popover open={asking !== null} onOpenChange={(o) => (o ? null : setAsking(null))}>
          <PopoverAnchor asChild>
            <Button size="sm" disabled={sending} onClick={() => answer("accept")}>
              Yes <Kbd>y</Kbd>
            </Button>
          </PopoverAnchor>
          <PopoverContent
            align="start"
            className="flex w-68 flex-col gap-0.5 p-2.5"
            aria-label="This one or all"
          >
            <p className="px-2 pb-1 text-sm font-semibold text-foreground">
              {VERB[asking ?? "accept"]} to which?
            </p>
            <Button
              autoFocus
              variant="ghost"
              size="sm"
              className="justify-between"
              disabled={sending}
              onClick={() => asking && send(asking, "one")}
            >
              {thisOne}
              <Kbd>↵</Kbd>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="justify-start"
              disabled={sending}
              onClick={() => asking && send(asking, "all")}
            >
              {every}
            </Button>
          </PopoverContent>
        </Popover>
        <Button size="sm" variant="secondary" disabled={sending} onClick={() => answer("decline")}>
          No <Kbd>{keyText("⇧N")}</Kbd>
        </Button>
        <Button size="sm" variant="secondary" disabled={sending} onClick={() => answer("maybe")}>
          Maybe <Kbd>{keyText("⇧Y")}</Kbd>
        </Button>
      </>
    );
  }
  if (state === "nocal") {
    return (
      <>
        <span className="text-sm text-muted-foreground">Connect a calendar to answer here</span>
        <Button size="sm" variant="secondary" onClick={onConnectCalendar}>
          Connect a calendar
        </Button>
      </>
    );
  }
  if (state === "answered" && info.myStatus) {
    return (
      <>
        <Chip hot>
          <Check aria-hidden />
          {ANSWER_CHIP[info.myStatus]}
        </Chip>
        <Button size="sm" variant="ghost" onClick={() => setChanging(true)}>
          Change
        </Button>
      </>
    );
  }
  if (state === "cancelled" && onRemoveFromCalendar) {
    return (
      <Button size="sm" variant="secondary" onClick={onRemoveFromCalendar}>
        Remove from calendar
      </Button>
    );
  }
  return null;
}

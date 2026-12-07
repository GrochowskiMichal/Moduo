// Follow-ups' Suggested (call 163, no AI): under your own reminders, a quiet "Suggested"
// head and the conversations the engine's `followUpSuggestions` finds (you wrote last,
// nobody answered for 3 days, one other person or a small group, never a newsletter or
// an automated sender, the last 30 days). "Remind me" asks when with w's picker and moves
// it into your reminders; "Not needed" drops it for good. Both the dismissals and
// Settings → Mail → "Suggest follow-ups" (on by default) are kept per person on this
// computer, like the grouped senders. Without the engine method nothing shows.

import { useEffect, useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import type { MailEngine, MailThreadRow } from "@/lib/runtime.types.mail-engine";

import { readPerson, writePerson } from "./person-key";
import { toWho } from "./places-model";

const SETTING_KEY = "moduo:mail:suggest-followups";
const NOT_NEEDED_KEY = "moduo:mail:followups-not-needed";
/** The dismissals kept, newest last. */
const NOT_NEEDED_MAX = 500;

const listeners = new Set<() => void>();
const changed = () => {
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Settings → Mail → "Suggest follow-ups": on unless this person turned it off. */
export function readSuggestFollowUps(userId: string | null): boolean {
  return readPerson(SETTING_KEY, userId) !== false;
}

export function writeSuggestFollowUps(userId: string | null, on: boolean): void {
  writePerson(SETTING_KEY, userId, on);
  changed();
}

/** The switch's value, following changes made anywhere in the app. */
export function useSuggestFollowUps(userId: string | null): boolean {
  return useSyncExternalStore(subscribe, () => readSuggestFollowUps(userId));
}

function readNotNeeded(userId: string | null): string[] {
  const raw = readPerson(NOT_NEEDED_KEY, userId);
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
}

/** Follow-ups' Suggested rows, or null (another place, the switch off, none). */
export function useSuggestedFollowUps(o: {
  enabled: boolean;
  engine: MailEngine | null;
  userId: string | null;
  nowMs: number;
  /** Changes when the Follow-ups list does (a reminder set moves a row out). */
  version: unknown;
  onRemind: (threadId: string) => void;
}) {
  const on = useSuggestFollowUps(o.userId);
  const [rows, setRows] = useState<MailThreadRow[]>([]);
  const [gone, setGone] = useState<string[]>(() => readNotNeeded(o.userId));
  // Another person signed in: their own "Not needed" list.
  const [goneFor, setGoneFor] = useState(o.userId);
  if (goneFor !== o.userId) {
    setGoneFor(o.userId);
    setGone(readNotNeeded(o.userId));
  }
  const { engine, enabled, version } = o;
  const live = enabled && on && !!engine?.followUpSuggestions;
  useEffect(() => {
    if (!live || !engine?.followUpSuggestions) return;
    let current = true;
    void engine.followUpSuggestions().then(
      (r) => current && setRows(r),
      () => current && setRows([]),
    );
    return () => {
      current = false;
    };
  }, [live, engine, version]);
  if (!live) return null;
  const shown = rows.filter((r) => r.followUpAtMs == null && !gone.includes(r.threadId));
  if (shown.length === 0) return null;
  const notNeeded = (id: string) => {
    const next = [...readNotNeeded(o.userId).filter((x) => x !== id), id].slice(-NOT_NEEDED_MAX);
    writePerson(NOT_NEEDED_KEY, o.userId, next);
    setGone(next);
  };
  return (
    <V4SuggestedFollowUps
      rows={shown}
      nowMs={o.nowMs}
      onRemind={o.onRemind}
      onNotNeeded={notNeeded}
    />
  );
}

const DAY_MS = 86_400_000;

/** Whole days since your last email; a suggestion is at least 3 days old. */
function daysSince(lastMs: number, nowMs: number): number {
  return Math.max(3, Math.floor((nowMs - lastMs) / DAY_MS));
}

export function V4SuggestedFollowUps(p: {
  rows: readonly MailThreadRow[];
  nowMs: number;
  onRemind: (threadId: string) => void;
  onNotNeeded: (threadId: string) => void;
}) {
  const quiet = "px-2 text-sm font-normal text-muted-foreground";
  return (
    <section aria-label="Suggested" data-followups-suggested className="pt-3">
      <h3 className="flex h-7.5 items-center px-(--panel-pad) text-xs font-medium text-muted-foreground">
        Suggested
      </h3>
      <ul className="flex flex-col">
        {p.rows.map((r) => (
          <li
            key={r.threadId}
            data-suggested-id={r.threadId}
            className="flex min-h-(--row-h) min-w-0 items-center gap-3 rounded-md px-(--panel-pad) text-sm hover:bg-state-hover"
          >
            <span className="w-40 shrink-0 truncate text-foreground">{toWho(r) ?? ""}</span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{r.subject}</span>
            <span className="shrink-0 text-xs text-subtle-foreground">
              {`You wrote last, no reply in ${daysSince(r.lastDateMs, p.nowMs)} days`}
            </span>
            <span className="flex shrink-0 items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                className={quiet}
                onClick={() => p.onRemind(r.threadId)}
              >
                Remind me
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className={quiet}
                onClick={() => p.onNotNeeded(r.threadId)}
              >
                Not needed
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

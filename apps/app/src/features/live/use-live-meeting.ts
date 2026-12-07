// The meeting Live shows (LC-2), read the way Focus's divider reads its next
// meeting (features/tasks/ui/use-next-meeting.ts): your calendar from a day
// back to a day ahead, read on mount and every five minutes, then looked at
// on each minute of the clock. Calendar is another module: a read that fails
// (no access, offline, an older desktop runtime) just means no capsule.

import { useEffect, useMemo, useState } from "react";

import type { ModuoRuntime } from "../../lib/runtime.types";
import type { CalendarEventModel } from "../calendar/events";
import type { liveMeeting, LiveMeetingNow } from "./live-meeting";

type Rule = typeof liveMeeting;

// The rule (and the calendar's repeat expansion under it) loads with the
// first read, off the app's first load: no calendar, no cost.
let loadedRule: Rule | null = null;
function loadRule(): Promise<Rule> {
  if (loadedRule) return Promise.resolve(loadedRule);
  return import("./live-meeting").then((m) => {
    loadedRule = m.liveMeeting;
    return m.liveMeeting;
  });
}

const REFRESH_MS = 5 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
const MINUTE_MS = 60_000;

/** Ticks on each minute of the wall clock, so "in 8 min" turns when the clock does. */
function useClockMinute(active: boolean): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    let interval = 0;
    const bump = () => setTick((n) => n + 1);
    const first = window.setTimeout(
      () => {
        bump();
        interval = window.setInterval(bump, MINUTE_MS);
      },
      MINUTE_MS - (Date.now() % MINUTE_MS),
    );
    return () => {
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, [active]);
  return tick;
}

export function useLiveMeeting(input: {
  runtime: ModuoRuntime | null;
  workspaceId: string | null;
  me: string | null;
  /** Calendar access in this workspace. */
  enabled: boolean;
}): LiveMeetingNow | null {
  const { runtime, workspaceId, me, enabled } = input;
  const [events, setEvents] = useState<readonly CalendarEventModel[]>([]);
  const [rule, setRule] = useState<{ pick: Rule } | null>(() =>
    loadedRule ? { pick: loadedRule } : null,
  );
  const on = enabled && !!runtime && !!workspaceId && !!me;

  useEffect(() => {
    setEvents([]);
    if (!on || !runtime || !workspaceId) return;
    let alive = true;
    const read = () => {
      const now = Date.now();
      Promise.all([
        runtime.calendar.listModule(workspaceId, {
          fromIso: new Date(now - DAY_MS).toISOString(),
          toIso: new Date(now + DAY_MS).toISOString(),
        }),
        loadRule(),
      ])
        .then(([bundle, pick]) => {
          if (!alive) return;
          setRule((prev) => (prev?.pick === pick ? prev : { pick }));
          setEvents(bundle.events);
        })
        .catch(() => {
          // No calendar here: no Meeting capsule, nothing else breaks.
        });
    };
    read();
    const id = window.setInterval(read, REFRESH_MS);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [on, runtime, workspaceId]);

  const tick = useClockMinute(on && events.length > 0);
  return useMemo(() => {
    void tick;
    if (!on || !rule || events.length === 0) return null;
    const nowMs = Date.now();
    const pick = rule.pick(events, me, nowMs);
    return pick ? { ...pick, nowMs } : null;
  }, [on, rule, events, me, tick]);
}

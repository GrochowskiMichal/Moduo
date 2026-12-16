// HW-43 — the Time widget's Home read (W11, H76 a): your tracked time over
// the last 7 days, from TV-D14's report (`tasks_time_report`), dated in Time &
// region's zone. Kept out of `dashboard-data-context.tsx` (its 32 KB ratchet).
//
// It reads again when a tracked total in the shared task store moves (a Focus
// save, Add time…, a teammate's save on a shared task), when the zone's day
// turns over (a new 7 days, even with nothing tracked: MOD-110) or when Time &
// region's zone changes. The 7 days end on the zone's today, so they also hold
// this calendar week so far, whichever day Time & region starts it on.

import { useMemo } from "react";

import { lastSevenDays } from "@/features/tasks/home";
import type { Task, TimeReportRow } from "@/features/tasks/model";
import { useToday } from "@/features/tasks/use-today";
import { useTimeRegion } from "@/lib/time-region";

import { useSource, type WidgetSource } from "./use-source";

export function useTimeReport({
  enabled,
  userId,
  workspaceId,
  tasks,
}: {
  /** A Time tile is placed and Tasks is visible. */
  enabled: boolean;
  userId: string | null;
  workspaceId: string | null;
  /** The shared store's tasks (null without the store): their tracked totals stamp the read. */
  tasks: readonly Task[] | null;
}): WidgetSource<TimeReportRow[]> {
  const { timeZone } = useTimeRegion();
  const today = useToday(timeZone);
  const trackedStamp = useMemo(() => {
    if (!enabled || !tasks) return 0;
    let sum = 0;
    for (const t of tasks) sum += t.timeSpentSeconds || 0;
    return sum;
  }, [enabled, tasks]);
  return useSource<TimeReportRow[]>(
    "time-report-7",
    enabled,
    userId,
    workspaceId,
    [],
    async (rt, ws) => {
      const days = lastSevenDays(today);
      const res = await rt.tasks.timeReport({
        workspaceId: ws,
        from: days[0],
        to: days[days.length - 1],
        zone: timeZone,
      });
      return res.rows;
    },
    `${trackedStamp}:${today}:${timeZone}`,
  );
}

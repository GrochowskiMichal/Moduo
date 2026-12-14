// Your calendar from a day back to a day ahead, read every five minutes by the
// leading tab and shared with the others (DP-2): Live's meeting capsule and
// Focus's next-meeting divider both look at it, each on its own minute clock.

import type { ModuoRuntime } from "../../lib/runtime.types";
import type { PollSpec } from "../../lib/sync/conductor/leader";
import type { CalendarEventModel } from "./events";

const REFRESH_MS = 5 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

export function calendarDayPoll(
  runtime: Pick<ModuoRuntime, "calendar">,
  workspaceId: string,
): PollSpec<CalendarEventModel[]> {
  return {
    key: `calendar-day:${workspaceId}`,
    everyMs: REFRESH_MS,
    read: async () => {
      const now = Date.now();
      const bundle = await runtime.calendar.listModule(workspaceId, {
        fromIso: new Date(now - DAY_MS).toISOString(),
        toIso: new Date(now + DAY_MS).toISOString(),
      });
      return [...bundle.events];
    },
  };
}

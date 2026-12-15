// Your busy time and the people the composer can name (CALR-9), shared by the grid's
// composer and the bar's New → Event (SN-9), so "Overlaps …" and the first free time
// agree in both. Busy time is your own timed events (Moduo and your accounts'), not a
// teammate's shared calendar and not task blocks.

import type { ModuoRuntime } from "../../../lib/runtime.types";
import { type CalendarEventModel, eventChipsInRange } from "../events";
import type { ComposerBusy, ComposerPerson } from "./parse";

/** Contacts with an email, per workspace, read once. */
const contactCache = new Map<string, Promise<ComposerPerson[]>>();

export function loadContacts(
  runtime: ModuoRuntime,
  workspaceId: string,
): Promise<ComposerPerson[]> {
  let hit = contactCache.get(workspaceId);
  if (!hit) {
    hit = runtime.contacts
      .list(workspaceId)
      .then((bundle) =>
        bundle.contacts
          .filter((c) => c.email && c.name)
          .map((c) => ({ id: c.id, name: c.name, email: c.email, member: false })),
      )
      .catch(() => {
        contactCache.delete(workspaceId);
        return [];
      });
    contactCache.set(workspaceId, hit);
  }
  return hit;
}

/** Your timed busy time per day (expanded repeats), cached for one set of events. */
export function busyReader(events: CalendarEventModel[], userId: string | null) {
  // Yours (your Moduo events and your accounts' mirrors), never a teammate's shared week.
  const mine = events.filter((e) => !e.allDay && e.ownerId === userId);
  const cache = new Map<number, ComposerBusy[]>();
  return (dayStartMs: number): ComposerBusy[] => {
    const hit = cache.get(dayStartMs);
    if (hit) return hit;
    const day = new Date(dayStartMs);
    const endMs = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
    const chips = eventChipsInRange(mine, {
      view: "day",
      days: [day],
      startMs: dayStartMs,
      endMs,
    }).timed;
    const busy = [...chips.values()]
      .flat()
      .map((c) => ({ startMs: c.startMs, endMs: c.endMs, title: c.title }));
    cache.set(dayStartMs, busy);
    return busy;
  };
}

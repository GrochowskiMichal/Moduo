// "Seen today" (specs/mail-v4.md §2, Sections): the conversations the signed-in person
// opened today on this device, kept per person (person-key.ts). No one signed in: nothing.

import { readPerson, writePerson } from "./person-key";

const KEY = "moduo:mail:seen-today";

const today = (nowMs: number) => new Date(nowMs).toDateString();

/** The conversations this person opened today on this device. */
export function readSeenToday(userId: string | null, nowMs: number): Set<string> {
  const raw = readPerson(KEY, userId) as { day?: string; ids?: unknown } | null;
  if (raw?.day !== today(nowMs) || !Array.isArray(raw.ids)) return new Set();
  return new Set(raw.ids.filter((x): x is string => typeof x === "string"));
}

export function markSeen(userId: string | null, id: string, nowMs: number): void {
  if (!userId) return;
  const ids = readSeenToday(userId, nowMs);
  if (ids.has(id)) return;
  ids.add(id);
  writePerson(KEY, userId, { day: today(nowMs), ids: [...ids].slice(-500) });
}

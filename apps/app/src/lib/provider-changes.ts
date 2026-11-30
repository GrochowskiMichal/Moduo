// Reading a calendar function's change-feed answer (macro-calendar-change-feed).
// Shared by the Google and Outlook readers; the shapes are in runtime.types.calendar.ts.

import type { ProviderChanges, ProviderScope } from "./runtime.types";

/** A function answer that is a change feed; null for anything else. */
export function readProviderChanges(payload: unknown): ProviderChanges | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as Record<string, unknown>;
  if (!Array.isArray(p.events) || !Array.isArray(p.removed) || !Array.isArray(p.scopes))
    return null;
  const scopes: ProviderScope[] = [];
  for (const raw of p.scopes) {
    const s = (raw ?? {}) as Record<string, unknown>;
    if (
      typeof s.calendarId !== "string" ||
      typeof s.timeMin !== "string" ||
      typeof s.timeMax !== "string"
    ) {
      return null;
    }
    scopes.push({
      calendarId: s.calendarId,
      ...(typeof s.seriesId === "string" ? { seriesId: s.seriesId } : {}),
      timeMin: s.timeMin,
      timeMax: s.timeMax,
    });
  }
  return {
    events: p.events.filter(
      (e): e is Record<string, unknown> => Boolean(e) && typeof e === "object",
    ),
    removed: p.removed.filter((id): id is string => typeof id === "string" && id.length > 0),
    scopes,
    cursor: typeof p.cursor === "string" && p.cursor ? p.cursor : null,
  };
}

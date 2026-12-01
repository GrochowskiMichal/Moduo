/**
 * CalDAV kept live for booking links through the calendar-caldav-web function
 * (booking-live-availability). Web and desktop share it; the desktop keychain
 * keeps its own copy of the password for the app's sync.
 */

import type { CalendarRuntime } from "./runtime.types";
import { supabaseClient } from "./runtime.web.client";

const FUNCTION = "calendar-caldav-web";

/** The function's `{ error }` code from a refused call, else the error's message. */
async function refusalCode(error: unknown): Promise<string> {
  const context = (error as { context?: unknown } | null)?.context;
  if (context instanceof Response) {
    try {
      const body = (await context.clone().json()) as { error?: unknown };
      if (typeof body.error === "string" && body.error) return body.error;
    } catch {
      // Not JSON: fall back to the message.
    }
    if (context.status === 404) return "caldav_live_not_deployed";
  }
  return error instanceof Error && error.message ? error.message : "caldav_unreachable";
}

async function call(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await supabaseClient.functions.invoke(FUNCTION, { body });
  if (error) throw new Error(await refusalCode(error));
  const payload = (data ?? {}) as Record<string, unknown>;
  if (typeof payload.error === "string" && payload.error) throw new Error(payload.error);
  return payload;
}

export const webCalendarCaldav: Pick<
  CalendarRuntime,
  "caldavLiveCalendars" | "storeCaldavPassword"
> = {
  async caldavLiveCalendars() {
    const payload = await call({ action: "status" });
    return Array.isArray(payload.live)
      ? payload.live.filter((id): id is string => typeof id === "string")
      : [];
  },
  async storeCaldavPassword({ accountId, password }) {
    await call({ action: "store", accountId, password });
  },
};

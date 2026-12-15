// Booking links' columns that a database may not have yet (`exposed_slot_links`).

/** PostgREST's answer when a written column doesn't exist (TX-6's migration isn't applied yet). */
export function isMissingReminderColumn(
  error: { code?: string; message?: string } | null,
): boolean {
  return (
    !!error &&
    (error.code === "PGRST204" || error.code === "42703") &&
    (error.message ?? "").includes("guest_reminder_minutes")
  );
}

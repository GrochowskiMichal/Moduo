// CalDAV calendars and ICS feeds kept live for booking links
// (booking-live-availability). A booking page reads Google and Outlook live
// through their stored sign-ins; a CalDAV calendar or an ICS feed only when the
// host gave the server its password or address, which the link editor asks
// for only when the link counts one. Without it the calendar is served from the
// mirror while that is fresh (45 minutes), so it depends on an app being open.

type Candidate = { id: string; provider: string; displayLabel: string };

/** The CalDAV and ICS calendars the link counts that the server can't read yet; none while `live` is unknown (null). */
export function calendarsNeedingCredential<A extends Candidate>(
  accounts: readonly A[],
  busyIds: readonly string[],
  live: ReadonlySet<string> | null,
): A[] {
  if (!live) return [];
  const counted = new Set(busyIds);
  return accounts.filter(
    (a) =>
      (a.provider === "caldav" || a.provider === "ics") && counted.has(a.id) && !live.has(a.id),
  );
}

const SENTENCES: Record<string, string> = {
  caldav_auth_failed: "The server didn't accept that password.",
  caldav_unreachable: "Couldn't reach the calendar's server. Try again.",
  bad_password: "Enter the password.",
  bad_url: "Enter the feed's https address.",
  ics_url_mismatch: "That isn't the address this calendar was added with.",
  ics_unreachable: "Couldn't read a calendar at that address. Try again.",
  account_not_found: "This calendar isn't connected any more.",
  not_configured: "Live calendars aren't set up on this server yet.",
  calendar_live_not_deployed: "Live calendars aren't set up on this server yet.",
};

/** A refusal from storeCaldavPassword or storeIcsUrl, in words. */
export function calendarLiveErrorText(err: unknown): string {
  const code = err instanceof Error ? err.message : "";
  return SENTENCES[code] ?? "Couldn't save it. Try again.";
}

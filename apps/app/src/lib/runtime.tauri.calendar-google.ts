// Desktop Google Calendar reads (EB-2). Every login reads through
// calendar-google-web, the same as the web, so the server is the only refresher
// and a revoked login shows Reconnect. The keychain is only the publish source:
// a login connected on this Mac before the server kept a copy has no
// user_integrations row, so its first sync publishes it once, then reads again.

import type { ProviderFetch } from "./runtime.types";

/** `cursor` is passed through to the function (macro-calendar-change-feed). */
type Window = {
  externalAccountId: string;
  timeMin: string;
  timeMax: string;
  cursor?: string | null;
};

type Deps = {
  /** calendar-google-web's events action (throws a GoogleFunctionError when refused). */
  fetchEvents: (input: Window) => Promise<ProviderFetch>;
  /** `calendar_google_publish_booking_token`: keychain token → user_integrations. */
  publish: (loginId: string) => Promise<unknown>;
};

/** Reconnect, in the words the sync loop reads as a revoked sign-in. */
const REAUTH = "google_calendar_reauth:reconnect_google_account";

/** The Rust publish's answers that mean this Mac holds no usable token for the login. */
const NO_KEYCHAIN_TOKEN = [
  "google_calendar_missing_tokens",
  "google_calendar_missing_access_token",
  "google_calendar_not_connected",
  "google_calendar_needs_reconnect",
  "google_calendar_reauth",
];

/**
 * The login's keychain id, `google:{email}`, for either account id form:
 * `google:{email}` (a desktop login) or `google:{email}:{calendarId}` (a picked
 * calendar). The keychain keeps one entry per login, under the id it was connected with.
 */
export function googleLoginId(externalAccountId: string): string {
  const rest = externalAccountId.slice("google:".length);
  const colon = rest.indexOf(":");
  return `google:${colon < 0 ? rest : rest.slice(0, colon)}`;
}

/** The function's own code on a GoogleFunctionError (`reason`), "" for anything else. */
function reasonOf(err: unknown): string {
  const reason = (err as { reason?: unknown } | null)?.reason;
  return typeof reason === "string" ? reason : "";
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err ?? "");
}

export function createDesktopGoogleEvents(deps: Deps) {
  /** Logins published in this session (lowercased): never published twice, so a 409 can't loop. */
  const published = new Set<string>();

  return async function desktopGoogleEvents(input: Window): Promise<ProviderFetch> {
    try {
      return await deps.fetchEvents(input);
    } catch (err) {
      const reason = reasonOf(err);
      if (reason === "google_reauth") throw new Error(REAUTH, { cause: err });
      if (reason !== "google_not_connected") throw err;
    }
    // No server copy. Publish the keychain token once per login, then read again.
    const loginId = googleLoginId(input.externalAccountId);
    const key = loginId.toLowerCase();
    if (published.has(key)) throw new Error(REAUTH);
    try {
      await deps.publish(loginId);
    } catch (err) {
      const msg = messageOf(err);
      if (NO_KEYCHAIN_TOKEN.some((code) => msg.includes(code))) {
        // Nothing to publish from: no token anywhere. Don't ask the keychain again.
        published.add(key);
        throw new Error(REAUTH, { cause: err });
      }
      // Offline or signed out: a passing failure. The next sync tries again.
      throw new Error(`google_calendar_publish_failed:${msg}`, { cause: err });
    }
    published.add(key);
    try {
      return await deps.fetchEvents(input);
    } catch (err) {
      const reason = reasonOf(err);
      if (reason === "google_reauth" || reason === "google_not_connected") {
        throw new Error(REAUTH, { cause: err });
      }
      throw err;
    }
  };
}

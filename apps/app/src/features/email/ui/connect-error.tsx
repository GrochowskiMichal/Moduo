// Honest connect-error copy (AC37): the engine's auth wire codes
// (`mail/auth/mod.rs` AuthError::code) become plain words. An org that blocks
// the OAuth app gets "ask your admin" with the provider's own code in the
// details; Google's testing-mode re-approval says so. Cancelling the provider's
// consent (`access_denied` with no org hint) and a sign-in left unfinished say so in
// plain words; any other wire code reads "Couldn't connect. Try again.", never quoted.

export type ConnectErrorCopy = {
  message: string;
  detail: string | null;
  /** The message says it all: nobody refused (cancelled, unfinished, a bare code). */
  alone?: true;
};

const ADMIN = "admin_consent_required:";
export const CONNECT_CANCELLED = "You cancelled the sign-in.";
export const CONNECT_UNFINISHED = "The sign-in didn't finish. Try again.";
export const CONNECT_FAILED = "Couldn't connect. Try again.";
/** The password connect's codes (`mail_accounts.rs`, `accounts.rs` ConnectError). */
const PASSWORD_CODES: Record<string, string> = {
  auth_rejected: "The server didn't accept that address and password.",
  invalid_email: "That email address doesn't look right.",
  invalid_host: "That server name doesn't look right.",
  oauth_required: "This account signs in with Google. Use Gmail to connect it.",
};
/** A wire code (`oauth_callback_read_failed:…`, `auth_transient:…`), not words. */
const WIRE_CODE = /^[a-z0-9]+(_[a-z0-9]+)+(:|$)/;

export function connectErrorCopy(raw: string): ConnectErrorCopy {
  const text = raw.trim();
  const bare = text.replace(/^Error:\s*/, "");
  const admin = text.indexOf(ADMIN);
  if (admin >= 0) {
    const code = text.slice(admin + ADMIN.length).split(/\s/)[0] || null;
    // Google's consent screen's Cancel comes back as `access_denied`: no admin in it.
    if (code === "access_denied") return { message: CONNECT_CANCELLED, detail: null, alone: true };
    return {
      message:
        "Your organization's admin needs to allow Moduo before this account can connect. Send them this message and try again once they have.",
      detail: code ? `Provider code: ${code}` : null,
    };
  }
  if (text.includes("account_reauth_required")) {
    return {
      message:
        "This account needs a fresh sign-in. While Moduo's Google app is in testing, Google asks again every 7 days.",
      detail: null,
    };
  }
  if (text.includes("account_secret_missing")) {
    return {
      message: "The saved password for this account is gone from the Keychain. Sign in again.",
      detail: null,
    };
  }
  const known = PASSWORD_CODES[bare.split(":")[0]!];
  if (known) return { message: known, detail: null, alone: true };
  if (text.includes("oauth_callback_timeout"))
    return { message: CONNECT_UNFINISHED, detail: null, alone: true };
  if (WIRE_CODE.test(bare)) return { message: CONNECT_FAILED, detail: null, alone: true };
  return { message: text, detail: null };
}

export function ConnectError({ error }: { error: string }) {
  const copy = connectErrorCopy(error);
  return (
    <div role="alert" className="flex flex-col gap-1 text-xs text-destructive">
      <p>{copy.message}</p>
      {copy.detail ? <p className="text-muted-foreground">{copy.detail}</p> : null}
    </div>
  );
}

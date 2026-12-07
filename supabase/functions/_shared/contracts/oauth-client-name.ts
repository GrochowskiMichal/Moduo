// What an OAuth app may call itself in Moduo (macro-oauth-client-name). An
// app names itself when it registers, and that name is the consent screen's
// title and half of every trail line it writes ("Alex · via <name>"). The
// rule follows Macro's MCP broker (services/mcp_auth_proxy/src/domain/
// client_name.rs). The SQL twin, public.workspace_api_keys__oauth_client_name
// (supabase/migrations/20261201105000_oauth_client_name.sql), is the one
// that names connections; it also refuses the names of the person's
// teammates, which this side can't see. oauth-client-name.test.ts keeps the
// two in step.

/** The longest name an app keeps. */
export const OAUTH_CLIENT_NAME_MAX = 64;

/** Punctuation a name keeps besides ASCII letters, digits and spaces; mention
 * and markup characters (`<>@#[]`) are left out. */
export const OAUTH_CLIENT_NAME_PUNCTUATION = "-_.,:()&+'/!";

/** Names that read as Moduo itself, matched as a whole name ignoring case,
 * spaces and punctuation, so an app may still mention Moduo. */
export const RESERVED_OAUTH_CLIENT_NAMES = [
  "Moduo",
  "Moduo AI",
  "Moduo Agent",
  "Moduo Assistant",
  "Moduo Bot",
  "Moduo Team",
  "Moduo Support",
  "Moduo Security",
  "Moduo System",
  "Moduo Admin",
  "Moduo App",
] as const;

// Unicode White_Space (Rust's char::is_whitespace), as the SQL twin lists it
// (its "whitespace:" comment). The SQL twin also checks the reserved names
// through unaccent ("Mödüo", a teammate's "Michał"); this side doesn't.
export const OAUTH_CLIENT_NAME_WHITESPACE = "\\t\\n\\v\\f\\r 0085 00A0 1680 2000-200A 2028 2029 202F 205F 3000";
const WHITESPACE = /[\t\n\v\f\r \u{85}\u{A0}\u{1680}\u{2000}-\u{200A}\u{2028}\u{2029}\u{202F}\u{205F}\u{3000}]/gu;
const DROPPED = /[^A-Za-z0-9 _.,:()&+'/!-]/g;

/** A name lowercased with everything but ASCII letters and digits removed. */
export function oauthNameKey(name: string): string {
  return name.replace(/[^A-Za-z0-9]/g, "").toLowerCase();
}

/**
 * The name an app may go by: printable ASCII letters, digits, spaces and
 * {@link OAUTH_CLIENT_NAME_PUNCTUATION}, whitespace collapsed, cut to
 * {@link OAUTH_CLIENT_NAME_MAX}. `null` when nothing is left or the name is
 * reserved (Moduo's own, or one of `alsoReserved`).
 */
export function oauthClientName(
  raw: string | null | undefined,
  alsoReserved: readonly string[] = [],
): string | null {
  const kept = (raw ?? "")
    .replace(WHITESPACE, " ")
    .replace(DROPPED, "")
    .replace(/ {2,}/g, " ")
    .trim()
    .slice(0, OAUTH_CLIENT_NAME_MAX)
    .trimEnd();
  const key = oauthNameKey(kept);
  // Nothing left, or only punctuation ("---"): no name.
  if (!key) return null;
  const reserved = [...RESERVED_OAUTH_CLIENT_NAMES, ...alsoReserved];
  if (reserved.some((name) => oauthNameKey(name) === key)) return null;
  return kept;
}

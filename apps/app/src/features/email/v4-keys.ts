// Which Mail keys exist only in Mail v4: a tiny module so the app-wide ? sheet can ask
// without loading Mail's legend tables into the first screen (SN-1).

import type { HotkeyId } from "@/lib/hotkeys/registry";

export type MailKeyId = Extract<HotkeyId, `email.${string}`>;

/** Mail v4's reader keys (MV4-3): only v4 lists and binds them; today's Mail leaves them
 *  to the browser (⌘P stays Print). */
export const V4_READER_KEYS: readonly MailKeyId[] = [
  "email.maybe",
  "email.decline",
  "email.schedule",
  "email.discuss",
  "email.assign",
  "email.print",
];

/** Mail v4's panel keys (MV4-5): ⌥4 Details and ⌥5 Note while the panel is hidden. */
export const V4_PANEL_KEYS: readonly MailKeyId[] = ["email.panel-details", "email.panel-note"];

/** Set aside (MV4-6): ⇧S and g h exist only in Mail v4; today's Mail leaves both keys be. */
export const V4_SET_ASIDE_KEYS: readonly MailKeyId[] = ["email.set-aside", "email.go-set-aside"];

/** Recently seen (MV4-9): g r exists only in Mail v4. */
export const V4_PLACE_KEYS: readonly MailKeyId[] = ["email.go-recent"];

/** Keys only Mail v4 lists and binds. */
export const V4_ONLY_KEYS: readonly MailKeyId[] = [
  ...V4_READER_KEYS,
  ...V4_PANEL_KEYS,
  ...V4_SET_ASIDE_KEYS,
  ...V4_PLACE_KEYS,
];

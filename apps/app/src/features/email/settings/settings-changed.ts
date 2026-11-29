// Settings → Mail saved an item (MV4-12a): every settings mirror is its own copy
// (`startEmailSettingsMirror` per caller), so the open Mail page's mirror pulls the
// change now instead of on the next window focus, and the composer's template
// picker and automatic Bcc read it at once.

import type { EmailSettingsMirror } from "./mirror";

export const EMAIL_SETTINGS_CHANGED_EVENT = "moduo:email-settings:changed";

export function announceEmailSettingsChanged(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EMAIL_SETTINGS_CHANGED_EVENT));
}

export function refreshOnSettingsChanged(mirror: Pick<EmailSettingsMirror, "refresh">): () => void {
  if (typeof window === "undefined") return () => {};
  const on = () => void mirror.refresh();
  window.addEventListener(EMAIL_SETTINGS_CHANGED_EVENT, on);
  return () => window.removeEventListener(EMAIL_SETTINGS_CHANGED_EVENT, on);
}

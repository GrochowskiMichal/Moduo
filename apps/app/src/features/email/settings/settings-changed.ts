// Settings → Mail saved an item (MV4-12a): the open Mail page's mirror pulls the
// change now instead of on the next window focus, and the composer's template
// picker and automatic Bcc read it at once. Since DP-0 the screens share one
// mirror per person, so this read mostly finds the save already applied.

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

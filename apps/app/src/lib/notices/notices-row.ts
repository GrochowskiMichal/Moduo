// The bell's row (chat-final call 9). Catch up no longer says "Notifications
// are off in this browser": the bell asks instead. Its panel shows one quiet
// row, "Turn on desktop notices", with a button that asks the browser, while
// the browser hasn't decided. It shows once: answering or putting it away ends
// it for good on this browser, and it never shows once notices are allowed.

import type { BrowserPushState } from "./browser-push";

export const NOTICES_ROW_KEY = "moduo:notices-row";
export const NOTICES_ROW_TITLE = "Turn on desktop notices";

/** Whether the bell offers the row: undecided in the browser, and not put away. */
export function showNoticesRow(
  state: BrowserPushState,
  permission: NotificationPermission | null,
  putAway: boolean,
): boolean {
  return !putAway && state === "off" && permission === "default";
}

export function noticesRowPutAway(): boolean {
  try {
    return window.localStorage.getItem(NOTICES_ROW_KEY) === "done";
  } catch {
    return false;
  }
}

export function putNoticesRowAway(): void {
  try {
    window.localStorage.setItem(NOTICES_ROW_KEY, "done");
  } catch {
    // Private mode: it may show again next session.
  }
}

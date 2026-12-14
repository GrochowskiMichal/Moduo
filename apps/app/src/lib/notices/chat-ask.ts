// The web app's one question about notifications (CV-6b, CH44): the first time
// you open Chat in a browser it asks "Get a notice when someone messages you ·
// Allow · Not now", once per browser; the answer is kept here. Refused (by
// you in the browser, or before), Settings reads "Not allowed by the browser"
// (Catch up's "Notifications are off" line went with call 9: the bell asks).

import type { BrowserPushState } from "./browser-push";

export const CHAT_ASK_KEY = "moduo:chat-notice-ask";
export const CHAT_ASK_TITLE = "Get a notice when someone messages you";

export type ChatAskAnswer = "allowed" | "refused" | "later";

export function readChatAsk(): ChatAskAnswer | null {
  try {
    const value = window.localStorage.getItem(CHAT_ASK_KEY);
    return value === "allowed" || value === "refused" || value === "later" ? value : null;
  } catch {
    return null;
  }
}

export function rememberChatAsk(answer: ChatAskAnswer): void {
  try {
    window.localStorage.setItem(CHAT_ASK_KEY, answer);
  } catch {
    // Private mode: it may ask again next time, never twice in a session.
  }
}

/** Ask only a browser that has never answered and can still say yes. */
export function shouldAskChat(answer: ChatAskAnswer | null, state: BrowserPushState): boolean {
  return answer === null && state === "off";
}

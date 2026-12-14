// Mail's desktop notifications, loaded on the first one so none of it rides in the
// first load (MV4-12, spec §15): a click opens that conversation in Mail. On the
// desktop the notification plugin reports the click (`onAction`, "tap") with the
// notification's id; the browser (the lab on the fixture engine) uses `Notification`
// directly and only when it is already allowed, never asking. During the person's
// Quiet hours (Settings → Time & region) nothing is shown; the badge still counts.

import { ENTITY_OPEN_EVENT } from "@/lib/entity-open";
import { isQuietNow } from "@/lib/quiet-hours";
import { isTauriRuntime } from "@/lib/runtime";
import { getTimeRegion } from "@/lib/time-region";

/** Opens the conversation in Mail (`/email?thread=`), from anywhere in the app. */
export function openMailConversation(threadId: string): void {
  window.dispatchEvent(
    new CustomEvent(ENTITY_OPEN_EVENT, { detail: { type: "email_thread", id: threadId } }),
  );
}

/** Which conversation each shown notification opens, by the notification's id. */
const opens = new Map<number, string>();
let nextId = 1;
let listening: Promise<unknown> | null = null;

type Plugin = typeof import("@tauri-apps/plugin-notification");

/** The plugin's click: the notification's id (or its `extra`) names the conversation. */
function listen(notification: Plugin): Promise<unknown> {
  listening ??= notification
    .onAction((event) => {
      if (event.actionId !== "tap") return;
      const n = event.notification;
      const fromExtra = n?.extra?.threadId;
      const threadId =
        typeof fromExtra === "string" ? fromExtra : n ? opens.get(Number(n.id)) : undefined;
      if (threadId) openMailConversation(threadId);
    })
    .catch(() => {
      listening = null;
    });
  return listening;
}

function notifyBrowser(title: string, body: string, threadId?: string): void {
  if (typeof window === "undefined" || window.Notification?.permission !== "granted") return;
  const shown = new window.Notification(title, { body });
  if (!threadId) return;
  shown.onclick = () => {
    window.focus();
    openMailConversation(threadId);
  };
}

export async function notifyDesktop(title: string, body: string, threadId?: string) {
  if (isQuietNow(getTimeRegion())) return;
  if (threadId && !isTauriRuntime()) return notifyBrowser(title, body, threadId);
  try {
    const notification = await import("@tauri-apps/plugin-notification");
    let granted = await notification.isPermissionGranted();
    if (!granted) granted = (await notification.requestPermission()) === "granted";
    if (!granted) return;
    if (!threadId) return notification.sendNotification({ title, body });
    const id = nextId++;
    opens.set(id, threadId);
    await listen(notification);
    notification.sendNotification({ id, title, body, extra: { threadId } });
  } catch {
    /* no notifications on this platform */
  }
}

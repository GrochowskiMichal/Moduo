// The bell's one question about desktop notices (chat-final call 9): while the
// browser hasn't decided, the panel opens on a quiet row, "Turn on desktop
// notices", whose button asks the browser. Answered or put away, it never
// shows again on this browser; it never shows once notices are allowed.

import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { browserPushState, enableBrowserPush } from "../lib/notices/browser-push";
import { rememberChatAsk } from "../lib/notices/chat-ask";
import {
  NOTICES_ROW_TITLE,
  noticesRowPutAway,
  putNoticesRowAway,
  showNoticesRow,
} from "../lib/notices/notices-row";
import { useAuth } from "../providers/auth-provider";
import { Button } from "./ui/button";
import { IconButton } from "./ui/icon-button";

const permissionNow = (): NotificationPermission | null =>
  typeof Notification === "undefined" ? null : Notification.permission;

export function DesktopNoticesRow() {
  const { runtime, userId } = useAuth();
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (noticesRowPutAway()) return;
    let cancelled = false;
    void browserPushState().then((state) => {
      if (!cancelled) setShown(showNoticesRow(state, permissionNow(), noticesRowPutAway()));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!shown || !runtime || !userId) return null;

  const putAway = () => {
    putNoticesRowAway();
    setShown(false);
  };
  const turnOn = () => {
    putAway();
    enableBrowserPush(runtime, userId).then(
      (after) =>
        rememberChatAsk(after === "on" ? "allowed" : after === "denied" ? "refused" : "later"),
      () => toast("Couldn't turn on notices. Try it in Settings → Preferences."),
    );
  };

  return (
    <div
      data-slot="desktop-notices-row"
      className="flex items-center gap-2 border-b border-border px-4 py-2"
    >
      <p className="min-w-0 flex-1 text-sm text-muted-foreground">{NOTICES_ROW_TITLE}</p>
      <Button size="sm" variant="ghost" onClick={turnOn}>
        Turn on
      </Button>
      <IconButton icon={X} label="Not now" onClick={putAway} />
    </div>
  );
}

export default DesktopNoticesRow;

// HW-21 — On my plate's chat source: your open Catch up items that ask
// something of you, read on mount, when Home is back in front, and when your
// Catch up rows move (an item answered in Chat leaves Home too), through the
// chat port's live feed (`onCatchupChange`).

import { useEffect, useState } from "react";

import { getRuntime } from "@/lib/runtime";

import { EMPTY_PLATE_CHAT, type PlateChatData, readPlateChat } from "../plate-source";
import { useSource, type WidgetSource } from "./use-source";

/** How long a burst of Catch up row changes settles before a re-read (Catch up's own wait). */
const CATCHUP_SETTLE_MS = 400;

/**
 * A count that goes up once a burst of your Catch up rows in this workspace
 * settles (or a gap may have been missed). Idle while `userId` is null or the
 * runtime has no live rows.
 */
function useCatchupStamp(userId: string | null, workspaceId: string | null): number {
  const [stamp, setStamp] = useState(0);
  useEffect(() => {
    const listen = getRuntime()?.chat?.onCatchupChange;
    if (!userId || !listen || typeof window === "undefined") return;
    let timer: number | null = null;
    const stop = listen(userId, (ws) => {
      if (ws !== null && ws !== workspaceId) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        setStamp((n) => n + 1);
      }, CATCHUP_SETTLE_MS);
    });
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      stop();
    };
  }, [userId, workspaceId]);
  return stamp;
}

/** Only with an On my plate tile and Chat to read. */
export function usePlateChatSource(
  wanted: boolean,
  chatVisible: boolean,
  userId: string | null,
  workspaceId: string | null,
): WidgetSource<PlateChatData> {
  const on = wanted && chatVisible;
  const stamp = useCatchupStamp(on ? userId : null, workspaceId);
  return useSource<PlateChatData>(
    "plate-chat",
    on,
    userId,
    workspaceId,
    EMPTY_PLATE_CHAT,
    readPlateChat,
    stamp,
  );
}

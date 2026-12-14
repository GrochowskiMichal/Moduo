// "3 held until Focus ends" (CV-18, #33): your notices a running Focus is
// holding. The server writes them `held_for_focus` and never pushes them; when
// the run stops running it closes them into one summary ("3 messages while you
// focused"). The leader's minute tick carries the count (DP-5: ./tick.ts) and
// shares it with the other tabs.

import { useEffect, useState } from "react";

import { supabaseClient } from "@/lib/runtime.web.client";

import { subscribeTick } from "./tick";

/** The line, or null when nothing is held. */
export function heldLine(count: number): string | null {
  return count > 0 ? `${count} held until Focus ends` : null;
}

/** The count from your own rows (RLS), for a server without client_tick. */
export async function readHeldCount(): Promise<number> {
  const { count, error } = await supabaseClient
    .from("notice_deliveries")
    .select("id", { count: "exact", head: true })
    .eq("held_for_focus", true)
    .is("acked_at", null);
  return error ? 0 : (count ?? 0);
}

/** How many of your notices Focus holds now (0 when none or unknown). The
 * workspace only picks the tick it rides with the open workspace's others. */
export function useHeldForFocus(workspaceId: string | null): number {
  const [count, setCount] = useState(0);
  useEffect(() => subscribeTick(workspaceId, "held", setCount), [workspaceId]);
  return count;
}

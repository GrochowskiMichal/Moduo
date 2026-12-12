// The browser's sources for the people-now store (CV-17): `user_statuses`
// changes over Realtime (read under the table's rule, so only statuses you
// may see arrive) and the tab's visibility. Imported once by the app.
//
// DP-0: the feed asks only for the workspace's members' rows (the filter), so
// a status change elsewhere doesn't wake every open tab.

import { supabaseClient } from "../runtime.web.client";
import { readPeopleNow } from "./api";
import { setDefaultPeopleNowDeps, type StatusChangeSource } from "./store";

let seq = 0;

/** Realtime's `in` filter takes at most 100 values. */
const MAX_FILTER_IDS = 100;

/** The Realtime filter for these members' rows; none past the cap or for no list. */
export function statusesFilter(ids: readonly string[]): string | undefined {
  if (ids.length === 0 || ids.length > MAX_FILTER_IDS) return undefined;
  return `user_id=in.(${ids.join(",")})`;
}

type Socket = Pick<typeof supabaseClient, "channel" | "removeChannel">;

/** The live source on a client: reads the members first, then subscribes. */
export function createStatusesLive(opts: {
  client: Socket;
  memberIds: (workspaceId: string) => Promise<string[]>;
}): StatusChangeSource {
  const { client, memberIds } = opts;
  return (onChange, workspaceId) => {
    let stopped = false;
    let channel: ReturnType<Socket["channel"]> | null = null;
    void memberIds(workspaceId)
      .then(statusesFilter, () => undefined)
      .then((filter) => {
        if (stopped) return;
        seq += 1;
        // Inserts and updates only: clearing and expiry update the row, and a
        // delete (account erasure) passes no read rule, so it isn't asked for.
        const changes = {
          schema: "public",
          table: "user_statuses",
          ...(filter ? { filter } : {}),
        } as const;
        channel = client
          .channel(`user-statuses:${seq}`)
          .on("postgres_changes", { event: "INSERT", ...changes }, () => onChange())
          .on("postgres_changes", { event: "UPDATE", ...changes }, () => onChange())
          .subscribe();
      });
    return () => {
      stopped = true;
      if (channel) void client.removeChannel(channel);
      channel = null;
    };
  };
}

setDefaultPeopleNowDeps(() => ({
  read: readPeopleNow,
  live: createStatusesLive({
    client: supabaseClient,
    // A member may read their workspace's members (RLS).
    memberIds: async (workspaceId) => {
      const { data, error } = await supabaseClient
        .from("workspace_members")
        .select("user_id")
        .eq("workspace_id", workspaceId);
      if (error) throw error;
      return (data ?? []).map((r) => r.user_id);
    },
  }),
  visible: () => typeof document === "undefined" || document.visibilityState === "visible",
  onVisible: (fn) => {
    if (typeof document === "undefined") return () => {};
    const handler = () => {
      if (document.visibilityState === "visible") fn();
    };
    document.addEventListener("visibilitychange", handler);
    return () => document.removeEventListener("visibilitychange", handler);
  },
}));

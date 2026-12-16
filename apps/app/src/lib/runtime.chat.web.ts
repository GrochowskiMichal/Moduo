/**
 * Chat runtime for web and desktop (specs/chat.md, specs/chat-v2.md): the
 * Supabase-backed implementation (`runtime.chat.supabase.ts`) on the app's
 * client (runtime.web.client.ts), read at call time.
 */

import type { ChatRuntime } from "../features/chat/model";
import { readOnlyFetch } from "./min-build";
import { chatRuntimeOn } from "./runtime.chat.supabase";
import { listenCatchup } from "./runtime.web.catchup-live";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, supabaseClient } from "./runtime.web.client";

// The session's token as the client last announced it. On the way out there
// is no time to ask for it: supabase-js reads it behind a lock before each
// request, and a closing page doesn't wait for that.
let exitToken: string | null = null;
supabaseClient.auth.onAuthStateChange((_event, session) => {
  exitToken = session?.access_token ?? null;
});

const exitFetch = readOnlyFetch((...args) => fetch(...args));

/** Read marks on the way out: one keepalive request each, started now, no answer awaited. */
function markReadOnExit(marks: { channelId: string; messageId: string }[]): boolean {
  if (!exitToken) return false;
  for (const { channelId, messageId } of marks) {
    void exitFetch(`${SUPABASE_URL}/rest/v1/rpc/chat_op_mark_read`, {
      method: "POST",
      keepalive: true,
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${exitToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_channel_id: channelId, p_message_id: messageId }),
    }).catch(() => undefined);
  }
  return true;
}

/** Your Catch up rows changing, from the one feed per person (HW-21: Home's On my plate). */
const onCatchupChange: NonNullable<ChatRuntime["onCatchupChange"]> = (userId, listener) =>
  listenCatchup(userId, (event) => {
    if (event.type === "change") listener(event.workspaceId);
    else if (event.type === "joined") listener(null);
  });

export const webChatRuntime: ChatRuntime = {
  ...chatRuntimeOn(() => supabaseClient),
  markReadOnExit,
  onCatchupChange,
};

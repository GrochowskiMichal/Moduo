// HW-21 — On my plate's chat read: your open Catch up items that ask
// something of you (`chat_catchup_open`, your own items only, in conversations
// you can still read), the messages they name, Chat's people and
// conversations. The data context imports this eagerly, so it stays small:
// types and one read, no shaping (`on-my-plate.ts` shapes).

import type { ChatCatchupItem, ChatChannel, ChatMessage, ChatPerson } from "@/features/chat/model";
import type { ModuoRuntime } from "@/lib/runtime.types";

/** What the plate's chat source holds. */
export type PlateChatData = {
  items: readonly ChatCatchupItem[];
  /** The messages the items name, by id. */
  messages: Readonly<Record<string, ChatMessage>>;
  people: readonly ChatPerson[];
  channels: readonly ChatChannel[];
};

export const EMPTY_PLATE_CHAT: PlateChatData = {
  items: [],
  messages: {},
  people: [],
  channels: [],
};

/**
 * The Catch up reasons that ask something of you: a direct message, a mention
 * of you or your team, a reply in your chain. Broadcasts and quiet lines stay
 * in Catch up.
 */
export const PLATE_CHAT_REASONS: ReadonlySet<ChatCatchupItem["reason"]> = new Set<
  ChatCatchupItem["reason"]
>(["dm", "mention", "team_mention", "reply"]);

/** One read of the plate's chat; throws when Chat can't be read (the source keeps its last value). */
export async function readPlateChat(rt: ModuoRuntime, workspaceId: string): Promise<PlateChatData> {
  const [open, people, channels] = await Promise.all([
    rt.chat.catchupOpen(workspaceId),
    rt.chat.people(workspaceId),
    rt.chat.listChannels(workspaceId),
  ]);
  if (open.error) throw new Error(open.error.message);
  if (people.error) throw new Error(people.error.message);
  const items = open.data.filter((i) => PLATE_CHAT_REASONS.has(i.reason));
  const ids = [...new Set(items.map((i) => i.messageId).filter((id): id is string => !!id))];
  const messages: Record<string, ChatMessage> = {};
  if (ids.length > 0) {
    const read = await rt.chat.messages(ids);
    if (read.error) throw new Error(read.error.message);
    for (const m of read.data) messages[m.id] = m;
  }
  return { items, messages, people: people.data, channels };
}

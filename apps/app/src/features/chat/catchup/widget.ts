// Home's Catch up widget (HW-25, W50; studio-group2.js `catchW`; before it
// CV-22, CH35, prototype round 5 frame 8): what's waiting for you, newest
// first, in the Catch up list's own words. Pure: the Home source passes what
// Catch up's read holds (`readCatchupChat`), and the tile fits the rows by
// pixels, so every row comes back.
//
// A row: who (bold), why it's yours, the time, and what they said (the
// second line). A quiet line (someone added you to a channel) is listed but
// never counted, and says nothing more. The D.I. room shows only while
// agents are on (ANW-7).

import { messageTree } from "../markup-v2/cache";
import { toExcerptText } from "../markup-v2/text";
import { DI_TYPE } from "../markup-v2/types";
import type { ChatCatchupItem, ChatChannel, ChatMessage, ChatPerson, ChatUnread } from "../model";
import { authorName } from "../stream/author";
import { buildCatchup } from "./model";

export type CatchupWidgetRow = {
  /** The Catch up item. */
  id: string;
  /** The person the line is about, drawn bold (null: a sentence on its own). */
  who: string | null;
  /** Their user id, for the avatar. */
  whoId: string | null;
  /** Why it's yours: "mentioned you, design", "sent you a message"… */
  line: string;
  /** What they said, as one line of text ("" for a quiet line or a message we can't read). */
  snippet: string;
  at: string;
  quiet: boolean;
  channelId: string;
  /** The message the item was shown on (Done names it; Reply and open go to it). */
  messageId: string | null;
};

export type CatchupWidgetView = {
  rows: CatchupWidgetRow[];
  /** Items waiting (quiet lines are listed, never counted). */
  count: number;
};

const HOME_WORDS: Partial<Record<ChatCatchupItem["reason"], string>> = {
  dm: "sent you a message",
  reply: "replied in your chain",
};

/** How a mention reads in a snippet: "@Ana", "@team", "@D.I.". */
function mentionNamer(people: Readonly<Record<string, ChatPerson>>) {
  const fixed: Record<string, string> = { team: "@team", [DI_TYPE]: "@D.I." };
  return (type: string, id: string) =>
    type === "person"
      ? `@${people[id]?.name ?? "former member"}`
      : (fixed[type] ?? "a linked item");
}

function snippetOf(
  message: ChatMessage | undefined,
  nameOf: (type: string, id: string) => string,
): string {
  if (!message || message.deletedAt) return "";
  return toExcerptText(messageTree(message.id, message.updatedAt, message.body), nameOf).trim();
}

export function shapeCatchupWidget(input: {
  items: readonly ChatCatchupItem[];
  messages: Readonly<Record<string, ChatMessage>>;
  channels: Readonly<Record<string, ChatChannel>>;
  /** Per conversation: an Every-message line says how many are new ("acme, 3 new"). */
  unread?: Readonly<Record<string, ChatUnread>>;
  people: Readonly<Record<string, ChatPerson>>;
  selfId: string;
  /** Agents on for the workspace: the D.I. room's items show only then (ANW-7). */
  anwOn: boolean;
}): CatchupWidgetView {
  const { messages, channels, unread = {}, people, selfId, anwOn } = input;
  const items = anwOn ? input.items : input.items.filter((i) => !channels[i.channelId]?.anwRoom);
  const personOf = (id: string) => people[id];
  const messageOf = (item: ChatCatchupItem) =>
    item.messageId ? messages[item.messageId] : undefined;
  const nameOf = mentionNamer(people);
  const groups = buildCatchup({
    items,
    channels,
    unread,
    selfId,
    personOf,
    authorOf: (item) => {
      const m = messageOf(item);
      return m ? authorName(m, m.authorId ? personOf(m.authorId) : undefined) : null;
    },
    order: "newest",
  });
  const all = groups.flatMap((g) => g.rows);
  const rows = all.map((row): CatchupWidgetRow => {
    const { item } = row;
    const named = row.quiet || item.reason === "every_message" || item.reason === "dm";
    const channel = channels[item.channelId];
    const conversation = channel ? (channel.kind === "channel" ? channel.name : null) : null;
    const message = messageOf(item);
    const whoId = row.quiet ? item.actorId : (message?.authorId ?? null);
    // The frame's words for a person's own lines; everything else as Catch up says it.
    const why = !row.who ? row.why : (HOME_WORDS[item.reason] ?? row.why);
    return {
      id: item.id,
      who: row.who,
      whoId: row.who ? whoId : null,
      line: !named && conversation ? `${why}, ${conversation}` : why,
      snippet: row.quiet ? "" : snippetOf(message, nameOf),
      at: item.at,
      quiet: row.quiet,
      channelId: item.channelId,
      messageId: item.messageId,
    };
  });
  return { rows, count: rows.filter((r) => !r.quiet).length };
}

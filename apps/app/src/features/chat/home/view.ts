// HW-15 — W37 View's Chat source (specs/home-widgets.md, studio-group1.js
// `viewW` / `chatRow`): a channel's newest messages, drawn as Chat's row:
// who wrote it, their words on one line, and when. Pure: the widget passes
// the messages the dashboard read (`page()`, oldest first) and the people.

import { messageTree } from "../markup-v2/cache";
import { toExcerptText } from "../markup-v2/text";
import { DI_TYPE } from "../markup-v2/types";
import type { ChatChannel, ChatMessage, ChatPerson } from "../model";
import { authorName, viaDi } from "../stream/author";
import { wrappedReplyIds } from "../timeline";

export type ChatViewRow = {
  id: string;
  channelId: string;
  /** The name it reads under ("Former member" for someone who left). */
  who: string;
  /** Their user id, for the avatar's colour (null: an app). */
  whoId: string | null;
  /** Their photo, when they have one. */
  avatarUrl: string | null;
  /** Posted by a D.I. (the round "D.I." avatar). */
  di: boolean;
  /** Their words on one line: references read as Chat's excerpts do. */
  text: string;
  /** When it was posted (ISO). */
  at: string;
};

/**
 * The stream as Chat draws it, newest first: messages only (a server line,
 * a move, isn't one), never a deleted one, and a wrapped chain's replies
 * stay in their chain (CV-12).
 */
export function chatViewRows(input: {
  messages: readonly ChatMessage[];
  people: readonly ChatPerson[];
  /** A date chip as the stream draws it ("Tomorrow", "Dec 9"). */
  dayOf?: (day: string) => string;
}): ChatViewRow[] {
  const people = new Map(input.people.map((p) => [p.userId, p]));
  const wrapped = wrappedReplyIds(input.messages, () => undefined);
  const nameOf = (type: string, id: string) =>
    type === "person"
      ? `@${people.get(id)?.name ?? "former member"}`
      : type === "team"
        ? "@team"
        : type === DI_TYPE
          ? "@D.I."
          : "a linked item";
  return input.messages
    .filter((m) => m.kind === "message" && !m.deletedAt)
    .filter((m) => !wrapped.has(m.id))
    .map((m) => ({
      id: m.id,
      channelId: m.channelId,
      who: authorName(m, m.authorId ? people.get(m.authorId) : undefined),
      whoId: m.authorId,
      avatarUrl: (m.authorId && people.get(m.authorId)?.avatarUrl) || null,
      di: viaDi(m),
      text: toExcerptText(messageTree(m.id, m.updatedAt, m.body), nameOf, input.dayOf),
      at: m.createdAt,
    }))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || (b.id < a.id ? -1 : 1));
}

/** The channels a View can show: live channels (no DMs), the D.I. room only while agents are on. */
export function viewChannels(channels: readonly ChatChannel[], anwOn: boolean): ChatChannel[] {
  return channels
    .filter((c) => c.kind === "channel" && !c.archivedAt && (anwOn || !c.anwRoom))
    .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "") || (a.id < b.id ? -1 : 1));
}

/** A channel's name as Chat writes it: "#northwind". */
export function channelLabel(channel: Pick<ChatChannel, "name"> | undefined): string | null {
  return channel?.name ? `#${channel.name}` : null;
}

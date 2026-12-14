// ANW-7: the D.I. channel (`chat_channels.anw_room`) shows only while ANW is
// on for the workspace (specs/anw-v1.md, "the channel is hidden when off").
// The server keeps it and refuses posts there while off; the app leaves it,
// its membership and its counts out of every list.

import type { ChatSnapshot } from "../store/store";

type Lists = Pick<ChatSnapshot, "channels" | "mine" | "unread">;

function without<T>(rec: Record<string, T>, id: string): Record<string, T> {
  if (!(id in rec)) return rec;
  const { [id]: _gone, ...rest } = rec;
  return rest;
}

/** The snapshot without the D.I. channel while ANW is off; the same object otherwise. */
export function hideAnwRoom<S extends Lists>(snap: S, anwOn: boolean): S {
  if (anwOn) return snap;
  const room = Object.values(snap.channels).find((c) => c.anwRoom);
  if (!room) return snap;
  return {
    ...snap,
    channels: without(snap.channels, room.id),
    mine: without(snap.mine, room.id),
    unread: without(snap.unread, room.id),
  };
}

import type { OwnedCopies } from "../../../lib/sync/kernel/registry";
import type { ChatUnread } from "../model";
import type { ChatDeviceCopy, ChatOutboxEntry } from "./device-copy";

/** A conversation with nothing unread. */
export const ZERO = (channelId: string): ChatUnread => ({
  channelId,
  unread: 0,
  mentions: 0,
  addressed: 0,
  catchup: 0,
});

export function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** Chat's device copies as the person lifecycle sees them. */
export function chatCopies(copy: ChatDeviceCopy): OwnedCopies<ChatOutboxEntry> {
  return {
    keys: () => copy.owners(),
    keepOnlyWaiting: (owner, inMemory, handled) => copy.keepOnlyWaiting(owner, inMemory, handled),
    deleteWhere: (match) => copy.deleteWhere(match),
    clear: () => copy.clear(),
  };
}

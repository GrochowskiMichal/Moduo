// HW-48 — what Project progress reads that no other source holds: the names of
// the workspace's clients (contacts and companies), so a project's title row
// can say whose it is (the studio's `progressW`: the client on the right).
// Read only while a Project progress tile is placed and Contacts can be read;
// without access the title row leaves the client out.

import { useSource, type WidgetSource } from "./use-source";

/** A client's name by its contact or company id (deleted ones left out). */
export type ClientNames = Readonly<Record<string, string>>;

export const NO_CLIENT_NAMES: ClientNames = {};

export function useClientNamesSource(
  placed: boolean,
  /** Contacts readable at all: with access "none" nothing is read. */
  contactsVisible: boolean,
  userId: string | null,
  workspaceId: string | null,
): WidgetSource<ClientNames> {
  return useSource<ClientNames>(
    "client-names",
    placed && contactsVisible,
    userId,
    workspaceId,
    NO_CLIENT_NAMES,
    async (rt, ws) => {
      const book = await rt.contacts.list(ws);
      const names: Record<string, string> = {};
      for (const c of book.contacts) if (!c.deletedAt && c.name) names[c.id] = c.name;
      for (const co of book.companies) if (!co.deletedAt && co.name) names[co.id] = co.name;
      return names;
    },
  );
}

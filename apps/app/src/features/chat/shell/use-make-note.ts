// "Make a note" (chat-final CF-11, call 22; Notes' N19): ⋯ on a message, or
// Note on the multi-select mode row. One note in your Notes Inbox quoting
// the messages in order with their authors and times, titled with the
// conversation and the date, linked from the first message so it reads
// "Became a note". Private to you when the conversation is private (the
// server decides). Captured quietly: a toast with Open, nothing navigates by
// itself (Notes' rule against deep-linking a note made elsewhere at once).

import { useCallback, useContext, useRef } from "react";
import { toast } from "sonner";

import { useDiNames } from "@/features/anw/di-names";
import { WorkspaceContext } from "@/features/workspaces/workspace-context";
import { ENTITY_OPEN_EVENT } from "@/lib/entity-open";

import { DI_TYPE, messageTree } from "../markup-v2";
import type { ChatChannel, ChatMessage, ChatPerson, ChatRuntime } from "../model";
import { authorName } from "../stream/rows";
import { conversationTitle } from "./sidebar-model";
import { noteTitle } from "./task-words";

type Made = { type: string; id: string };

/** The picked messages a note quotes: sent, live messages, oldest first. */
export function noteMessages(picked: readonly ChatMessage[]): ChatMessage[] {
  return (
    picked
      .filter((m) => m.kind === "message" && !m.sendState && !m.deletedAt)
      // The server links the first by (created_at, id): the same tie-break.
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  );
}

/**
 * The verb for the stream (`onNoteMany`), or undefined when you can't add
 * notes in this workspace (no item then).
 */
export function useMakeNote(
  chat: ChatRuntime | null,
  channels: Readonly<Record<string, ChatChannel>>,
  selfId: string,
  personOf: (id: string) => ChatPerson | undefined,
  onMade: (messageId: string, item: Made) => void,
): ((ms: ChatMessage[]) => void) | undefined {
  const lane = useContext(WorkspaceContext)?.modulePermissions.notes;
  const diName = useDiNames();
  const busy = useRef(false);
  // The id minted for a selection, kept until the server answers: a second
  // try after a lost answer gets the note it already made, not a second one.
  const pending = useRef(new Map<string, string>());

  const make = useCallback(
    async (picked: ChatMessage[]) => {
      const ms = noteMessages(picked);
      const first = ms[0];
      if (!chat || !first) return;
      if (busy.current) {
        toast("Still making the last note.");
        return;
      }
      busy.current = true;
      try {
        const where = channels[first.channelId];
        const key = ms.map((m) => m.id).join(",");
        const noteId = pending.current.get(key) ?? crypto.randomUUID();
        pending.current.set(key, noteId);
        // The Notes editor's nodes load only now, off Chat's first load.
        const { buildMessagesNote } = await import("./note-doc");
        const built = buildMessagesNote(noteId, {
          channelId: first.channelId,
          messages: ms.map((m) => ({
            author: authorName(m, m.authorId ? personOf(m.authorId) : undefined),
            at: m.createdAt,
            blocks: messageTree(m.id, m.updatedAt, m.body),
            fileCount: m.fileCount ?? 0,
          })),
          mentionText: (type, id) =>
            type === "person"
              ? `@${personOf(id)?.name ?? "former member"}`
              : type === "team"
                ? "@team"
                : type === DI_TYPE
                  ? `@${diName(id) ?? "D.I."}`
                  : null,
        });
        if (!built) {
          toast("Couldn't make the note.");
          return;
        }
        const made = await chat.makeNote({
          noteId,
          messageIds: ms.map((m) => m.id),
          title: noteTitle(
            where ? conversationTitle(where, selfId, personOf) : "Conversation",
            first.createdAt,
          ),
          docStateB64: built.docStateB64,
          bodyText: built.bodyText,
          bodyMd: built.bodyMd,
        });
        pending.current.delete(key);
        onMade(first.id, { type: "note", id: made.id });
        toast("Note made", {
          id: `chat-note-${made.id}`,
          action: {
            label: "Open",
            onClick: () =>
              window.dispatchEvent(
                new CustomEvent(ENTITY_OPEN_EVENT, { detail: { type: "note", id: made.id } }),
              ),
          },
        });
      } catch (err) {
        toast(err instanceof Error && err.message ? err.message : "Couldn't make the note.");
      } finally {
        busy.current = false;
      }
    },
    [chat, channels, selfId, personOf, diName, onMade],
  );

  const run = useCallback((ms: ChatMessage[]) => void make(ms), [make]);
  return lane === "edit" || lane === "admin" ? run : undefined;
}

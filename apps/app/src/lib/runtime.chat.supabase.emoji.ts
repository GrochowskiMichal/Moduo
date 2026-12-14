/**
 * Chat's custom emoji on Supabase (CV-20), split out of `runtime.chat.supabase.ts`
 * (the size ratchet): the workspace's list, the private bucket's uploads and
 * signed URLs, and the add and remove ops. They throw on `error`, as the rest
 * of the conversation reads and ops do.
 */

import { CUSTOM_EMOJI_PER_WORKSPACE } from "@contracts/vocabularies";

import { mapCustomEmoji } from "../features/chat/emoji/model";
import type { ChatRuntime } from "../features/chat/model";
import { type Db, DbError } from "./runtime.db";

/** The private bucket custom emoji images live in (CV-20). */
const CHAT_EMOJI_BUCKET = "chat-emoji";
const CUSTOM_EMOJI_COLUMNS =
  "id, workspace_id, name, storage_path, poster_path, mime, width, height, bytes, animated, created_by, created_at, deleted_at";

function fail(error: { message: string } | null): void {
  if (error) throw new DbError(error);
}

function single<T>(data: unknown, mapper: (r: unknown) => T | null, what: string): T {
  const row = Array.isArray(data) ? data[0] : data;
  const mapped = mapper(row);
  if (!mapped) throw new Error(`The ${what} operation returned nothing.`);
  return mapped;
}

type EmojiOps = Pick<
  ChatRuntime,
  | "customEmoji"
  | "uploadEmojiImage"
  | "beginCustomEmoji"
  | "addCustomEmoji"
  | "removeCustomEmoji"
  | "emojiUrls"
>;

export function chatEmojiOn(db: () => Db): EmojiOps {
  return {
    async customEmoji(workspaceId) {
      const { data, error } = await db()
        .from("chat_custom_emoji")
        .select(CUSTOM_EMOJI_COLUMNS)
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(CUSTOM_EMOJI_PER_WORKSPACE);
      fail(error);
      return (Array.isArray(data) ? data : [])
        .map(mapCustomEmoji)
        .filter((e): e is NonNullable<typeof e> => e !== null);
    },

    async uploadEmojiImage(path, image, mime) {
      const { error } = await db()
        .storage.from(CHAT_EMOJI_BUCKET)
        .upload(path, image, { contentType: mime, upsert: false, cacheControl: "31536000" });
      if (error) throw new Error(error.message);
    },

    async beginCustomEmoji(workspaceId) {
      const { data, error } = await db().rpc("chat_op_custom_emoji_begin", {
        p_workspace_id: workspaceId,
      });
      fail(error);
      if (typeof data !== "string") throw new Error("Couldn't start the upload.");
      return data;
    },

    async addCustomEmoji(input) {
      const { data, error } = await db().rpc("chat_op_custom_emoji_add", {
        p_upload_id: input.uploadId,
        p_name: input.name,
        p_mime: input.mime,
        p_width: input.width,
        p_height: input.height,
        p_bytes: input.bytes,
        p_animated: input.animated,
      });
      fail(error);
      return single(data, mapCustomEmoji, "add emoji");
    },

    async removeCustomEmoji(id) {
      const { data, error } = await db().rpc("chat_op_custom_emoji_remove", { p_id: id });
      fail(error);
      return single(data, mapCustomEmoji, "remove emoji");
    },

    async emojiUrls(paths, ttlSeconds) {
      const out = new Map<string, string>();
      if (paths.length === 0) return out;
      const { data, error } = await db()
        .storage.from(CHAT_EMOJI_BUCKET)
        .createSignedUrls([...paths], ttlSeconds);
      fail(error);
      for (const item of data ?? []) {
        if (item.path && item.signedUrl && !item.error) out.set(item.path, item.signedUrl);
      }
      return out;
    },
  };
}

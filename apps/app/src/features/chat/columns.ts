// The message columns a client ever reads (CV-1, CV-0 spike 3): every read and
// the Realtime binding's `select` name exactly these. `search_tsv` and
// `body_text` (search only) and `client_id` (v1 rows only; v2 sends key on `id`)
// stay off the wire; never `select *` on chat_messages.

export const CHAT_MESSAGE_COLUMN_LIST = [
  "id",
  "workspace_id",
  "channel_id",
  "parent_id",
  "reply_to_id",
  "kind",
  "event",
  "format_version",
  "author_id",
  "author_kind",
  "author_label",
  // CV-21: the key a post went through (its creator is author_id).
  "api_key_id",
  // ANW-3: the D.I. a post went through a bound key as (its name is author_label).
  "di_id",
  // ANW-7: a D.I.'s typed message (its tag), the item its thread is about and the D.I. it addresses.
  "di_act",
  "topic_type",
  "topic_id",
  "addressed_di",
  // ANW-8/9/11: the proposal or question a message stands for, and a proposal's state (the app draws its card).
  "anw_ref_type",
  "anw_ref_id",
  "anw_state",
  "body",
  "mentioned_user_ids",
  "mentioned_team_ids",
  "mentions_everyone",
  "reactions",
  "reply_count",
  "last_reply_at",
  "reply_user_ids",
  "wrapped_at",
  "wrapped_by",
  "settled_id",
  "reopened_at",
  "reopened_by",
  // CV-9: how many files it holds (0 when none; the stream reads them only then).
  "file_count",
  "pinned_at",
  "pinned_by",
  "decision_at",
  "decision_by",
  // CF-7: the sender removed the link preview.
  "link_preview_hidden_at",
  "edited_at",
  "deleted_at",
  "created_at",
  "updated_at",
] as const;

export const CHAT_MESSAGE_COLUMNS = CHAT_MESSAGE_COLUMN_LIST.join(", ");

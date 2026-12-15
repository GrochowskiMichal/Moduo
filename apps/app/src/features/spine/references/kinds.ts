// The registry's types as reference kinds, and the words a reference uses
// for them. The spine's entity types are open strings; a few have two names
// (an email is `email_thread` in the registry and `email` in older links; a
// project is a `bucket` in the database).

import type { ReferenceKind, ReferenceRef } from "./types";

const KIND_BY_TYPE: Record<string, ReferenceKind> = {
  task: "task",
  email: "email",
  email_thread: "email",
  contact: "contact",
  company: "company",
  note: "note",
  event: "event",
  project: "project",
  bucket: "project",
  tag: "tag",
  chat_message: "message",
  chat_channel: "conversation",
};

/** The reference kind for an entity type; anything unknown is `other`. */
export function referenceKind(type: string): ReferenceKind {
  // Own keys only: a type comes from stored or typed text (a description's
  // `moduo://` link, call #15), and "constructor" or "__proto__" must not
  // reach Object.prototype.
  return Object.hasOwn(KIND_BY_TYPE, type) ? KIND_BY_TYPE[type] : "other";
}

/** The stable cache key of a reference: its kind and id (`email_thread:x` = `email:x`). */
export function referenceKey(ref: ReferenceRef): string {
  const kind = referenceKind(ref.type);
  return `${kind === "other" ? ref.type : kind}:${ref.id}`;
}

const NOUN: Record<ReferenceKind, string> = {
  task: "task",
  email: "email",
  contact: "contact",
  company: "company",
  note: "note",
  event: "event",
  project: "project",
  tag: "tag",
  message: "message",
  conversation: "conversation",
  other: "item",
};

/** The word for one of these: "task", "email", "item". */
export function referenceNoun(kind: ReferenceKind): string {
  return Object.hasOwn(NOUN, kind) ? NOUN[kind] : NOUN.other;
}

/** A deleted item's whole label: "Deleted task", "Deleted note" (no title, call 55). */
export function deletedLabel(kind: ReferenceKind): string {
  return `Deleted ${referenceNoun(kind)}`;
}

/** An archived item in words: "Website, archived" (its noun when it has no name; chat-final call 34). */
export function archivedLabel(kind: ReferenceKind, title: string): string {
  return `${title.trim() || `Archived ${NOUN[kind]}`}${title.trim() ? ", archived" : ""}`;
}

/** What an item you can't open reads as, everywhere (no title, no type). */
export const PRIVATE_ITEM_LABEL = "Private item";

/** Where an "Open in …" action goes, for the panel's open-full button. */
export function openInLabel(kind: ReferenceKind): string | null {
  switch (kind) {
    case "task":
    case "project":
      return "Open in Tasks";
    case "email":
      return "Open in Email";
    case "contact":
    case "company":
      return "Open in Contacts";
    case "note":
      return "Open in Notes";
    case "event":
      return "Open in Calendar";
    case "message":
    case "conversation":
      return "Open in Chat";
    default:
      return null;
  }
}

/** The kinds that can show as a card (a tag is only ever a link). */
export function canShowAsCard(kind: ReferenceKind): boolean {
  return kind !== "tag" && kind !== "other";
}

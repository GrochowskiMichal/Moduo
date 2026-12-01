// Connective-tissue spine — the link substrate (block CT-1).
//
// The pure-TS half of the keystone: the canonical `relation_kind` / `origin`
// sets, the entity/link model types, the closed-set validator, and the
// direction-agnostic dedupe key. Mirrors the Supabase shape defined in
// supabase/migrations/20260625120000_spine_entity_links.sql and the canonical
// data sketch in .design/connective-tissue/DESIGN_BRIEF.md §Data.
//
// Entity addressing is polymorphic: an entity is a `(type, id)` pair. `type` is
// an open string (like TagLink.entityType) so new modules participate without a
// code change — but the well-known set is enumerated below for the picker/search.

import {
  LINK_ORIGINS,
  type LinkOrigin,
  RELATION_KINDS,
  type RelationKind,
  USER_RELATION_KINDS,
} from "@contracts/vocabularies";

export type { LinkOrigin, RelationKind };
export { LINK_ORIGINS, RELATION_KINDS, USER_RELATION_KINDS };

/** The default kind when a gesture implies no stronger relationship. */
export const DEFAULT_RELATION_KIND: RelationKind = "references";

/** Sentence-case display labels for each relation kind (hub meta, kind picker). */
export const RELATION_KIND_LABELS: Record<RelationKind, string> = {
  references: "References",
  "spawned-from": "Created from",
  blocks: "Blocks",
  attachment: "Attachment",
  mentions: "Mentions",
  "works-at": "Works at",
  "follow-up": "Follow-up",
  "paid-by": "Paid by",
  "conversation-of": "Conversation",
};

/**
 * How a link came to exist — used for trust signals and dedupe. `manual` is the
 * default; `drag` / `mention` / `ref` / `suggest` record the originating gesture.
 */
/** The default origin when no originating gesture is recorded. */
export const DEFAULT_LINK_ORIGIN: LinkOrigin = "manual";

/**
 * Well-known entity types. Polymorphic `entity_type` stays an open string (so a
 * new module needs no change here), but these are the alpha-known types used to
 * scope the search / @mention picker and to resolve a default type icon.
 */
export const KNOWN_ENTITY_TYPES = [
  "task",
  "contact",
  "company",
  "note",
  "email",
  "event",
  "payment",
  "project",
  "file",
] as const;

/** A polymorphic entity address. `type` is open by design (see above). */
export type EntityType = string;

/** A reference to any entity in the spine: a `(type, id)` pair. */
export type EntityRef = {
  type: EntityType;
  id: string;
};

/**
 * A row from the central `entities` registry — the denormalized projection that
 * powers search, the @mention/`/ref` picker, and roll-up label resolution.
 */
export type EntityRecord = {
  workspaceId: string;
  type: EntityType;
  id: string;
  label: string;
  icon: string | null;
  deletedAt: string | null;
};

/**
 * A typed, polymorphic link between two entities — THE keystone. Direction is
 * preserved in source/target; uniqueness (see {@link deriveLinkKey}) is
 * direction-agnostic.
 */
export type EntityLink = {
  id: string;
  workspaceId: string;
  sourceType: EntityType;
  sourceId: string;
  targetType: EntityType;
  targetId: string;
  relationKind: RelationKind;
  origin: LinkOrigin;
  createdBy: string | null;
  createdAt: string;
  deletedAt: string | null;
};

/** Type guard: is `value` one of the closed relation kinds? */
export function isRelationKind(value: unknown): value is RelationKind {
  return typeof value === "string" && (RELATION_KINDS as readonly string[]).includes(value);
}

/** Type guard: is `value` one of the closed link origins? */
export function isLinkOrigin(value: unknown): value is LinkOrigin {
  return typeof value === "string" && (LINK_ORIGINS as readonly string[]).includes(value);
}

/**
 * Normalize an arbitrary kind input to a valid {@link RelationKind}, falling
 * back to the default. Use at the boundary when a kind may be untrusted; use
 * {@link isRelationKind} when an invalid kind should be rejected instead.
 */
export function coerceRelationKind(value: unknown): RelationKind {
  return isRelationKind(value) ? value : DEFAULT_RELATION_KIND;
}

/** A conversation or a message: links to them follow Chat's rules. */
export function isChatEnd(type: string): boolean {
  return type === "chat_channel" || type === "chat_message";
}

/**
 * Whether the server owns this item's mention links: every save of a task's
 * description or a note's text re-reads its references and replaces the
 * links with origin `mention` (spine__sync_refs), so a chip that goes takes
 * its link with it. A chip there writes no link from the client.
 */
export function textOwnsMentions(type: string): boolean {
  return type === "task" || type === "note";
}

/**
 * A link only Chat writes: "Mentioned in" (a mention, or an inline reference,
 * with a conversation or a message at either end; the send and edit write it)
 * and a conversation's link to its item (`conversation-of`, mirrored from the
 * conversation's Details). No other path makes, moves or retypes one.
 */
export function isChatOwnedLink(link: {
  sourceType: string;
  targetType: string;
  relationKind: string;
  origin?: string | null;
}): boolean {
  return (
    link.relationKind === "conversation-of" ||
    ((isChatEnd(link.sourceType) || isChatEnd(link.targetType)) &&
      (link.relationKind === "mentions" || link.origin === "ref"))
  );
}

/** Are two entity refs the same entity? (A self-link target.) */
export function isSameEntity(a: EntityRef, b: EntityRef): boolean {
  return a.type === b.type && a.id === b.id;
}

/** A self-link is two refs pointing at the same entity — always rejected. */
export function isSelfLink(a: EntityRef, b: EntityRef): boolean {
  return isSameEntity(a, b);
}

/** Stable token for one endpoint, matching the SQL `type || ':' || id`. */
function endpointToken(ref: EntityRef): string {
  return `${ref.type}:${ref.id}`;
}

/**
 * Direction-agnostic dedupe key for an unordered entity pair — the TS mirror of
 * the `pair_key` generated column (least/greatest of the two `type:id` tokens).
 * Identical regardless of which ref is passed first, so `(a,b)` and `(b,a)`
 * collapse to one link. Combine with a {@link RelationKind} for the full
 * uniqueness key (one live link per workspace, unordered pair, kind).
 * JS `<=` is code-unit order, which SQL matches only under `COLLATE "C"` (the
 * default locale collation orders non-ASCII differently): keep `spine_pair_key()`
 * and this in lockstep.
 */
export function deriveLinkKey(a: EntityRef, b: EntityRef): string {
  const ta = endpointToken(a);
  const tb = endpointToken(b);
  const [lo, hi] = ta <= tb ? [ta, tb] : [tb, ta];
  return `${lo}|${hi}`;
}

/** The full direction-agnostic uniqueness key: unordered pair + relation kind. */
export function deriveLinkUniquenessKey(a: EntityRef, b: EntityRef, kind: RelationKind): string {
  return `${deriveLinkKey(a, b)}#${kind}`;
}

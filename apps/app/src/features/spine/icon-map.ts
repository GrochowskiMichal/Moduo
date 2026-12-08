// Connective-tissue spine — entity-type → type glyph (block CT-2).
//
// The single place that resolves a polymorphic entity type (or the registry's
// stored `icon` hint) to a lucide icon, so hub rows, ref chips, and search
// results show a consistent type glyph. Mirrors the icon-map pattern in
// src/features/mindmap/ui/node-icons.tsx.

import type { LucideIcon } from "lucide-react";
import {
  Building2,
  Calendar,
  CircleCheck,
  CreditCard,
  FileText,
  FolderKanban,
  Link2,
  Lock,
  Mail,
  MessageCircle,
  MessageSquare,
  Paperclip,
  Receipt,
  User,
} from "lucide-react";

/** Type-glyph by well-known entity type. Open by design — unknown → fallback. */
const ENTITY_TYPE_ICONS: Record<string, LucideIcon> = {
  task: CircleCheck,
  project: FolderKanban,
  bucket: FolderKanban,
  note: FileText,
  email: Mail,
  email_thread: Mail,
  comment: MessageSquare,
  contact: User,
  company: Building2,
  payment: CreditCard,
  invoice: Receipt,
  event: Calendar,
  file: Paperclip,
  // Chat (CV-10): a channel, a private one, a direct message, a message.
  // One bubble for every channel, as Chat draws it: "#" is tags (call 33).
  chat_channel: MessageCircle,
  chat_private: Lock,
  chat_dm: MessageCircle,
  chat_message: MessageSquare,
};

/** The fallback glyph for an unknown/unmapped entity type. */
export const FALLBACK_ENTITY_ICON: LucideIcon = Link2;

/**
 * Resolve an entity to its type glyph. Prefers the registry's stored `icon`
 * hint when it names a known type; otherwise falls back to the entity type,
 * then to a neutral link glyph.
 */
export function resolveEntityIcon(entityType: string, iconHint?: string | null): LucideIcon {
  // Own keys only: a type can come from stored text (a description's
  // `moduo://constructor/…` link would otherwise hand back Object as an icon).
  if (iconHint && Object.hasOwn(ENTITY_TYPE_ICONS, iconHint)) return ENTITY_TYPE_ICONS[iconHint];
  return Object.hasOwn(ENTITY_TYPE_ICONS, entityType)
    ? ENTITY_TYPE_ICONS[entityType]
    : FALLBACK_ENTITY_ICON;
}

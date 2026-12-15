// HW-30 — what a Hub tile is about, and what the Hub's read needs (light: the
// data context imports it at first load; the shaping lives in `hub.ts`).
//
// A Hub is about the tile's own pick (`config.pinned`, the old Pinned widget's
// shape, so a saved Pinned tile carries over unchanged), else the page's scope
// (HW-6) when that's a client, project or person, else nothing yet.

import type { ContactsModuleBundle } from "@/features/contacts/model";
import type { EntityLink, EntityRecord, EntityRef } from "@/lib/entity-links";

import { isKnownKind, isKnownScopeKind } from "./engine/grid-engine";
import type { KnownScope } from "./engine/page-scope";
import type { DashboardLayout, PageScope } from "./engine/types";

/** The tile's own pick, as the old Pinned widget stored it (`config.pinned`). */
export interface HubPick {
  type: string;
  id: string;
  label: string;
  icon: string | null;
}

export function readHubPick(config: Record<string, unknown>): HubPick | null {
  const p = config.pinned;
  if (!p || typeof p !== "object") return null;
  const rec = p as Record<string, unknown>;
  if (typeof rec.type !== "string" || typeof rec.id !== "string" || !rec.id) return null;
  return {
    type: rec.type,
    id: rec.id,
    label: typeof rec.label === "string" && rec.label ? rec.label : rec.type,
    icon: typeof rec.icon === "string" ? rec.icon : null,
  };
}

/** What a Hub tile is about. */
export type HubSubject =
  | { kind: "client"; id: string; entity?: "contact" | "company"; label: string }
  | { kind: "project"; id: string; label: string }
  | { kind: "person"; id: string; label: string }
  /** Any other single item (a task, a note, an event, a file): Pinned item. */
  | { kind: "item"; type: string; id: string; label: string; icon: string | null };

/** The tile's own pick, else the page's scope (a client, project or person), else null. */
export function hubSubject(pick: HubPick | null, scope: KnownScope | null): HubSubject | null {
  if (pick) {
    if (pick.type === "contact" || pick.type === "company") {
      return { kind: "client", id: pick.id, entity: pick.type, label: pick.label };
    }
    if (pick.type === "project") return { kind: "project", id: pick.id, label: pick.label };
    return { kind: "item", type: pick.type, id: pick.id, label: pick.label, icon: pick.icon };
  }
  if (!scope) return null;
  const label = scope.label ?? "";
  if (scope.kind === "client") return { kind: "client", id: scope.id, entity: scope.entity, label };
  if (scope.kind === "project") return { kind: "project", id: scope.id, label };
  if (scope.kind === "person") return { kind: "person", id: scope.id, label };
  return null;
}

/** The registry refs a subject reads (a client with no entity: both; one matches). */
export function subjectRefs(subject: HubSubject): EntityRef[] {
  switch (subject.kind) {
    case "client":
      return subject.entity
        ? [{ type: subject.entity, id: subject.id }]
        : [
            { type: "company", id: subject.id },
            { type: "contact", id: subject.id },
          ];
    case "project":
      return [{ type: "project", id: subject.id }];
    case "person":
      return [];
    case "item":
      return [{ type: subject.type, id: subject.id }];
  }
}

function knownScope(scope: PageScope | undefined): KnownScope | null {
  return scope && isKnownScopeKind(scope.kind) ? (scope as KnownScope) : null;
}

/** What the placed Hub tiles read: the refs to read links for, and whether contacts are needed. */
export interface HubNeeds {
  any: boolean;
  /** Refs whose links and registry rows to read (clients and projects; items for their row). */
  refs: EntityRef[];
  /** A client or a project is shown: read contacts (names, people, a project's client). */
  contacts: boolean;
  /** A stable stamp of the above, to read again when it changes. */
  key: string;
}

export function hubNeeds(layout: DashboardLayout): HubNeeds {
  const subjects = layout.pages.flatMap((page) =>
    page.widgets
      .filter((w) => isKnownKind(w.type) && w.type === "hub")
      .map((w) => hubSubject(readHubPick(w.config), knownScope(page.scope))),
  );
  const refs = new Map<string, EntityRef>();
  let contacts = false;
  for (const subject of subjects) {
    if (!subject) continue;
    contacts ||= subject.kind === "client" || subject.kind === "project";
    for (const ref of subjectRefs(subject)) refs.set(`${ref.type}:${ref.id}`, ref);
  }
  const list = [...refs.entries()].sort(([a], [b]) => a.localeCompare(b));
  return {
    any: subjects.length > 0,
    refs: list.map(([, r]) => r),
    contacts,
    key: `${contacts ? 1 : 0}|${list.map(([k]) => k).join(",")}`,
  };
}

/** The Hub's own read (`context/hub-data.ts`): contacts, links and registry rows. */
export interface HubReads {
  /** The workspace's contacts and companies; null when not read (no client, no access). */
  contacts: ContactsModuleBundle | null;
  /** Each subject's links (and a company's people's), by `type:id`. */
  links: Readonly<Record<string, EntityLink[]>>;
  /** Registry rows for the subjects and their links' other ends, by `type:id`. */
  records: Readonly<Record<string, EntityRecord>>;
  /** The subjects (`type:id`) this read was for: a newer pick waits for its own read. */
  covered: readonly string[];
}

export const NO_HUB_READS: HubReads = { contacts: null, links: {}, records: {}, covered: [] };

/** Whether this read was for this subject (a person needs none). */
export function hubCovers(reads: HubReads, subject: HubSubject): boolean {
  return subjectRefs(subject).every((r) => reads.covered.includes(`${r.type}:${r.id}`));
}

/** Ref types whose links feed the Hub (a client, its people, a project). */
export const LINKED_TYPES: ReadonlySet<string> = new Set(["contact", "company", "project"]);

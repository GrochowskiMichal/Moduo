// HW-30 — the Hub's own read, kept out of dashboard-data-context.tsx (its size
// limit). Read only while a Hub is placed, again when what the Hubs are about
// changes: the workspace's contacts (a client's name and people, a project's
// client), each subject's links and a company's people's (the Contacts rollup's
// inputs, as the company page reads them), then the registry rows for the
// subjects and their links' other ends (names, icons, deleted), in batches.
// Without Contacts access, nothing about a contact or company is read.

import type { EntityLink, EntityRecord, EntityRef } from "@/lib/entity-links";
import type { ModuoRuntime } from "@/lib/runtime.types";

import { type HubNeeds, type HubReads, LINKED_TYPES, NO_HUB_READS } from "../hub-subject";
import { useSource, type WidgetSource } from "./use-source";

/** Company people whose links are read with their company, at most, across all Hubs. */
export const HUB_MEMBER_LINK_CAP = 20;
/** Registry refs per read (as Mail batches them). */
export const HUB_ENTITY_BATCH = 200;

const CLIENT_TYPES = new Set(["contact", "company"]);
const keyOf = (r: EntityRef) => `${r.type}:${r.id}`;

/** The refs whose links are read: the subjects that have links, and a company's people. */
function linkedRefs(refs: readonly EntityRef[], contacts: HubReads["contacts"]): EntityRef[] {
  const linked = new Map<string, EntityRef>();
  for (const r of refs) if (LINKED_TYPES.has(r.type)) linked.set(keyOf(r), r);
  const companies = new Set(refs.filter((r) => r.type === "company").map((r) => r.id));
  const members = (contacts?.contacts ?? [])
    .filter((m) => m.companyId && companies.has(m.companyId) && !m.deletedAt)
    .filter((m) => !linked.has(`contact:${m.id}`))
    .slice(0, HUB_MEMBER_LINK_CAP);
  for (const m of members) linked.set(`contact:${m.id}`, { type: "contact", id: m.id });
  return [...linked.values()];
}

/** Each ref's links; one that fails reads as none, unless they all fail. */
async function readLinks(
  rt: ModuoRuntime,
  workspaceId: string,
  refs: readonly EntityRef[],
): Promise<EntityLink[][]> {
  const settled = await Promise.allSettled(
    refs.map((r) => rt.spine.listLinks({ workspaceId, entityType: r.type, entityId: r.id })),
  );
  const failed = settled.find((s) => s.status === "rejected");
  if (failed && settled.every((s) => s.status === "rejected")) throw failed.reason;
  return settled.map((s) => (s.status === "fulfilled" ? s.value : []));
}

async function readRecords(
  rt: ModuoRuntime,
  workspaceId: string,
  refs: readonly EntityRef[],
): Promise<EntityRecord[]> {
  const out: EntityRecord[] = [];
  for (let i = 0; i < refs.length; i += HUB_ENTITY_BATCH) {
    out.push(
      ...(await rt.spine.getEntities({ workspaceId, refs: refs.slice(i, i + HUB_ENTITY_BATCH) })),
    );
  }
  return out;
}

export async function readHub(
  rt: ModuoRuntime,
  workspaceId: string,
  needs: HubNeeds,
  contactsVisible: boolean,
): Promise<HubReads> {
  const contacts = needs.contacts && contactsVisible ? await rt.contacts.list(workspaceId) : null;
  const refs = needs.refs.filter((r) => contactsVisible || !CLIENT_TYPES.has(r.type));
  const linked = linkedRefs(refs, contacts);
  const lists = await readLinks(rt, workspaceId, linked);
  const links: HubReads["links"] = Object.fromEntries(
    linked.map((r, i) => [keyOf(r), lists[i] ?? []]),
  );

  const want = new Map<string, EntityRef>();
  for (const r of refs) want.set(keyOf(r), r);
  linked.forEach((focus, i) => {
    for (const l of lists[i] ?? []) {
      const source = { type: l.sourceType, id: l.sourceId };
      const target = { type: l.targetType, id: l.targetId };
      const other = keyOf(source) === keyOf(focus) ? target : source;
      if (contactsVisible || !CLIENT_TYPES.has(other.type)) want.set(keyOf(other), other);
    }
  });
  const rows = await readRecords(rt, workspaceId, [...want.values()]);
  return {
    contacts,
    links,
    records: Object.fromEntries(rows.map((r) => [keyOf(r), r])),
    covered: needs.refs.map(keyOf),
  };
}

/** The Hub source: idle with no Hub placed. */
export function useHubSource(
  needs: HubNeeds,
  userId: string | null,
  workspaceId: string | null,
  contactsVisible: boolean,
): WidgetSource<HubReads> {
  return useSource<HubReads>(
    "hub",
    needs.any,
    userId,
    workspaceId,
    NO_HUB_READS,
    (rt, ws) => readHub(rt, ws, needs, contactsVisible),
    `${needs.key}|${contactsVisible ? 1 : 0}`,
  );
}

// HW-30 — the Hub's own read: what it asks for, and that every subject counts
// as read even when Contacts access keeps a client's rows from being read.
import { describe, expect, it } from "@rstest/core";

import type { ContactsModuleBundle } from "@/features/contacts/model";
import type { EntityLink, EntityRef } from "@/lib/entity-links";
import type { ModuoRuntime } from "@/lib/runtime.types";

import type { HubNeeds } from "../hub-subject";
import { readHub } from "./hub-data";

const BOOK = {
  contacts: [
    { id: "c1", companyId: "co1", deletedAt: null },
    { id: "c2", companyId: "co1", deletedAt: "2026-01-01T00:00:00Z" },
  ],
  companies: [{ id: "co1", name: "Northwind", deletedAt: null }],
  fieldDefs: [],
  truncated: [],
} as unknown as ContactsModuleBundle;

const link = (from: EntityRef, to: EntityRef): EntityLink =>
  ({
    sourceType: from.type,
    sourceId: from.id,
    targetType: to.type,
    targetId: to.id,
  }) as EntityLink;

function fakeRuntime(failFor: string[] = []) {
  const calls = { contacts: 0, links: [] as string[], entities: [] as string[] };
  const rt = {
    contacts: {
      list: async () => {
        calls.contacts += 1;
        return BOOK;
      },
    },
    spine: {
      listLinks: async ({ entityType, entityId }: { entityType: string; entityId: string }) => {
        const key = `${entityType}:${entityId}`;
        calls.links.push(key);
        if (failFor.includes(key)) throw new Error("nope");
        if (key === "company:co1")
          return [link({ type: "company", id: "co1" }, { type: "note", id: "n1" })];
        return [];
      },
      getEntities: async ({ refs }: { refs: EntityRef[] }) => {
        calls.entities.push(...refs.map((r) => `${r.type}:${r.id}`));
        return [];
      },
    },
  } as unknown as ModuoRuntime;
  return { rt, calls };
}

const needs = (refs: EntityRef[], contacts = true): HubNeeds => ({
  any: true,
  refs,
  contacts,
  key: "k",
});

describe("the Hub's read", () => {
  it("reads a company, its live people's links and the rows they point at", async () => {
    const { rt, calls } = fakeRuntime();
    const out = await readHub(rt, "w", needs([{ type: "company", id: "co1" }]), true);
    expect(calls.contacts).toBe(1);
    expect(calls.links.sort()).toEqual(["company:co1", "contact:c1"]);
    expect(calls.entities.sort()).toEqual(["company:co1", "note:n1"]);
    expect(out.covered).toEqual(["company:co1"]);
  });

  it("without Contacts access reads nothing about the client, yet counts it as read", async () => {
    const { rt, calls } = fakeRuntime();
    const out = await readHub(rt, "w", needs([{ type: "company", id: "co1" }]), false);
    expect(calls.contacts).toBe(0);
    expect(calls.links).toEqual([]);
    expect(calls.entities).toEqual([]);
    expect(out.contacts).toBeNull();
    expect(out.covered).toEqual(["company:co1"]);
  });

  it("one failed link read leaves the others; all failing is an error", async () => {
    const refs: EntityRef[] = [
      { type: "company", id: "co1" },
      { type: "project", id: "b1" },
    ];
    const one = fakeRuntime(["project:b1"]);
    const out = await readHub(one.rt, "w", needs(refs), true);
    expect(out.links["project:b1"]).toEqual([]);
    expect(out.links["company:co1"]).toHaveLength(1);

    const all = fakeRuntime(["company:co1", "contact:c1", "project:b1"]);
    await expect(readHub(all.rt, "w", needs(refs), true)).rejects.toThrow("nope");
  });
});

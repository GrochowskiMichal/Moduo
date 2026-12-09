// What each linked email on the web is linked to (specs/mail-v3.md §13): the
// tasks, notes and events at the other end of its `email_thread` links, named
// from the registry in batched reads. Every ref is read, a batch at a time. A ref
// whose links couldn't be read is left out (unknown, never "unlinked"), and the hook
// says the read failed, so the page shows those refs under a couldn't-load line.

import { useEffect, useState } from "react";

import type { EntityRef } from "@/lib/entity-links";
import type { EmailThreadRef, ModuoRuntime } from "@/lib/runtime.types";

export type WebLinkedEntity = {
  /** Contacts only on Mail v4's web page (MV4-13: tasks, notes and contacts). */
  kind: "task" | "note" | "calendar_event" | "contact";
  id: string;
  title: string;
};

const KINDS: ReadonlySet<string> = new Set(["task", "note", "calendar_event"]);
/** Refs whose links are read at once; every ref is read, newest first, in batches. */
const BATCH = 20;
/** Entities named per registry read. */
const NAME_BATCH = 200;

type Spine = Pick<ModuoRuntime["spine"], "listLinks" | "getEntities">;

/** Each ref's linked tasks, notes and events, named. */
export async function readThreadLinks(
  spine: Spine,
  workspaceId: string,
  refs: readonly EmailThreadRef[],
  kinds: ReadonlySet<string> = KINDS,
): Promise<Record<string, WebLinkedEntity[]>> {
  const newest = [...refs].sort(
    (a, b) => Date.parse(b.updatedAt || "") - Date.parse(a.updatedAt || ""),
  );
  const readOne = async (ref: EmailThreadRef) => {
    const links = await spine.listLinks({
      workspaceId,
      entityType: "email_thread",
      entityId: ref.id,
    });
    const others = links
      .filter((l) => !l.deletedAt)
      .map((l) =>
        l.sourceType === "email_thread" && l.sourceId === ref.id
          ? { type: l.targetType, id: l.targetId }
          : { type: l.sourceType, id: l.sourceId },
      )
      .filter((e) => kinds.has(e.type));
    return [ref.id, others] as const;
  };
  const ends: (readonly [string, { type: string; id: string }[]])[] = [];
  for (let i = 0; i < newest.length; i += BATCH) {
    const batch = await Promise.allSettled(newest.slice(i, i + BATCH).map(readOne));
    for (const r of batch) if (r.status === "fulfilled") ends.push(r.value);
  }
  const wanted = new Map<string, EntityRef>();
  for (const [, others] of ends)
    for (const e of others) wanted.set(`${e.type}:${e.id}`, e as EntityRef);
  const all = [...wanted.values()];
  const records = [];
  for (let i = 0; i < all.length; i += NAME_BATCH)
    records.push(...(await spine.getEntities({ workspaceId, refs: all.slice(i, i + NAME_BATCH) })));
  const label = new Map(
    records.filter((r) => !r.deletedAt).map((r) => [`${r.type}:${r.id}`, r.label] as const),
  );
  const out: Record<string, WebLinkedEntity[]> = {};
  for (const [refId, others] of ends) {
    out[refId] = others
      .filter((e) => label.has(`${e.type}:${e.id}`))
      .map((e) => ({
        kind: e.type as WebLinkedEntity["kind"],
        id: e.id,
        title: label.get(`${e.type}:${e.id}`) || "Untitled",
      }));
  }
  return out;
}

export function useWebThreadLinks(
  runtime: ModuoRuntime | null,
  workspaceId: string | null,
  refs: readonly EmailThreadRef[],
  kinds?: ReadonlySet<string>,
): {
  links: Record<string, WebLinkedEntity[]> | undefined;
  loading: boolean;
  /** Some (or all) links couldn't be read: those refs are unknown, not unlinked. */
  failed: boolean;
} {
  const [state, setState] = useState<{
    key: string;
    links: Record<string, WebLinkedEntity[]> | undefined;
    failed: boolean;
  } | null>(null);
  const key = `${workspaceId}:${refs.map((r) => `${r.id}@${r.updatedAt}`).join(",")}`;
  useEffect(() => {
    if (!runtime || !workspaceId || refs.length === 0) return;
    let gone = false;
    void readThreadLinks(runtime.spine, workspaceId, refs, kinds).then(
      (links) => !gone && setState({ key, links, failed: refs.some((r) => !(r.id in links)) }),
      () => !gone && setState({ key, links: undefined, failed: true }),
    );
    return () => {
      gone = true;
    };
    // `key` covers the refs that matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runtime, key]);
  if (!runtime || !workspaceId || refs.length === 0)
    return { links: undefined, loading: false, failed: false };
  return state?.key === key
    ? { links: state.links, loading: false, failed: state.failed }
    : { links: undefined, loading: true, failed: false };
}

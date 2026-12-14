// S7, S18: the web page reads every ref's links (in batches, never only the newest 50),
// and a read that fails says so instead of passing for "no links".

import { describe, expect, it } from "@rstest/core";
import { renderHook, waitFor } from "@testing-library/react";

import type { EmailThreadRef } from "../../../lib/runtime.types";
import { readThreadLinks, useWebThreadLinks } from "./use-web-thread-links";

const ref = (id: string, minute: number): EmailThreadRef => ({
  id,
  workspaceId: "w1",
  ownerId: "me",
  accountId: null,
  threadKey: `thread-${id}`,
  messageKey: null,
  fromAddr: "ana@acme.test",
  fromName: "Ana Lima",
  subject: id,
  snippet: "",
  sentAt: "2026-11-05T10:00:00.000Z",
  isSnoozed: false,
  snoozeUntil: null,
  followUpAt: null,
  followUpClearedAt: null,
  createdAt: "2026-11-05T10:00:00.000Z",
  updatedAt: new Date(Date.UTC(2026, 10, 5, 10, minute)).toISOString(),
});

/** A spine where each ref links one task; `failFor` refs' reads fail. */
function spine(opts: { failFor?: string[]; entitiesFail?: boolean } = {}) {
  let inFlight = 0;
  let most = 0;
  const calls: string[] = [];
  return {
    calls,
    most: () => most,
    listLinks: async ({ entityId }: { entityId: string }) => {
      calls.push(entityId);
      inFlight++;
      most = Math.max(most, inFlight);
      await new Promise((r) => setTimeout(r, 0));
      inFlight--;
      if (opts.failFor?.includes(entityId)) throw new Error("offline");
      return [
        {
          sourceType: "task",
          sourceId: `t-${entityId}`,
          targetType: "email_thread",
          targetId: entityId,
          deletedAt: null,
        },
      ];
    },
    getEntities: async ({ refs }: { refs: { type: string; id: string }[] }) => {
      if (opts.entitiesFail) throw new Error("offline");
      return refs.map((r) => ({
        workspaceId: "w1",
        type: r.type,
        id: r.id,
        label: `Task ${r.id}`,
        icon: null,
        deletedAt: null,
      }));
    },
  };
}

describe("readThreadLinks (S7)", () => {
  it("reads the links of every ref, past the newest 50, a batch at a time", async () => {
    const refs = Array.from({ length: 120 }, (_, i) => ref(`r${i}`, i));
    const s = spine();
    const out = await readThreadLinks(s as never, "w1", refs);
    expect(Object.keys(out)).toHaveLength(120);
    expect(out.r0).toEqual([{ kind: "task", id: "t-r0", title: "Task t-r0" }]);
    expect(s.calls).toHaveLength(120);
    expect(s.most()).toBeLessThanOrEqual(20);
  });

  it("a ref whose links couldn't be read is left out (unknown), not read as unlinked", async () => {
    const out = await readThreadLinks(spine({ failFor: ["r1"] }) as never, "w1", [
      ref("r0", 0),
      ref("r1", 1),
    ]);
    expect(out.r0).toHaveLength(1);
    expect("r1" in out).toBe(false);
  });
});

describe("useWebThreadLinks (S18)", () => {
  const runtime = (s: ReturnType<typeof spine>) => ({ spine: s }) as never;

  it("says the read failed when naming the links fails", async () => {
    const refs = [ref("r0", 0)];
    const { result } = renderHook(() =>
      useWebThreadLinks(runtime(spine({ entitiesFail: true })), "w1", refs),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.failed).toBe(true);
    expect(result.current.links).toBeUndefined();
  });

  it("says the read failed when some ref's links couldn't be read", async () => {
    const refs = [ref("r0", 0), ref("r1", 1)];
    const { result } = renderHook(() =>
      useWebThreadLinks(runtime(spine({ failFor: ["r1"] })), "w1", refs),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.failed).toBe(true);
    expect(result.current.links?.r0).toHaveLength(1);
  });

  it("a full read isn't a failure", async () => {
    const refs = [ref("r0", 0)];
    const { result } = renderHook(() => useWebThreadLinks(runtime(spine()), "w1", refs));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.failed).toBe(false);
  });
});

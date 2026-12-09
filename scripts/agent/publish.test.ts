import type { Rpc } from "./moduo-sync";
import { assertPublishable, type ParentNote, weekWindow, writeNote } from "./publish";

// What the routines share (routines.ts): the week window, the leak check, and the note writer.

const W = weekWindow(new Date("2026-10-26T09:00:00Z"));
const PARENT: ParentNote = {
  title: "Harness weekly retro",
  intro: "One note per week.",
};

describe("weekWindow", () => {
  it("is the last full Monday–Sunday UTC week, also when run on a Monday", () => {
    expect(W.start.toISOString()).toBe("2026-10-19T00:00:00.000Z");
    expect(W.end.toISOString()).toBe("2026-10-26T00:00:00.000Z");
    const sunday = weekWindow(new Date("2026-10-25T23:59:00Z"));
    expect(sunday.start.toISOString()).toBe("2026-10-12T00:00:00.000Z");
  });

  it("takes a Monday by name and refuses any other day", () => {
    expect(weekWindow(new Date(), "2026-10-12").end.toISOString()).toBe("2026-10-19T00:00:00.000Z");
    expect(() => weekWindow(new Date(), "2026-10-13")).toThrow(/Monday/);
    expect(() => weekWindow(new Date(), "last week")).toThrow(/YYYY-MM-DD/);
  });
});

describe("assertPublishable", () => {
  it("refuses a body that looks like it carries a secret", () => {
    expect(() => assertPublishable("all clear, #123")).not.toThrow();
    expect(() => assertPublishable(`token ghp_${"a".repeat(36)}`)).toThrow(/secret/);
    expect(() => assertPublishable("-----BEGIN RSA PRIVATE KEY-----")).toThrow(/secret/);
  });
});

describe("writeNote", () => {
  function fakeRpc(notes: { id: string; title: string }[]) {
    const calls: [string, Record<string, unknown>][] = [];
    const rpc: Rpc = async (tool, args) => {
      calls.push([tool, args]);
      if (tool === "notes_search") return notes.filter((x) => String(args.query).includes(x.title));
      if (tool === "notes_create") return { id: `new-${calls.length}` };
      return { ok: true };
    };
    return { rpc, calls };
  }

  it("creates the parent and the week's note on the first run", async () => {
    const { rpc, calls } = fakeRpc([]);
    const out = await writeNote(rpc, "Weekly retro · w", "body", PARENT);
    expect(out.action).toBe("created");
    const creates = calls.filter(([t]) => t === "notes_create").map(([, a]) => a);
    expect(creates[0]).toMatchObject({ title: PARENT.title });
    expect(creates[1]).toEqual({
      title: "Weekly retro · w",
      markdown: "body",
      parent_id: "new-2",
    });
  });

  it("replaces the week's note on a re-run", async () => {
    const { rpc, calls } = fakeRpc([
      { id: "p", title: PARENT.title },
      { id: "w", title: "Weekly retro · w" },
    ]);
    expect(await writeNote(rpc, "Weekly retro · w", "body 2", PARENT)).toEqual({
      id: "w",
      action: "updated",
    });
    expect(calls.filter(([t]) => t === "notes_create")).toEqual([]);
    expect(calls.find(([t]) => t === "notes_update")?.[1]).toEqual({
      note_id: "w",
      title: "Weekly retro · w",
      markdown: "body 2",
    });
  });

  it("writes nothing when the body looks like a secret", async () => {
    const { rpc, calls } = fakeRpc([]);
    await expect(writeNote(rpc, "t", `sk-${"x".repeat(30)}`, PARENT)).rejects.toThrow(/secret/);
    expect(calls).toEqual([]);
  });
});

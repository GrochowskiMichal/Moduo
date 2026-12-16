// HW-53 — Pinned note's read and tick against a fake Notes server: each note
// read on its own (one that can't be read never errors the others), a
// body-only note seeded once before a tick, ticks on one note in order, a
// changed item refused, an unsaved push failing, and the bodies saved again
// when someone else wrote in between.

import { describe, expect, it } from "@rstest/core";

import type { ModuoRuntime } from "@/lib/runtime.types";

import { buildDocStateFromMarkdown } from "./editor/materialize";
import { ensurePinnedDoc, readPinnedNotes, tickPinnedCheck } from "./pinned-io";

type Row = { id: number; clientId: string; clientSeq: number; updateB64: string };
type Note = {
  title: string;
  parentId: string | null;
  isArchived: boolean;
  deletedAt: string | null;
  snapshot: string | null;
  updates: Row[];
  bodyMd: string;
};

const LIST = "Launch\n\n- [ ] Redirects\n- [x] Photos\n- [ ] Analytics";

function fakeServer(
  notes: Record<string, Note>,
  opts: { failPull?: string; saveNothing?: boolean } = {},
) {
  let nextId = 1;
  const pushes: { noteId: string; clientId: string; updates: number; bodyMd: string | null }[] = [];
  let seeds = 0;
  /** Runs right after each update push lands: another writer's chance to write. */
  let afterPush: ((noteId: string) => void) | null = null;
  const rt = {
    notesV2: {
      async byIds({ ids }: { ids: string[] }) {
        return ids.flatMap((id) => {
          const n = notes[id];
          return n
            ? [
                {
                  id,
                  title: n.title,
                  parentId: n.parentId,
                  isArchived: n.isArchived,
                  deletedAt: n.deletedAt,
                },
              ]
            : [];
        });
      },
      async pullDoc({ noteId, sinceUpdateId }: { noteId: string; sinceUpdateId?: number | null }) {
        if (noteId === opts.failPull) throw new Error("pull failed");
        const n = notes[noteId] as Note;
        const updates = n.updates.filter((u) => u.id > (sinceUpdateId ?? 0));
        return {
          snapshotB64: sinceUpdateId ? null : n.snapshot,
          docVersion: 1,
          updates: updates.map((u) => ({ ...u, origin: "user" })),
        };
      },
      async fetchExportDocs({ ids }: { ids: string[] }) {
        return ids.map((id) => ({
          id,
          title: notes[id]?.title ?? "",
          bodyMd: notes[id]?.bodyMd ?? "",
        }));
      },
      async seedDoc({ noteId, docStateB64 }: { noteId: string; docStateB64: string }) {
        const n = notes[noteId] as Note;
        if (n.updates.length > 0) return { seeded: false, reason: "has_updates", docVersion: null };
        if (n.snapshot) return { seeded: false, reason: "already", docVersion: 1 };
        seeds++;
        n.snapshot = docStateB64;
        return { seeded: true, reason: null, docVersion: 1 };
      },
      async pushUpdates(input: {
        noteId: string;
        clientId: string;
        updates: { clientSeq: number; updateB64: string }[];
        bodyMd?: string | null;
      }) {
        const n = notes[input.noteId] as Note;
        pushes.push({
          noteId: input.noteId,
          clientId: input.clientId,
          updates: input.updates.length,
          bodyMd: input.bodyMd ?? null,
        });
        if (opts.saveNothing) return { inserted: 0, duplicates: 0, maxUpdateId: null };
        for (const u of input.updates)
          n.updates.push({ id: nextId++, clientId: input.clientId, ...u });
        if (input.bodyMd != null) n.bodyMd = input.bodyMd;
        if (input.updates.length > 0) afterPush?.(input.noteId);
        return { inserted: input.updates.length, duplicates: 0, maxUpdateId: nextId - 1 };
      },
    },
  } as unknown as ModuoRuntime;
  return {
    rt,
    pushes,
    seeds: () => seeds,
    onAfterPush: (fn: (noteId: string) => void) => {
      afterPush = fn;
    },
    write: (noteId: string, clientId: string, updateB64: string) => {
      (notes[noteId] as Note).updates.push({ id: nextId++, clientId, clientSeq: 1, updateB64 });
    },
  };
}

function seededNote(markdown: string, over: Partial<Note> = {}): Note {
  return {
    title: "Launch",
    parentId: null,
    isArchived: false,
    deletedAt: null,
    snapshot: buildDocStateFromMarkdown("n", markdown)?.docStateB64 ?? null,
    updates: [],
    bodyMd: markdown,
    ...over,
  };
}

const bodyOnly = (markdown: string): Note => ({ ...seededNote(markdown), snapshot: null });

describe("reading pinned notes", () => {
  it("reads each note, its page's title, a body-only note from its markdown, and the gone ones", async () => {
    const notes = {
      page: seededNote("Northwind", { title: "Northwind" }),
      a: seededNote(LIST, { parentId: "page" }),
      b: bodyOnly(LIST),
      trashed: seededNote(LIST, { deletedAt: "2026-12-01" }),
    };
    const { rt } = fakeServer(notes);
    const read = await readPinnedNotes(rt, "w", ["a", "b", "trashed", "missing"]);
    expect(read.covered).toEqual(["a", "b", "trashed", "missing"]);
    const a = read.notes.a;
    expect(a?.state === "ok" && a.note.folder).toBe("Northwind");
    expect(a?.state === "ok" && a.note.blocks.filter((x) => x.kind === "check").length).toBe(3);
    const b = read.notes.b;
    expect(b?.state === "ok" && b.note.blocks.length).toBe(3);
    expect(read.notes.trashed).toEqual({ state: "gone" });
    expect(read.notes.missing).toEqual({ state: "gone" });
  });

  it("one note that can't be read is an error of its own", async () => {
    const { rt } = fakeServer({ a: seededNote(LIST), bad: seededNote(LIST) }, { failPull: "bad" });
    const read = await readPinnedNotes(rt, "w", ["a", "bad"]);
    expect(read.notes.a?.state).toBe("ok");
    expect(read.notes.bad).toEqual({ state: "error" });
  });
});

describe("ticking a pinned note", () => {
  it("ticks with the edit's own update and fresh bodies, under a client id of its own", async () => {
    const server = fakeServer({ a: seededNote(LIST) });
    const out = await tickPinnedCheck(server.rt, "w", "a", {
      index: 0,
      text: "Redirects",
      checked: true,
    });
    expect(out).toBe("done");
    expect(server.pushes).toHaveLength(1);
    expect(server.pushes[0]?.clientId).toMatch(/^home:/);
    expect(server.pushes[0]?.updates).toBe(1);
    expect(server.pushes[0]?.bodyMd).toContain("- [x] Redirects");
  });

  it("seeds a body-only note once, then ticks on top", async () => {
    const server = fakeServer({ b: bodyOnly(LIST) });
    expect(
      await tickPinnedCheck(server.rt, "w", "b", { index: 2, text: "Analytics", checked: true }),
    ).toBe("done");
    expect(server.seeds()).toBe(1);
    const read = await readPinnedNotes(server.rt, "w", ["b"]);
    const b = read.notes.b;
    expect(
      b?.state === "ok" && b.note.blocks.map((x) => (x.kind === "check" ? x.checked : null)),
    ).toEqual([false, true, true]);
  });

  it("runs ticks on one note one after another, each on the last one's result", async () => {
    const server = fakeServer({ a: seededNote(LIST) });
    const [one, two] = await Promise.all([
      tickPinnedCheck(server.rt, "w", "a", { index: 0, text: "Redirects", checked: true }),
      tickPinnedCheck(server.rt, "w", "a", { index: 2, text: "Analytics", checked: true }),
    ]);
    expect([one, two]).toEqual(["done", "done"]);
    expect(server.pushes.at(-1)?.bodyMd).toContain("- [x] Redirects");
    expect(server.pushes.at(-1)?.bodyMd).toContain("- [x] Analytics");
  });

  it("refuses an item that changed", async () => {
    const server = fakeServer({ a: seededNote(LIST) });
    expect(
      await tickPinnedCheck(server.rt, "w", "a", {
        index: 0,
        text: "Something else",
        checked: true,
      }),
    ).toBe("changed");
    expect(server.pushes).toHaveLength(0);
  });

  it("fails when the server saved nothing", async () => {
    const server = fakeServer({ a: seededNote(LIST) }, { saveNothing: true });
    await expect(
      tickPinnedCheck(server.rt, "w", "a", { index: 0, text: "Redirects", checked: true }),
    ).rejects.toThrow();
  });

  it("saves the bodies again when someone else wrote between the pull and the push", async () => {
    const server = fakeServer({ a: seededNote(LIST) });
    // Someone else's write lands right after ours: an untick of Photos, made on the same doc.
    const other = fakeServer({ copy: seededNote(LIST) });
    await tickPinnedCheck(other.rt, "w", "copy", { index: 1, text: "Photos", checked: false });
    const update = (await other.rt.notesV2.pullDoc({ workspaceId: "w", noteId: "copy" }))
      .updates[0];
    let once = true;
    server.onAfterPush((id) => {
      if (once && update) {
        once = false;
        server.write(id, "someone", update.updateB64);
      }
    });
    await tickPinnedCheck(server.rt, "w", "a", { index: 0, text: "Redirects", checked: true });
    const last = server.pushes.at(-1);
    expect(last?.updates).toBe(0);
    expect(last?.bodyMd).toContain("- [x] Redirects");
    expect(last?.bodyMd).toContain("- [ ] Photos");
  });
});

describe("before the editor opens", () => {
  it("seeds a body-only note, and leaves one with a document alone", async () => {
    const server = fakeServer({ a: seededNote(LIST), b: bodyOnly(LIST), empty: bodyOnly("") });
    expect(await ensurePinnedDoc(server.rt, "w", "a")).toBe("ready");
    expect(await ensurePinnedDoc(server.rt, "w", "b")).toBe("ready");
    expect(await ensurePinnedDoc(server.rt, "w", "empty")).toBe("ready");
    expect(server.seeds()).toBe(1);
  });
});

// HV-15 variant of benchmarks/escapes/822-2-late-write-to-disposed-store: Export with sub-pages copies the note before its unsent edits land. Fails until the fix lands.
// Duplicate waits on the device's queue for the source (`runAfterQueued`,
// 645-1 / 822-2); "Export with sub-pages" reads every note's stored body from
// the server at once, so the words typed into the open note that still wait to
// push (the flush debounce, or a queue from offline) are missing from the zip.
// Run: MODUO_HUNT=1 bun run --cwd apps/app test src/features/notes/shell/use-shell-actions.822.variant.test.ts

import { afterAll, afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { act, renderHook, waitFor } from "@testing-library/react";
import { strFromU8 } from "fflate";
import * as Y from "yjs";

import type { ModuoRuntime } from "../../../lib/runtime.types";
import { tryDeriveNoteBody } from "../editor/doc-markdown";
import { buildDocStateFromMarkdown } from "../editor/materialize";
import * as actualExport from "../export" with { rstest: "importActual" };
import { NotesSyncEngineV2 } from "../sync/engine-v2";
import { openNotesDb, setNotesSignedIn } from "../sync/idb";
import { attachNotesUser } from "../sync/people";
import { fakeIdb } from "../sync/testing-idb";
import { decodeBase64ToUint8 } from "../utils/base64";

rs.mock("sonner", () => ({ toast: Object.assign(rs.fn(), { error: rs.fn() }) }));
rs.mock("y-indexeddb", () => ({
  IndexeddbPersistence: class {
    whenSynced = Promise.resolve();
    destroy() {
      return Promise.resolve();
    }
    clearData() {
      return Promise.resolve();
    }
  },
}));
const downloads = rs.hoisted(() => ({ zips: [] as Record<string, Uint8Array>[] }));
rs.mock("../export", () => {
  return {
    ...actualExport,
    downloadZip: (_name: string, entries: Record<string, Uint8Array>) => {
      downloads.zips.push(entries);
    },
    downloadTextFile: () => {},
  };
});

import { useShellActions } from "./use-shell-actions";

const hunt = process.env.MODUO_HUNT ? describe : describe.skip;

const fake = fakeIdb();
const realIndexedDb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;

beforeAll(async () => {
  (globalThis as { indexedDB?: IDBFactory }).indexedDB = fake.factory;
  await openNotesDb();
});

afterAll(() => {
  (globalThis as { indexedDB?: IDBFactory }).indexedDB = realIndexedDb;
});

afterEach(() => {
  fake.reset();
  setNotesSignedIn(undefined);
  downloads.zips = [];
});

const WS = "ws-822";
const at = "2026-11-30T10:00:00.000Z";
const plan = {
  id: "n1",
  workspaceId: WS,
  createdBy: "user-822",
  parentId: null,
  title: "Plan",
  icon: null,
  position: "a0",
  isArchived: false,
  publishedAt: null,
  publishToken: null,
  docVersion: 0,
  createdAt: at,
  updatedAt: at,
  deletedAt: null,
};

hunt("HV-15 variant 822-2: Export with sub-pages reads the note before its edits are sent", () => {
  it("the zip of the open note has the words just typed into it", async () => {
    await attachNotesUser("user-822");
    // The server: the note as it stood before this visit.
    const stored = { bodyMd: "Old words" };
    const runtime = {
      notesV2: {
        pullDoc: async () => ({ snapshotB64: null, docVersion: 0, updates: [] }),
        pushUpdates: async (args: { bodyMd?: string | null }) => {
          if (args.bodyMd) stored.bodyMd = args.bodyMd;
          return { inserted: 1 };
        },
        fetchExportDocs: async ({ ids }: { ids: string[] }) =>
          ids.map((id) => ({ id, bodyMd: stored.bodyMd })),
      },
    } as unknown as ModuoRuntime;
    const engine = new NotesSyncEngineV2(runtime, WS, undefined, "user-822");
    const session = engine.getOrCreateSession("n1");
    await session.booted;

    // The person types into the open note (a local edit, still in the flush debounce).
    const typed = buildDocStateFromMarkdown("n1", "Old words\n\nNew words typed just now")!;
    // Local origin: the engine queues it as the person's edit.
    Y.applyUpdate(session.doc, decodeBase64ToUint8(typed.docStateB64));
    // What the person sees in the editor (the fix has it to hand: flush first, or read the live doc).
    expect(tryDeriveNoteBody(session.doc)?.md).toContain("New words typed just now");

    const shell = {
      module: { notes: [plan], favorites: [], engine },
      select: () => {},
      selectedId: "n1",
      runtime,
      workspaceId: WS,
      sections: {},
      openDraft: () => {},
    } as unknown as Parameters<typeof useShellActions>[0];
    const { result } = renderHook(() => useShellActions(shell, async () => {}));

    // …and at once picks Export with sub-pages from the note's menu.
    act(() => {
      result.current.onAction("export-tree", plan as never, "row-n1");
    });
    await waitFor(() => expect(downloads.zips).toHaveLength(1));
    const files = Object.values(downloads.zips[0]!).map((bytes) => strFromU8(bytes));
    expect(files.join("\n")).toContain("New words typed just now");
    await engine.destroy();
  });
});

// Messages with files keep their size while loading, and sent pictures don't
// flicker (chat fixes D, U3): each file's shape and size is known before the
// files load (from your send, or the files batch), the placeholder takes each
// file's own box, and the stream's estimate is that height.

import { afterEach, beforeAll, describe, expect, it } from "@rstest/core";
import { act, cleanup, render } from "@testing-library/react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { createIdentityGate, sessionResources } from "@/lib/resource-cache";

import type { ChatFile } from "../model";
import { message } from "../store/testing";
import { estimate } from "../stream/estimate";
import { ComposerFilesStore } from "./composer-files";
import { clearMessageFilesCache, MessageFiles } from "./message-files";
import {
  type FileHint,
  fileHintsGeneration,
  fileHintsOf,
  filesHeight,
  forgetFileHints,
  localPictureOf,
  releaseLocalPicture,
  rememberBatch,
  rememberFileHints,
} from "./shape-hints";

const revoked: string[] = [];
beforeAll(() => {
  URL.createObjectURL = ((f: File) => `blob:${f.name}`) as typeof URL.createObjectURL;
  URL.revokeObjectURL = (u: string) => {
    revoked.push(u);
  };
});
afterEach(() => {
  cleanup();
  forgetFileHints();
  revoked.length = 0;
});

const C = "00000000-0000-4000-8000-0000000000c1";
const at = "2026-12-01T10:00:00Z";
const hint = (over: Partial<FileHint>): FileHint => ({
  fileName: "a.png",
  mime: "image/png",
  sizeBytes: 10,
  width: null,
  height: null,
  local: null,
  ...over,
});

describe("a message's files keep their size before they load (U3)", () => {
  it("each shape takes its own height: a chip for a document, the fitted box for a picture", () => {
    // Unknown: one media box, as before.
    expect(filesHeight(undefined)).toBe(240 + 16);
    expect(filesHeight([hint({ fileName: "notes.zip", mime: "application/zip" })])).toBe(48 + 16);
    expect(filesHeight([hint({ width: 1000, height: 500 })])).toBe(180 + 16);
    expect(filesHeight([hint({ fileName: "a.pdf", mime: "application/pdf" })])).toBe(240 + 16);
    // Two pictures stacked, then two chips: 100 + 8 + 50 + 8 + (48 + 8 + 48).
    expect(
      filesHeight([
        hint({ width: 100, height: 100 }),
        hint({ width: 100, height: 50 }),
        hint({ fileName: "a.doc", mime: "application/msword" }),
        hint({ fileName: "b.doc", mime: "application/msword" }),
      ]),
    ).toBe(16 + 100 + 8 + 50 + 8 + 104);
  });

  it("the stream's estimate is that height", () => {
    const m = message("00000000-0000-4000-8000-000000000001", C, at, { body: "", fileCount: 1 });
    const row = { type: "message", key: m.id, message: m, first: false } as never;
    const unknown = estimate(row);
    rememberFileHints(m.id, [hint({ fileName: "notes.zip", mime: "application/zip" })]);
    expect(unknown - estimate(row)).toBe(240 - 48);
  });

  it("while a document's files load, the placeholder is a chip, not a media box", () => {
    const id = "00000000-0000-4000-8000-000000000002";
    rememberFileHints(id, [hint({ fileName: "plan.zip", mime: "application/zip" })]);
    const runtime = { chat: { messageFiles: () => new Promise(() => {}) } } as never;
    const { container } = render(
      <MessageFiles message={message(id, C, at, { fileCount: 1 })} runtime={runtime} />,
      { wrapper: TooltipProvider },
    );
    const placeholder = container.querySelector('[data-slot="files-placeholder"]') as HTMLElement;
    expect(placeholder.className).not.toContain("h-feed-media-h");
    expect(placeholder.textContent).toContain("plan.zip");
    expect(placeholder.querySelector(".h-12")).toBeTruthy();
  });

  it("your sent picture shows its local copy throughout: no grey box, no swap", async () => {
    const id = "00000000-0000-4000-8000-000000000003";
    rememberFileHints(id, [hint({ width: 720, height: 480, local: "blob:a.png" })]);
    const file: ChatFile = {
      id: "f1",
      messageId: id,
      authorId: "me",
      fileName: "a.png",
      mime: "image/png",
      sizeBytes: 10,
      width: 720,
      height: 480,
      objectPath: "obj/a.png",
      previewPath: null,
      previewMime: null,
      sentAt: at,
    };
    let answer!: (v: unknown) => void;
    const chat = { messageFiles: () => new Promise((r) => (answer = r)) };
    const runtime = {
      chat,
      attachments: {
        signedUrls: async (paths: string[]) => new Map(paths.map((p) => [p, `signed:${p}`])),
      },
    } as never;
    const { container } = render(
      <MessageFiles message={message(id, C, at, { fileCount: 1 })} runtime={runtime} />,
      { wrapper: TooltipProvider },
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    // Loading: the fitted box (360 × 240), with the local picture in it.
    const img = () => container.querySelector("img") as HTMLImageElement;
    expect(img().getAttribute("src")).toBe("blob:a.png");
    expect(img().getAttribute("height")).toBe("240");
    await act(async () => {
      answer({ data: [file], error: null });
      await new Promise((r) => setTimeout(r, 30));
    });
    // Loaded and signed: still the local copy, the same box.
    expect(img().getAttribute("src")).toBe("blob:a.png");
    expect(img().getAttribute("height")).toBe("240");
    clearMessageFilesCache(chat as never);
  });

  it("the send records each going file, its local picture kept; a stopped one is let go", async () => {
    const items: Array<{ id: string; state: string; width: number | null; height: number | null }> =
      [];
    const listeners = new Set<() => void>();
    const queue = {
      getSnapshot: () => ({
        items: items.map((i) => ({ ...i, loaded: 0, total: 1 })),
        almostFull: {},
      }),
      subscribe: (fn: () => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      add: async (files: File[]) =>
        files.map((f, i) => {
          const id = `q${i}`;
          items.push({
            id,
            state: f.name === "bad.png" ? "failed" : "uploading",
            width: 800,
            height: 400,
          });
          return id;
        }),
      dismiss: () => {},
    };
    const store = new ComposerFilesStore(
      () => queue as never,
      () => "msg-1",
    );
    const png = (name: string) => new File([new Uint8Array([1])], name, { type: "image/png" });
    await store.add({
      channelId: "c",
      workspaceId: "w",
      userId: "u",
      files: [png("good.png"), png("bad.png")],
    });
    expect(store.take("c")).toEqual({ id: "msg-1", files: 1 });
    expect(fileHintsOf("msg-1")).toEqual([
      {
        fileName: "good.png",
        mime: "image/png",
        sizeBytes: 1,
        width: 800,
        height: 400,
        local: "blob:good.png",
      },
    ]);
    expect(revoked).toEqual(["blob:bad.png"]);
  });

  it("two pictures of the same name keep their own local copies through the batch", () => {
    const id = "m-twins";
    rememberFileHints(id, [
      hint({ fileName: "image.png", local: "blob:one" }),
      hint({ fileName: "image.png", local: "blob:two" }),
    ]);
    // The batch lands (no local copies of its own): each keeps its own.
    rememberFileHints(id, [hint({ fileName: "image.png" }), hint({ fileName: "image.png" })]);
    expect(localPictureOf(id, { fileName: "image.png", mime: "image/png" }, 0)).toBe("blob:one");
    expect(localPictureOf(id, { fileName: "image.png", mime: "image/png" }, 1)).toBe("blob:two");
    expect(revoked).toEqual([]);
  });

  it("once the stored picture has loaded, its local copy is let go", () => {
    const id = "m-release";
    rememberFileHints(id, [hint({ local: "blob:mine" })]);
    releaseLocalPicture(id, "blob:mine");
    expect(revoked).toEqual(["blob:mine"]);
    expect(localPictureOf(id, { fileName: "a.png", mime: "image/png" })).toBeNull();
  });

  it("hints go when the person changes, and a batch read before then doesn't land", () => {
    const gate = createIdentityGate(sessionResources);
    gate("SIGNED_IN", "user-1");
    rememberFileHints("m-a", [hint({})]);
    const asked = fileHintsGeneration();
    gate("SIGNED_IN", "user-2");
    expect(fileHintsOf("m-a")).toBeUndefined();
    rememberBatch(new Map([["m-b", []]]), asked);
    expect(fileHintsOf("m-b")).toBeUndefined();
  });
});

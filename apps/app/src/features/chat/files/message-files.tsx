// A message's files in the stream (CV-9, spec §7; round 5, frame 5): pictures
// and PDFs preview inline inside the feed's media box (360 × 240, their
// stored size fit inside it, so the row's height is known before they load),
// with equal space above and below; everything else is a file chip. A click
// opens the app's file viewer. The files are read through the attachments
// policy (only readers of the conversation get them) and shown through
// short-lived signed links.

import { CHAT_FILE_LINK_TTL_SECONDS } from "@contracts/attachments";
import { FileText } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

import { Progress } from "@/components/ui/progress";
import { fileIconFor } from "@/features/attachments/files";
import { signPaths } from "@/features/attachments/signed-urls";
import { AttachmentViewer } from "@/features/attachments/ui/attachment-viewer";
import { getRuntime } from "@/lib/runtime";
import type { AttachmentRecord, ModuoRuntime } from "@/lib/runtime.types";
import { getUploadQueue } from "@/lib/uploads";
import { formatBytes } from "@/lib/uploads/errors";
import { cn } from "@/lib/utils";

import type { ChatFile, ChatMessage, ChatRuntime } from "../model";
import { fileShape, fitMedia } from "./model";
import {
  type FileHint,
  fileHintsGeneration,
  fileHintsOf,
  hintBox,
  localPictureOf,
  rememberBatch,
  subscribeFileHints,
} from "./shape-hints";

// ── Reading: one request per burst of rows, cached by message ───────────────

const RETRY_MS = 5_000;

type Cache = {
  files: Map<string, ChatFile[]>;
  wanted: Set<string>;
  timer: ReturnType<typeof setTimeout> | null;
  listeners: Set<() => void>;
  version: number;
  /** One per cache: a stable function keeps useSyncExternalStore from resubscribing each render. */
  subscribe: (fn: () => void) => () => void;
};

const noSubscribe = () => () => {};

const caches = new WeakMap<ChatRuntime, Cache>();

function cacheFor(chat: ChatRuntime): Cache {
  let c = caches.get(chat);
  if (!c) {
    const listeners = new Set<() => void>();
    c = {
      files: new Map(),
      wanted: new Set(),
      timer: null,
      listeners,
      version: 0,
      subscribe: (fn) => {
        listeners.add(fn);
        return () => {
          listeners.delete(fn);
        };
      },
    };
    caches.set(chat, c);
  }
  return c;
}

function request(chat: ChatRuntime, messageId: string) {
  const c = cacheFor(chat);
  if (c.files.has(messageId) || c.wanted.has(messageId)) return;
  c.wanted.add(messageId);
  c.timer ??= setTimeout(() => {
    c.timer = null;
    const ids = [...c.wanted];
    c.wanted.clear();
    const asked = fileHintsGeneration();
    void chat.messageFiles?.(ids).then((res) => {
      if (res.error) {
        // Ask again in a moment while a row still shows them.
        setTimeout(() => {
          if (c.listeners.size === 0) return;
          for (const id of ids) request(chat, id);
        }, RETRY_MS);
        return;
      }
      const byMessage = new Map<string, ChatFile[]>(ids.map((id) => [id, []]));
      for (const f of res.data) byMessage.get(f.messageId)?.push(f);
      for (const [id, files] of byMessage) c.files.set(id, files);
      // Their shapes and sizes, for the stream's estimate and a remount (U3).
      rememberBatch(byMessage, asked);
      c.version += 1;
      for (const fn of c.listeners) fn();
    });
  }, 16);
}

/**
 * Ask for these sent messages' files in one batch ahead of drawing them (the
 * stream's window, U3): a row scrolled into view later already has its files
 * and its shape, so it draws at its height.
 */
export function prefetchMessageFiles(chat: ChatRuntime, messageIds: readonly string[]): void {
  for (const id of messageIds) request(chat, id);
}

/** The stream's window: its sent messages with files, asked for in one batch (U3). */
export function usePrefetchFiles(rows: readonly ChatMessage[]): void {
  const ids = rows
    .filter((r) => (r.fileCount ?? 0) > 0 && !r.sendState && !r.deletedAt)
    .map((r) => r.id)
    .join(",");
  useEffect(() => {
    const chat = getRuntime()?.chat;
    if (chat && ids) prefetchMessageFiles(chat, ids.split(","));
  }, [ids]);
}

/** A sent message's files (null while they load). */
export function useMessageFiles(chat: ChatRuntime | null, messageId: string): ChatFile[] | null {
  const c = chat ? cacheFor(chat) : null;
  // The snapshot is the message's files themselves: with the React Compiler on,
  // a read beside `useSyncExternalStore` is memoised away (gotchas/ui.md, RF-1).
  const files = useSyncExternalStore(
    c?.subscribe ?? noSubscribe,
    () => c?.files.get(messageId) ?? null,
    () => c?.files.get(messageId) ?? null,
  );
  useEffect(() => {
    if (chat) request(chat, messageId);
  }, [chat, messageId]);
  return files;
}

/** Tests only. */
export function clearMessageFilesCache(chat: ChatRuntime): void {
  caches.delete(chat);
}

/** When a page of signed links is made again: two minutes before they die. */
export function resignDelayMs(ttlSeconds: number): number {
  return Math.max(30_000, ttlSeconds * 1000 - 120_000);
}

/** Signed links for these paths (null until they're made). */
export function useSignedLinks(
  runtime: Pick<ModuoRuntime, "attachments"> | null,
  paths: readonly string[],
  ttlSeconds: number,
): ReadonlyMap<string, string> | null {
  const key = paths.join("\n");
  const [links, setLinks] = useState<{
    key: string;
    map: ReadonlyMap<string, string>;
    round: number;
  } | null>(null);
  // Re-signed before the links expire, so a conversation left open keeps
  // loading its pictures. The first round takes a cached link only if it
  // outlives the cycle (a remount stays instant, with the browser's cached
  // picture); later rounds skip the cache, which would hand the same link back.
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!runtime || !key) return;
    let live = true;
    void signPaths(
      runtime,
      key.split("\n"),
      ttlSeconds,
      Date.now,
      round > 0 ? { fresh: true } : { minRemainingMs: resignDelayMs(ttlSeconds) + 60_000 },
    )
      .then((map) => {
        if (live) setLinks({ key, map, round });
      })
      .catch(() => {});
    const again = setTimeout(() => setRound((r) => r + 1), resignDelayMs(ttlSeconds));
    return () => {
      live = false;
      clearTimeout(again);
    };
  }, [runtime, key, ttlSeconds, round]);
  return links?.key === key ? links.map : null;
}

/** A chat file as the app's viewer reads a file. */
export function asAttachmentRecord(f: ChatFile): AttachmentRecord {
  return {
    id: f.id,
    entityType: "chat_message",
    entityId: f.messageId,
    uploaderId: f.authorId,
    fileName: f.fileName,
    mime: f.mime,
    sizeBytes: f.sizeBytes,
    width: f.width,
    height: f.height,
    status: "ready",
    deletedAt: null,
    createdAt: f.sentAt,
    objectPath: f.objectPath,
    // Only a picture the stream draws is drawn by the viewer; anything else is
    // a file card there too (downloaded, never shown from its bytes).
    // A picture without a stored preview is drawn from the picture itself.
    previewPath: inlinePath(f),
    previewMime:
      fileShape(f) === "image"
        ? ((f.previewMime as AttachmentRecord["previewMime"]) ?? null)
        : null,
  };
}

/**
 * The path a picture's inline <img> reads: its preview, else the picture
 * itself. Nothing else is ever drawn from its bytes (a PDF is a card).
 */
export function inlinePath(f: ChatFile): string | null {
  return fileShape(f) === "image" ? (f.previewPath ?? f.objectPath) : null;
}

// ── Drawing ─────────────────────────────────────────────────────────────────

export function MessageFiles({
  message,
  runtime,
}: {
  message: ChatMessage;
  runtime: ModuoRuntime | null;
}) {
  if (message.sendState) return <UnsentFiles messageId={message.id} />;
  return <SentFiles message={message} runtime={runtime} />;
}

function SentFiles({ message, runtime }: { message: ChatMessage; runtime: ModuoRuntime | null }) {
  const files = useMessageFiles(runtime?.chat ?? null, message.id);
  const [open, setOpen] = useState<number | null>(null);
  const paths = (files ?? []).flatMap((f) => {
    const p = inlinePath(f);
    return p ? [p] : [];
  });
  const links = useSignedLinks(runtime, paths, CHAT_FILE_LINK_TTL_SECONDS.preview);
  if (!files) {
    // The row keeps its place while the files load: each file's own box when
    // its shape is known (U3), else one media box.
    return <FilesPlaceholder messageId={message.id} />;
  }
  if (files.length === 0) return null;
  const media = files.filter((f) => fileShape(f) !== "chip");
  const chips = files.filter((f) => fileShape(f) === "chip");
  const records = files.map(asAttachmentRecord);
  const previews = new Map<string, string>();
  for (const f of files) {
    // The viewer looks its preview up by path (the record's previewPath).
    const path = inlinePath(f);
    const p = path ? links?.get(path) : null;
    if (path && p) previews.set(path, p);
  }
  const indexOf = (f: ChatFile) => files.indexOf(f);
  return (
    <div data-slot="message-files" className="my-2 flex flex-col items-start gap-2">
      {media.map((f) => {
        const path = inlinePath(f);
        const url = path ? (links?.get(path) ?? null) : null;
        return fileShape(f) === "pdf" ? (
          <PdfCard key={f.id} file={f} onOpen={() => setOpen(indexOf(f))} />
        ) : (
          <ImagePreview
            key={f.id}
            file={f}
            // Your own picture keeps showing from its local copy (no swap, no flicker).
            url={localPictureOf(message.id, f) ?? url}
            onOpen={() => setOpen(indexOf(f))}
          />
        );
      })}
      {chips.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {chips.map((f) => (
            <FileChip key={f.id} file={f} onOpen={() => setOpen(indexOf(f))} />
          ))}
        </div>
      ) : null}
      {open !== null ? (
        <AttachmentViewer
          runtime={runtime}
          records={records}
          previews={previews}
          index={open}
          onIndexChange={setOpen}
          canEdit={false}
          onDelete={() => {}}
          originalTtlSeconds={CHAT_FILE_LINK_TTL_SECONDS.original}
        />
      ) : null}
    </div>
  );
}

function ImagePreview({
  file,
  url,
  onOpen,
}: {
  file: ChatFile;
  url: string | null;
  onOpen: () => void;
}) {
  const box = fitMedia(file.width, file.height);
  return (
    <button
      type="button"
      data-slot="file-image"
      aria-label={`Open ${file.fileName}`}
      title={file.fileName}
      onClick={onOpen}
      className="block max-w-full overflow-hidden rounded-md bg-muted ring-1 ring-hairline outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {url ? (
        <img
          src={url}
          alt={file.fileName}
          width={box.width}
          height={box.height}
          draggable={false}
          className="block max-w-full object-cover"
        />
      ) : (
        <svg aria-hidden width={box.width} height={box.height} className="block max-w-full" />
      )}
    </button>
  );
}

/**
 * A PDF in the stream: a document card the size of the media box (its name,
 * type and size). Its pages are never drawn from its bytes inside the app; a
 * click opens the viewer, which downloads it.
 */
function PdfCard({ file, onOpen }: { file: ChatFile; onOpen: () => void }) {
  return (
    <button
      type="button"
      data-slot="file-pdf"
      aria-label={`Open ${file.fileName}`}
      title={file.fileName}
      onClick={onOpen}
      className="flex h-feed-media-h w-feed-media max-w-full flex-col overflow-hidden rounded-md bg-muted text-left ring-1 ring-hairline outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex min-h-0 flex-1 items-center justify-center text-muted-foreground">
        <FileText aria-hidden className="size-icon-lg" />
      </span>
      <span className="flex h-9 shrink-0 items-center gap-2 border-t border-hairline bg-card px-2.5">
        <FileTypeIcon mime={file.mime} />
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
          {file.fileName}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground">
          PDF, {formatBytes(file.sizeBytes)}
        </span>
      </span>
    </button>
  );
}

function FileTypeIcon({ mime }: { mime: string }) {
  const Icon = fileIconFor(mime);
  return <Icon className="size-icon-sm shrink-0 text-muted-foreground" aria-hidden />;
}

function FileChip({ file, onOpen }: { file: ChatFile; onOpen: () => void }) {
  const Icon = fileIconFor(file.mime);
  return (
    <button
      type="button"
      data-slot="file-chip"
      aria-label={`Open ${file.fileName}`}
      title={file.fileName}
      onClick={onOpen}
      className="flex h-12 w-feed-media max-w-full items-center gap-3 rounded-md px-3 text-left ring-1 ring-hairline ring-inset outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-sm bg-state-active text-muted-foreground">
        <Icon className="size-icon-sm" aria-hidden />
      </span>
      <span className="min-w-0 flex-1 truncate text-md font-medium text-foreground">
        {file.fileName}
      </span>
      <span className="shrink-0 text-xs text-muted-foreground">{formatBytes(file.sizeBytes)}</span>
    </button>
  );
}

/** A message's known files (`./shape-hints.ts`), read as a snapshot. */
function useFileHints(messageId: string): readonly FileHint[] | undefined {
  return useSyncExternalStore(
    subscribeFileHints,
    () => fileHintsOf(messageId),
    () => fileHintsOf(messageId),
  );
}

/** While a sent message's files load: each file's own box when known, else one media box. */
function FilesPlaceholder({ messageId }: { messageId: string }) {
  const hints = useFileHints(messageId);
  if (!hints || hints.length === 0) {
    return (
      <div
        aria-hidden
        data-slot="files-placeholder"
        className="my-2 h-feed-media-h w-feed-media max-w-full rounded-md bg-muted"
      />
    );
  }
  return <HintedFiles hints={hints} />;
}

/**
 * Files drawn from what's known of them (U3), in the stream's own layout: the
 * pictures in their fitted boxes (your local copy in them, if held), a PDF's
 * media box, the rest as chips. The same heights as the files once loaded.
 */
function HintedFiles({
  hints,
  progress,
}: {
  hints: readonly FileHint[];
  /** Uploads still moving, by file name (your message on its way). */
  progress?: ReadonlyMap<string, { loaded: number; total: number }>;
}) {
  const boxes = hints.map((h) => ({ h, ...hintBox(h) }));
  const chips = boxes.filter((b) => b.shape === "chip");
  return (
    <div
      data-slot="files-placeholder"
      className={cn("my-2 flex flex-col items-start gap-2", progress && "opacity-60")}
    >
      {boxes
        .filter((b) => b.shape !== "chip")
        .map(({ h, width, height }, i) => {
          const moving = progress?.get(h.fileName);
          return (
            // eslint-disable-next-line react/no-array-index-key -- one message's files, never reordered
            <div
              key={i}
              className="relative max-w-full overflow-hidden rounded-md bg-muted ring-1 ring-hairline"
            >
              {h.local ? (
                <img
                  src={h.local}
                  alt={h.fileName}
                  width={width}
                  height={height}
                  draggable={false}
                  className="block max-w-full object-cover"
                />
              ) : (
                <svg aria-hidden width={width} height={height} className="block max-w-full" />
              )}
              {moving ? (
                <div className="absolute inset-x-2 bottom-2">
                  <Progress
                    value={moving.loaded}
                    max={moving.total}
                    label={`Uploading ${h.fileName}`}
                  />
                </div>
              ) : null}
            </div>
          );
        })}
      {chips.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {chips.map(({ h }, i) => (
            // eslint-disable-next-line react/no-array-index-key -- one message's files, never reordered
            <HintChip key={i} hint={h} moving={progress?.get(h.fileName)} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function HintChip({
  hint,
  moving,
}: {
  hint: FileHint;
  moving?: { loaded: number; total: number };
}) {
  const Icon = fileIconFor(hint.mime);
  return (
    <div className="flex h-12 w-feed-media max-w-full items-center gap-3 rounded-md px-3 ring-1 ring-hairline ring-inset">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-sm bg-state-active text-muted-foreground">
        <Icon className="size-icon-sm" aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-sm font-medium text-foreground">{hint.fileName}</span>
        {moving ? (
          <Progress value={moving.loaded} max={moving.total} label={`Uploading ${hint.fileName}`} />
        ) : null}
      </span>
      {moving ? null : (
        <span className="shrink-0 text-xs text-muted-foreground">
          {formatBytes(hint.sizeBytes)}
        </span>
      )}
    </div>
  );
}

/** Your message on its way: its files' uploads, as the queue moves them. */
function UnsentFiles({ messageId }: { messageId: string }) {
  const queue = getUploadQueue();
  const snap = useSyncExternalStore(queue.subscribe, queue.getSnapshot, queue.getSnapshot);
  const hints = useFileHints(messageId);
  const items = snap.items.filter(
    (i) => i.target.entityType === "chat_message" && i.target.entityId === messageId,
  );
  const stopped = items.some((i) => i.state === "failed" || i.state === "rejected");
  // Known from the send: drawn as they'll look once sent (no chip-to-box jump, U3).
  if (hints && hints.length > 0 && !stopped) {
    const progress = new Map(
      items.map((i) => [i.fileName, { loaded: i.loaded, total: i.total || i.sizeBytes }]),
    );
    return <HintedFiles hints={hints} progress={progress} />;
  }
  if (items.length === 0) return null;
  return (
    <div data-slot="message-files" className="my-2 flex flex-wrap gap-2 opacity-60">
      {items.map((i) => {
        const Icon = fileIconFor(i.mime);
        const stopped = i.state === "failed" || i.state === "rejected";
        return (
          <div
            key={i.id}
            data-slot="file-uploading"
            className={cn(
              "flex h-12 w-feed-media max-w-full items-center gap-3 rounded-md px-3 ring-1 ring-hairline ring-inset",
            )}
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-sm bg-state-active text-muted-foreground">
              <Icon className="size-icon-sm" aria-hidden />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="truncate text-sm font-medium text-foreground">{i.fileName}</span>
              {stopped ? (
                <span className="text-xs text-muted-foreground">Not uploaded</span>
              ) : (
                <Progress
                  value={i.loaded}
                  max={i.total || i.sizeBytes}
                  label={`Uploading ${i.fileName}`}
                />
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}

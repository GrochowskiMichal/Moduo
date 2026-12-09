// Mail v4's search in the list (specs/mail-v4.md §10, §12; #search, #search-empty,
// 2a:search-loading, 2a:search-offline, 2a:search-long, #attachments as the Files
// filter): the line under the field, the empty state with three alternatives, and a
// Files search's file rows (Space previews the selected file, ↵ opens its conversation).
// `v4SearchSlot` hands the centre its header, line and body.

import { AlertCircle, Eye, FileText, Image as ImageIcon, Search, WifiOff } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { isTypingTarget } from "@/lib/hotkeys/use-app-hotkeys";
import type { MailAccount, MailEngine, MailThreadRow } from "@/lib/runtime.types.mail-engine";
import { cn } from "@/lib/utils";

import type { MailDensity } from "../engine/behavior";
import { addSavedSearch } from "../hooks/use-saved-searches";
import { AttachmentPreviewDialog } from "../reader/attachments";
import { isSavedSearch, type SavedSearch } from "../search/palette";
import { overlayOpen } from "../shell/overlay";
import { formatRowTime } from "../ui/mail-row-model";
import type { AttachmentEntry } from "../views/attachments-model";
import type { V4Item } from "./list-model";
import { V4SkeletonRows, V4SystemLine } from "./mail-list-states";
import { V4SearchHead } from "./search-head";
import {
  fileKind,
  longLine,
  narrowedLine,
  noResultsAlternatives,
  offlineSearchLine,
  resultsLine,
  SEARCH_FAILED_LINE,
  streamingLine,
  withMonthHeads,
} from "./search-model";
import { FILE_ROW, SEARCH_LIMIT, SEARCH_LONG_FROM, type V4SearchBinding } from "./use-v4-search";

const lineIcon = "size-icon-sm shrink-0";

/** "No results for “harbor crops”", then "Try one of these:" and its alternatives. */
export function V4SearchEmpty({
  text,
  alternatives,
  onPick,
}: {
  text: string;
  alternatives: readonly string[];
  onPick: (query: string) => void;
}) {
  return (
    <div
      data-search-empty
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-muted-foreground"
    >
      <h3 className="font-display text-base font-semibold text-foreground">
        No results for “{text.trim()}”
      </h3>
      {alternatives.length > 0 ? (
        <>
          <p className="text-sm">Try one of these:</p>
          <div className="flex flex-wrap justify-center gap-2">
            {alternatives.map((q) => (
              <Button key={q} variant="secondary" size="sm" onClick={() => onPick(q)}>
                {q}
              </Button>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

/** A Files search's rows: the file's kind, its name and date, then "Marco Bellini, 240 KB". */
export function V4FileRows({
  rows,
  entries,
  cursor,
  density,
  nowMs,
  onOpen,
  previewUrl,
}: {
  rows: readonly MailThreadRow[];
  entries: readonly AttachmentEntry[];
  cursor: string | null;
  density: MailDensity;
  nowMs: number;
  onOpen: (id: string) => void;
  /** The file's inline preview, when the engine can hand one over. */
  previewUrl: (entry: AttachmentEntry) => Promise<string | null>;
}) {
  const [preview, setPreview] = useState<{ entry: AttachmentEntry; url: string | null } | null>(
    null,
  );
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const entryAt = (id: string | null) =>
    id?.startsWith(FILE_ROW) ? (entries[Number(id.slice(FILE_ROW.length))] ?? null) : null;
  const selected = entryAt(cursor);
  // Space previews the selected file (not while typing, nor a key a menu took, nor while
  // a menu or dialog is open over the list: L1).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== " " || e.defaultPrevented || isTypingTarget(e.target) || !selected) return;
      if (overlayOpen()) return;
      e.preventDefault();
      const entry = selected;
      setPreview({ entry, url: null });
      void previewUrl(entry).then(
        (url) => setPreview((p) => (p?.entry === entry ? { entry, url } : p)),
        () => {},
      );
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, previewUrl]);
  useEffect(() => {
    if (!cursor) return;
    scrollRef.current
      ?.querySelector<HTMLElement>(`[data-thread-id="${CSS.escape(cursor)}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [cursor]);
  const oneLine = density !== "comfortable";
  return (
    <div
      ref={scrollRef}
      className="pane-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-(--panel-pad) pb-(--panel-pad)"
    >
      <div role="listbox" aria-label="Files" className="flex flex-col">
        {rows.map((row) => {
          const entry = entryAt(row.threadId);
          const on = row.threadId === cursor;
          const Icon = entry && fileKind(entry.attachment) === "image" ? ImageIcon : FileText;
          const when = formatRowTime(row.lastDateMs, nowMs);
          return (
            <div
              key={row.threadId}
              role="option"
              aria-selected={on}
              tabIndex={-1}
              data-thread-id={row.threadId}
              data-file-row
              onClick={() => onOpen(row.threadId)}
              className={cn(
                "flex w-full cursor-default gap-3 rounded-md px-(--panel-pad) text-left",
                oneLine ? "h-8 items-center" : "items-start py-2.5",
                on
                  ? "bg-state-selected ring-1 ring-state-selected-edge ring-inset"
                  : "hover:bg-state-hover",
              )}
            >
              <span className="flex shrink-0 p-1">
                <span
                  aria-hidden
                  className="flex size-5.5 items-center justify-center rounded-sm bg-state-hover text-foreground"
                >
                  <Icon className="size-icon-sm" />
                </span>
              </span>
              <span
                className={cn(
                  "flex min-w-0 flex-1",
                  oneLine ? "items-center gap-3" : "flex-col gap-0.5",
                )}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="truncate text-sm font-medium text-foreground">
                    {row.subject}
                  </span>
                  {oneLine ? null : <span className="flex-1" />}
                  {oneLine ? null : (
                    <span className="shrink-0 text-xs text-subtle-foreground tabular-nums">
                      {when}
                    </span>
                  )}
                </span>
                <span
                  className={cn(
                    "min-w-0 truncate text-sm text-muted-foreground",
                    oneLine && "flex-1",
                  )}
                >
                  {row.snippet}
                </span>
                {oneLine ? (
                  <span className="shrink-0 text-xs text-subtle-foreground tabular-nums">
                    {when}
                  </span>
                ) : null}
              </span>
            </div>
          );
        })}
      </div>
      <AttachmentPreviewDialog
        attachment={preview?.entry.attachment ?? null}
        previewUrl={preview?.url ?? null}
        onClose={() => setPreview(null)}
        separator=", "
      />
    </div>
  );
}

export type V4SearchSlot = {
  head: ReactNode;
  lines: ReactNode;
  /** What fills the list in place of the rows (empty, files, the first skeletons). */
  body: ReactNode | null;
  /** The rows' items, with month headers for long results. */
  items: readonly V4Item[] | null;
  /** Results still streaming in: skeleton rows under them. */
  arriving: boolean;
};

type SlotArgs = {
  binding: V4SearchBinding;
  engine: MailEngine | null;
  saved: readonly SavedSearch[];
  accounts: readonly MailAccount[];
  scope: string | null;
  accountNames: Readonly<Record<string, string>>;
  items: readonly V4Item[];
  density: MailDensity;
  nowMs: number;
  cursor: string | null;
  open: (id: string) => void;
};

/** "86 files" beside a Files search's field. */
const filesCount = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "file" : "files"}`;

function slotHead(a: SlotArgs): ReactNode {
  const s = a.binding.search;
  // Not while typing, nor with nothing found (as #search-suggest and #search-empty draw it).
  const canSave = !s.editing && s.rows.length > 0 && !isSavedSearch(a.saved, s.text);
  return (
    <V4SearchHead
      search={s}
      recents={s.editing ? s.recents() : []}
      count={s.files ? filesCount(s.files.length) : null}
      onSave={canSave ? () => void addSavedSearch(s.text.trim(), a.saved.length) : null}
      onClose={a.binding.close}
    />
  );
}

/** Whom the results come from: the scoped account, the only one, else all of them. */
function fromName(a: SlotArgs): string | null {
  const only = a.scope ?? (a.accounts.length === 1 ? a.accounts[0]!.id : null);
  return only ? (a.accountNames[only] ?? null) : null;
}

const searchIcon = <Search aria-hidden className={lineIcon} />;

/** "Couldn't search. Try again." with Retry, in place of "No results" (S11). */
export function V4SearchFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      role="alert"
      data-search-failed
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-muted-foreground"
    >
      <p className="flex items-center gap-2 text-sm text-foreground">
        <AlertCircle aria-hidden className={lineIcon} />
        {SEARCH_FAILED_LINE}
      </p>
      <Button variant="secondary" size="sm" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

/** The line under the field: offline, streaming, files, long or the count. */
function slotLine(a: SlotArgs): ReactNode {
  const s = a.binding.search;
  const n = s.rows.length;
  if (s.failed) return null;
  const shown = a.scope ? a.accounts.filter((x) => x.id === a.scope) : a.accounts;
  if (shown.length > 0 && shown.every((x) => x.syncState === "offline"))
    return (
      <V4SystemLine icon={<WifiOff aria-hidden className={lineIcon} />}>
        {offlineSearchLine(shown)}
      </V4SystemLine>
    );
  if (!s.done)
    return (
      <V4SystemLine icon={searchIcon}>
        {/* Only this query's rows count, never the last one's still on screen (S12). */}
        <span aria-busy="true">{streamingLine(s.loaded ? n : 0)}</span>
      </V4SystemLine>
    );
  if (s.files)
    return s.files.length > 0 ? (
      <V4SystemLine icon={<Eye aria-hidden className={lineIcon} />} action={<Kbd>Space</Kbd>}>
        Space previews the selected file
      </V4SystemLine>
    ) : null;
  // A read the engine cut short never reads as exact, however few it kept (S2).
  if (s.narrowedFrom !== null && n > 0)
    return <V4SystemLine icon={searchIcon}>{narrowedLine(n, s.narrowedFrom)}</V4SystemLine>;
  if (n > SEARCH_LONG_FROM || s.more) return <LongLine search={s} n={n} />;
  return n > 0 ? (
    <V4SystemLine icon={searchIcon}>{resultsLine(n, fromName(a))}</V4SystemLine>
  ) : null;
}

/** "2,000 results, newest first" and "Narrow with a date" (unless a date is in). */
function LongLine({ search, n }: { search: V4SearchBinding["search"]; n: number }) {
  return (
    <V4SystemLine
      icon={searchIcon}
      action={
        search.parsed.hasDate ? null : (
          <Button
            variant="ghost"
            size="sm"
            onClick={search.narrow}
            className="text-muted-foreground"
          >
            Narrow with a date
          </Button>
        )
      }
    >
      {longLine(Math.min(n, SEARCH_LIMIT), search.more)}
    </V4SystemLine>
  );
}

/** What fills the list instead of rows: no results, the first skeletons, the files. */
function slotBody(a: SlotArgs): ReactNode | null {
  const { binding } = a;
  const s = binding.search;
  const n = s.rows.length;
  if (s.failed) return <V4SearchFailed onRetry={s.retry} />;
  if (s.done && n === 0)
    return (
      <V4SearchEmpty
        text={s.text}
        alternatives={noResultsAlternatives(s.text, s.parsed, s.ctx)}
        onPick={(q) => binding.open(q)}
      />
    );
  if (n === 0) return <V4SkeletonRows n={5} density={a.density} />;
  if (!s.files) return null;
  const engine = a.engine;
  return (
    <V4FileRows
      rows={s.rows}
      entries={s.files}
      cursor={a.cursor}
      density={a.density}
      nowMs={a.nowMs}
      onOpen={a.open}
      previewUrl={async (e) => {
        const file = engine?.attachmentFile
          ? await engine.attachmentFile(e.threadId, e.attachment.id)
          : null;
        return file?.dataUrl ?? null;
      }}
    />
  );
}

/** The search's header, line and list body for the centre (null while it is closed). */
export function v4SearchSlot(a: SlotArgs): V4SearchSlot | null {
  const s = a.binding.search;
  if (!s.open) return null;
  const head = slotHead(a);
  if (!s.active) return { head, lines: null, body: null, items: null, arriving: false };
  const long = s.rows.length > SEARCH_LONG_FROM;
  return {
    head,
    lines: slotLine(a),
    body: slotBody(a),
    items: long ? withMonthHeads(a.items) : a.items,
    arriving: !s.done && s.rows.length > 0,
  };
}

// Mail v4's own search (specs/mail-v4.md §10, 22 a, 49 a; AC54, AC55): `/` or the bar's
// Search opens it in the list's header. The query is read with the v4 grammar
// (search/v4-query.ts) and run through the engine's search, streamed when the engine
// can; its results replace the place's rows (the shell's list source), newest first.
// A query of file filters only lists the files themselves (call 63 a). Esc gives back
// the place and the selection you came from (`useV4SearchBinding`).

import { type Dispatch, type SetStateAction, useEffect, useMemo, useRef, useState } from "react";

import { setModuleSearchOn } from "@/components/app/search-events";
import type {
  MailAttachment,
  MailEngine,
  MailMailbox,
  MailSearchQuery,
  MailThreadRow,
} from "@/lib/runtime.types.mail-engine";
import { useTimeRegion } from "@/lib/time-region";
import { useAuth } from "@/providers/auth-provider";

import { openMailSearch } from "../search/open";
import {
  parseV4Query,
  settledText,
  type V4ParsedQuery,
  type V4QueryContext,
} from "../search/v4-query";
import { type MailSelection, pickAll } from "../shell/selection";
import {
  type AttachmentEntry,
  attachmentType,
  collectAttachments,
} from "../views/attachments-model";
import { formatBytes } from "../views/format";
import { isOutboxRowId } from "./outbox-model";
import { readRecentSearches, rememberSearch } from "./recent-searches";
import { fileKind } from "./search-model";

/** The most results a search lists; past it the line says "More than 2,000". */
export const SEARCH_LIMIT = 2000;
/** Past this many results they're grouped by month, with "Narrow with a date" (A). */
export const SEARCH_LONG_FROM = 100;
/** Conversations a Files search opens to list their files. */
const FILE_THREADS = 200;
const DEBOUNCE_MS = 150;

/** A file row's id (`file:<n>`): not a conversation, so no triage, picking or dragging. */
export const FILE_ROW = "file:";
export const isFileRowId = (id: string | null | undefined) => !!id?.startsWith(FILE_ROW);
/** A row that isn't a conversation (an Outbox email, a file). */
export const isStillRowId = (id: string | null | undefined) => isOutboxRowId(id) || isFileRowId(id);

export type V4Search = {
  /** Mail v4 is on; off, every way in goes to ⌘K's Email group. */
  enabled: boolean;
  open: boolean;
  text: string;
  editing: boolean;
  parsed: V4ParsedQuery;
  ctx: V4QueryContext;
  /** A query is on: its results stand in for the place's rows. */
  active: boolean;
  /** The results (or the files as rows), newest first. */
  rows: MailThreadRow[];
  /** Results for this query have come (some, while streaming). */
  loaded: boolean;
  /** The search has finished. */
  done: boolean;
  /** More than `SEARCH_LIMIT` matched. */
  more: boolean;
  /** A Files search's files, by row (`file:<n>`); null otherwise. */
  files: readonly AttachmentEntry[] | null;
  /** "Narrow with a date" opened the field: its first date is highlighted. */
  narrowing: boolean;
  /** The signed-in person's recent searches on this device (none signed out). */
  recents(): string[];
  start(text?: string): void;
  stop(): void;
  setText(text: string): void;
  setEditing(on: boolean): void;
  /** ↵ in the field (or a recent search picked): the query runs and joins the recent ones. */
  commit(next?: string): void;
  narrow(): void;
  /** The conversation a row stands for (a file row's own). */
  threadOf(id: string | null): string | null;
};

const newestFirst = (rows: readonly MailThreadRow[]) =>
  [...rows].sort((a, b) => b.lastDateMs - a.lastDateMs);

/** `in:snoozed` / `in:set-aside` hold only rows in that place, whatever the engine read. */
function inPlace(rows: MailThreadRow[], place: MailSearchQuery["place"]): MailThreadRow[] {
  if (place === "snoozed") return rows.filter((r) => r.snoozedUntilMs != null);
  if (place === "set_aside") return rows.filter((r) => r.setAsideAtMs != null);
  return rows;
}

/** A file the query's kinds and size ask for. */
function fileFits(a: MailAttachment, q: MailSearchQuery): boolean {
  const kind = fileKind(a);
  if (!(q.fileKinds ?? []).every((k) => k === kind)) return false;
  return !q.largerThanBytes || a.size > q.largerThanBytes;
}

/** A file as a list row: its name, then "Marco Bellini, 240 KB". */
function fileRow(e: AttachmentEntry, i: number, accountId: string): MailThreadRow {
  return {
    threadId: `${FILE_ROW}${i}`,
    accountId,
    subject: e.attachment.filename,
    snippet: `${e.from.name || e.from.email}, ${formatBytes(e.attachment.size)}`,
    senders: [e.from],
    lastDateMs: e.dateMs,
    messageCount: 1,
    unread: false,
    pinned: false,
    hasAttachments: false,
    hasInvite: false,
    tab: "personal",
    priority: false,
    muted: false,
    snoozedUntilMs: null,
  };
}

type Found = { key: string; rows: MailThreadRow[]; done: boolean };

/** The engine's matches for `key`, streamed when it can, re-read when mail changes. */
function useFound(
  engine: MailEngine | null,
  key: string | null,
  query: MailSearchQuery,
  scope: string | null,
  version: number,
) {
  const [found, setFound] = useState<Found | null>(null);
  useEffect(() => {
    if (!engine || !key) return;
    let live = true;
    let cancel: (() => void) | undefined;
    const input = { query, limit: SEARCH_LIMIT + 1, accountId: scope };
    const take = (rows: MailThreadRow[], done: boolean) => {
      if (live) setFound({ key, rows: newestFirst(rows), done });
    };
    const timer = setTimeout(() => {
      if (engine.searchStream) cancel = engine.searchStream(input, take);
      else
        void engine.search(input).then(
          (rows) => take(rows, true),
          () => take([], true),
        );
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
      cancel?.();
    };
    // The key stands for the query and the scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, key, version]);
  return found;
}

/** A Files search's files: the matched conversations' attachments, newest first. */
function useFiles(
  engine: MailEngine | null,
  found: Found | null,
  on: boolean,
  query: MailSearchQuery,
) {
  const [files, setFiles] = useState<{ key: string; entries: AttachmentEntry[] } | null>(null);
  const key = on && found?.done ? found.key : null;
  const ids = (found?.rows ?? []).slice(0, FILE_THREADS).map((r) => r.threadId);
  const idsKey = ids.join("|");
  useEffect(() => {
    if (!engine || !key) return;
    let live = true;
    void Promise.all(ids.map((id) => engine.getThread(id).catch(() => null))).then((threads) => {
      if (!live) return;
      const messages = threads.flatMap((t) =>
        t ? t.messages.map((m) => ({ ...m, threadId: t.row.threadId })) : [],
      );
      setFiles({
        key,
        entries: collectAttachments(messages).filter((e) => fileFits(e.attachment, query)),
      });
    });
    return () => {
      live = false;
    };
    // The same conversations aren't read again when mail changes elsewhere.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, key, idsKey]);
  return files && files.key === key ? files.entries : null;
}

/** What the engine can filter on. */
function searchCaps(engine: MailEngine | null): V4QueryContext["caps"] {
  return {
    fileKinds: !!engine?.searchFilters?.fileKinds,
    larger: !!engine?.searchFilters?.largerThan,
    setAside: !!engine?.setAside,
  };
}

/** The rows the list shows for the query (the last results while the next search runs). */
function shownResults(a: {
  found: Found | null;
  key: string | null;
  active: boolean;
  parsed: V4ParsedQuery;
  files: AttachmentEntry[] | null;
}) {
  const current = a.found && a.found.key === a.key ? a.found : null;
  const matched = inPlace(current?.rows ?? a.found?.rows ?? [], a.parsed.query.place);
  const filesOnly = a.parsed.filesOnly;
  const accountOf = new Map(matched.map((r) => [r.threadId, r.accountId]));
  const fileRows = (a.files ?? []).map((e, i) => fileRow(e, i, accountOf.get(e.threadId) ?? ""));
  const listed = filesOnly ? fileRows : matched.slice(0, SEARCH_LIMIT);
  const filesIn = !filesOnly || a.files !== null;
  return {
    rows: a.active ? listed : [],
    loaded: !!current && filesIn,
    done: !!current?.done && filesIn,
    more: matched.length > SEARCH_LIMIT,
    files: filesOnly ? a.files : null,
  };
}

export function useV4Search(a: {
  enabled: boolean;
  engine: MailEngine | null;
  version: number;
  scope: string | null;
  mailboxes: Readonly<Record<string, readonly MailMailbox[]>>;
  nowMs: number;
}): V4Search {
  const region = useTimeRegion();
  const { userId } = useAuth();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(false);
  const [narrowing, setNarrowing] = useState(false);
  const boxes = useMemo(
    () =>
      Object.values(a.mailboxes).flatMap((list) =>
        list.map((m) => ({ id: m.id, name: m.name, role: m.role })),
      ),
    [a.mailboxes],
  );
  const ctx: V4QueryContext = {
    nowMs: a.nowMs,
    weekStartsOn: region.weekStartsOn,
    dateOrder: region.dateOrder,
    mailboxes: boxes,
    caps: searchCaps(a.engine),
  };
  const parsed = parseV4Query(text, ctx);
  // While you type, a half-typed date or filter waits (the results stay what's typed).
  const run = editing ? parseV4Query(settledText(text), ctx) : parsed;
  const active = a.enabled && open && !run.empty;
  const key = active ? JSON.stringify([run.query, a.scope]) : null;
  const found = useFound(a.engine, key, run.query, a.scope, a.version);
  const files = useFiles(a.engine, found, active && run.filesOnly, run.query);

  // The bar's Search reads on while Mail's search is open.
  useEffect(() => {
    if (a.enabled) setModuleSearchOn(open);
  }, [a.enabled, open]);
  useEffect(() => () => setModuleSearchOn(false), []);

  const shown = shownResults({ found, key, active, parsed: run, files });

  return {
    // Without an engine (Mail on the web) there is nothing to search here: ⌘K answers.
    enabled: a.enabled && !!a.engine,
    open,
    text,
    editing,
    parsed,
    ctx,
    active,
    ...shown,
    narrowing,
    recents: () => readRecentSearches(userId),
    start: (next) => {
      setOpen(true);
      if (next === undefined) {
        setEditing(true);
        return;
      }
      setText(next);
      setEditing(false);
      rememberSearch(userId, next);
    },
    stop: () => {
      setOpen(false);
      setText("");
      setEditing(false);
      setNarrowing(false);
    },
    setText: (next) => {
      setText(next);
      setNarrowing(false);
    },
    setEditing: (on) => {
      setEditing(on);
      if (!on) setNarrowing(false);
    },
    commit: (next = text) => {
      if (next !== text) setText(next);
      rememberSearch(userId, next);
      setEditing(false);
      setNarrowing(false);
    },
    narrow: () => {
      setText((t) => `${t.trimEnd()} `);
      setEditing(true);
      setNarrowing(true);
    },
    threadOf: (id) => {
      if (!isFileRowId(id)) return id;
      return files?.[Number((id ?? "").slice(FILE_ROW.length))]?.threadId ?? null;
    },
  };
}

export type V4SearchBinding = {
  search: V4Search;
  /** Opens Mail's search (on `text`, run at once; else an empty field to type in). */
  open(text?: string): void;
  /** Closes it: the place's selection and open email come back. */
  close(): void;
  /** ⌘A in search: the results only (never the place behind them). */
  selectAll(): boolean;
  /** The conversation the reader shows for the cursor (a file row's own). */
  readerId: string | null;
  /** What a key acts on: with a file's conversation open, that conversation. */
  targets(ids: string[]): string[];
};

/** The Inbox's layouts and tabs step aside while a query is on: results are one list. */
export const searchTabbed = (search: V4Search, tabbed: boolean) => tabbed && !search.active;

/** The list source while a query is on: the results, else the place's own rows. */
export function searchRowsOr<T>(search: V4Search, place: T): V4Search | T {
  return search.active ? search : place;
}

/** The shell's half: the selection you came from, kept while you search. */
export function useV4SearchBinding(
  search: V4Search,
  a: {
    sel: MailSelection;
    setSel: Dispatch<SetStateAction<MailSelection>>;
    fullOpen: boolean;
    setFullOpen: (open: boolean) => void;
    ids: readonly string[];
  },
): V4SearchBinding {
  const back = useRef<{ sel: MailSelection; fullOpen: boolean } | null>(null);
  const { sel, setSel, ids } = a;
  // While a query is on the cursor sits on a result: the first, until you move it.
  useEffect(() => {
    if (!search.active || !search.loaded) return;
    const first = ids[0] ?? null;
    if (sel.cursor === first || (sel.cursor && ids.includes(sel.cursor))) return;
    setSel((s) => ({ ...s, cursor: first, picked: [] }));
  });
  return {
    search,
    open: (text) => {
      if (!search.enabled) return openMailSearch(text);
      if (!search.open) back.current = { sel, fullOpen: a.fullOpen };
      // The list (and the field over it) takes the card back from an open email.
      a.setFullOpen(false);
      setSel((s) => (s.picked.length > 0 ? { ...s, picked: [] } : s));
      search.start(text);
    },
    close: () => {
      const prev = back.current;
      back.current = null;
      search.stop();
      if (!prev) return;
      setSel(prev.sel);
      a.setFullOpen(prev.fullOpen);
    },
    selectAll: () => {
      if (!search.active) return false;
      setSel((s) =>
        pickAll(
          ids.filter((id) => !isStillRowId(id)),
          s,
        ),
      );
      return true;
    },
    readerId: search.active ? search.threadOf(sel.cursor) : sel.cursor,
    targets: (picked) => {
      if (!a.fullOpen || !picked.some(isFileRowId)) return picked;
      return picked.map((id) => search.threadOf(id)).filter((id): id is string => !!id);
    },
  };
}

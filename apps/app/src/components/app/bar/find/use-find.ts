// The bar's Search, its data (SN-3): today's ⌘K search, ported from the palette's container
// (global-command-palette.tsx) and scoped by the grammar instead of the type chips. The data
// stays federated (Assumption 10): search_all for the server's rows, this computer's Tasks
// copy for a task's ID, Mail's engine on the desktop, Chat's own search for its typed
// filters. What changed from the palette:
// - The scope is a module (or everything); a scoped search that finds nothing asks
//   everywhere once more for the nothing-here fallback (call 2).
// - The busy line waits 800 ms (A); a failed search says why, keeps Recent and what this
//   computer found, and Retry runs the query again (§2.7).
// Pure layout lives in find-view.ts, the look in find-body.tsx.

import type { SearchAllRow, SearchHit } from "@contracts/search";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { usePaletteChatFilters } from "../../../../features/chat/find/use-palette-chat-filters";
import { mailEngineEnabled } from "../../../../features/email/engine/behavior";
import { usePaletteEngineMail } from "../../../../features/email/hooks/use-palette-engine-mail";
import { mergeMailRows } from "../../../../features/email/search-palette";
import { openMailSearchPage } from "../../../../features/email/search/open";
import { useMailStore } from "../../../../features/email/store/use-mail-store";
import { useFlags } from "../../../../hooks/use-flag";
import type { OpenWhere } from "../../../../lib/actions/item-actions";
import { ENTITY_OPEN_EVENT } from "../../../../lib/entity-open";
import { chipTypes, openEntityFromUrl, searchableQuery } from "../../../../lib/palette-search";
import { findWorkspaceStore } from "../../../../lib/sync/store";
import { useAuth } from "../../../../providers/auth-provider";
import { useWorkspace } from "../../../../providers/workspace-provider";
import { openInRightPanel } from "../../panel-peek";
import { type BarModuleId, type BarTab, chipOfScope } from "../scope";
import { buildFindView, type FindView } from "./find-view";
import { learnPick } from "./learn";
import { applyTaskLens, type FindLens, serverFiltersKey, serverFiltersOf } from "./lens";
import { type FindRecent, useFindRecent } from "./recent";
import { type ServerChoices, useServerChoices } from "./server-choices";
import { type TaskChoices, useTaskCopy } from "./task-copy";

const NO_LOCAL_MAIL = { rows: null, searching: false } as const;
// One search cadence across the app (useMentionSearch, the palette).
const SEARCH_DEBOUNCE_MS = 150;
/** The busy line shows only once a reply takes longer than this (A, AC17). */
export const BUSY_MS = 800;
// Rows per type everywhere (three a group plus the Top result); a module's own in full.
const LIMIT_ALL = 8;
const LIMIT_SCOPED = 50;
// The nothing-here fallback shows three.
const LIMIT_FALLBACK = 3;

/** Why the server's rows are missing: offline, unreachable, or it gave up after 5 s. */
export type FindNotice = "offline" | "error" | "timeout" | null;

function noticeFor(error: unknown): Exclude<FindNotice, null> {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "57014") return "timeout";
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "offline";
  return "error";
}

const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

/** The local YYYY-MM-DD (the Tasks lens's Today). */
function localDay(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export type { FindRecent };

export type FindData = {
  /** The query is searched (two characters, a word that isn't excluded). */
  searching: boolean;
  view: FindView;
  /** A reply is on its way (the debounce or the server). */
  pending: boolean;
  /** A reply is taking longer than 800 ms. */
  busy: boolean;
  notice: FindNotice;
  retry: () => void;
  recent: FindRecent | null;
  /** Mail's engine is answering on this computer (the busy line names it). */
  mailOnDevice: boolean;
  /** "See all in Email / Chat" opens their search page on the same query. */
  canSeeAll: (module: "email" | "chat") => boolean;
  seeAll: (module: "email" | "chat") => void;
  /** Open a result: ↵ on its page, ⌘↵ in the right panel where you are (SN-5). The one open
   *  path for a row the bar opens. */
  openRow: (row: SearchHit, where?: OpenWhere) => void;
  taskIds: ReadonlyMap<string, string> | null;
  fileCounts: ReadonlyMap<string, number> | null;
  /** The Tasks lens's choices, from this computer's copy. */
  taskChoices: TaskChoices;
  /** The scoped module's server chip values (SN-15): null while they load, "missing" when
   *  this database can't filter yet. */
  serverChoices: ServerChoices;
};

export type { TaskChoices };

export function useFind(args: {
  open: boolean;
  scope: BarModuleId;
  query: string;
  tabs: readonly BarTab[];
  /** The scoped module's chips: Tasks' filter here, Notes', Calendar's and Contacts' on
   *  the server (SN-15). */
  lens: FindLens;
  /** Called before a row opens (the bar closes and keeps the search for ↑). */
  onLeave: () => void;
}): FindData {
  const { open, scope, query, tabs, lens, onLeave } = args;
  const navigate = useNavigate();
  const { runtime, userId } = useAuth();
  const { selectedWorkspaceId, selectedWorkspace, modulePermissions, members } = useWorkspace();
  const flags = useFlags();
  const taskKey = selectedWorkspace?.taskKey ?? null;
  const chip = chipOfScope(scope);
  const trimmed = query.trim();
  const searchable = searchableQuery(trimmed);
  const [rows, setRows] = useState<SearchAllRow[]>([]);
  const [fallback, setFallback] = useState<SearchAllRow[]>([]);
  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<FindNotice>(null);
  const [attempt, setAttempt] = useState(0);
  const [context, setContext] = useState<{ type: string; id: string } | null>(null);
  const reqRef = useRef(0);
  const chatOn = modulePermissions.chat !== "none";

  const chatFilters = usePaletteChatFilters({
    chat: runtime?.chat ?? null,
    workspaceId: selectedWorkspaceId,
    query: trimmed,
    open,
    enabled: chatOn,
    chip,
    members,
    selfId: userId,
  });

  // Fresh each time it opens (27 c); the item open now ranks its links up.
  useEffect(() => {
    if (open) {
      if (typeof window !== "undefined") {
        setContext(openEntityFromUrl(window.location.pathname, window.location.search));
      }
      return;
    }
    setRows([]);
    setFallback([]);
    setPending(false);
    setBusy(false);
    setNotice(null);
  }, [open]);

  // search_all, debounced, the last request winning; the previous answer stays up until
  // the next arrives, so typing never flashes the list empty.
  const typesKey = chipTypes(chip).join(",");
  const contextKey = context ? `${context.type}:${context.id}` : "";
  const chatFiltered = chatFilters.active;
  // The server chips' picks; the spans become instants when the request leaves.
  const filtersKey = serverFiltersKey(scope, lens);
  useEffect(() => {
    if (!open) return;
    const reqId = ++reqRef.current;
    if (!searchable || chatFiltered || !runtime || !selectedWorkspaceId) {
      setRows([]);
      setFallback([]);
      setPending(false);
      setBusy(false);
      setNotice(null);
      return;
    }
    setPending(true);
    let busyTimer: ReturnType<typeof setTimeout> | undefined;
    const live = () => reqId === reqRef.current;
    const timer = setTimeout(() => {
      if (isOffline()) {
        setRows([]);
        setFallback([]);
        setNotice("offline");
        setPending(false);
        return;
      }
      busyTimer = setTimeout(() => {
        if (live()) setBusy(true);
      }, BUSY_MS);
      const [ctxType, ctxId] = contextKey ? contextKey.split(":") : [];
      const ctx = ctxType && ctxId ? { type: ctxType, id: ctxId } : null;
      const filters = serverFiltersOf(scope, filtersKey);
      void (async () => {
        try {
          const answer = await runtime.spine.searchAll({
            workspaceId: selectedWorkspaceId,
            query: trimmed,
            types: typesKey.split(","),
            limitPerType: chip === "all" ? LIMIT_ALL : LIMIT_SCOPED,
            context: ctx,
            filters,
          });
          if (!live()) return;
          // Nothing in this module: the first three from everywhere (call 2). Not while a
          // chip narrows it: everywhere's rows would ignore the chip.
          let wider: SearchAllRow[] = [];
          if (chip !== "all" && answer.length === 0 && !filters) {
            wider = await runtime.spine
              .searchAll({
                workspaceId: selectedWorkspaceId,
                query: trimmed,
                types: chipTypes("all"),
                limitPerType: LIMIT_FALLBACK,
                context: ctx,
              })
              .catch(() => []);
          }
          // Together, so an empty answer never shows the last query's wider rows.
          if (!live()) return;
          setRows(answer);
          setFallback(wider);
          setNotice(null);
        } catch (error) {
          if (!live()) return;
          setRows([]);
          setFallback([]);
          setNotice(noticeFor(error));
        } finally {
          if (live()) {
            clearTimeout(busyTimer);
            setPending(false);
            setBusy(false);
          }
        }
      })();
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      clearTimeout(busyTimer);
      reqRef.current++;
    };
  }, [
    open,
    searchable,
    chatFiltered,
    trimmed,
    chip,
    typesKey,
    contextKey,
    filtersKey,
    scope,
    runtime,
    selectedWorkspaceId,
    attempt,
  ]);

  const serverChoices = useServerChoices({
    open,
    scope,
    runtime,
    workspaceId: selectedWorkspaceId,
  });

  // This computer's copy of Tasks: a task's ID finds it at once (MOD-144), task rows show
  // their ID, and the Tasks lens reads status, assignee, project and due from it.
  const { lead, facts, taskChoices, taskIds } = useTaskCopy({
    bundle:
      open && runtime && selectedWorkspaceId && modulePermissions.tasks !== "none"
        ? (findWorkspaceStore(runtime, selectedWorkspaceId)?.getSnapshot().bundle ?? null)
        : null,
    taskKey,
    query: trimmed,
    scope,
    members,
  });

  // Mail on this computer (GS-9, MR-13): the engine answers on the desktop.
  const mailWanted = scope === "home" || scope === "email";
  const storeEngine = useMailStore((s) => s.engine);
  const engine = storeEngine ?? (mailEngineEnabled() ? (runtime?.email?.engine ?? null) : null);
  const engineMail = usePaletteEngineMail({
    runtime,
    engine,
    workspaceId: selectedWorkspaceId,
    open,
    query,
    wanted: mailWanted,
  });
  const mail = engineMail ?? NO_LOCAL_MAIL;
  const merged = useMemo(() => mergeMailRows(rows, mail.rows), [rows, mail.rows]);

  const view = useMemo(() => {
    if (chatFilters.active) {
      return buildFindView({ hits: chatFilters.rows, scope: "chat", tabs });
    }
    const hits = scope === "tasks" ? applyTaskLens(merged, lens, facts, localDay()) : merged;
    return buildFindView({ hits, scope, tabs, lead, fallback, localMail: mail.rows !== null });
  }, [
    chatFilters.active,
    chatFilters.rows,
    merged,
    scope,
    tabs,
    lead,
    fallback,
    lens,
    facts,
    mail.rows,
  ]);

  const fileCounts = useMemo(() => {
    if (!open || !runtime || !selectedWorkspaceId) return null;
    const counts = findWorkspaceStore(runtime, selectedWorkspaceId)?.getSnapshot().attachmentCounts;
    return counts && counts.size > 0 ? counts : null;
  }, [open, runtime, selectedWorkspaceId]);

  // A message opens in its conversation at that message, beside its chain when it is a
  // reply (Q16b); one that can't be read any more lands in Chat's search for the query.
  const seeAllInChat = useCallback(
    (q: string) => {
      onLeave();
      void navigate({ to: "/chat", search: { view: "search", q } as Record<string, string> });
    },
    [navigate, onLeave],
  );
  const openMessage = useCallback(
    async (id: string, q: string) => {
      let at: { channelId: string; id: string; parentId: string | null } | null = null;
      try {
        at = runtime ? (await runtime.chat.message(id)).data : null;
      } catch {
        at = null;
      }
      if (!at) {
        seeAllInChat(q);
        return;
      }
      window.dispatchEvent(
        new CustomEvent(ENTITY_OPEN_EVENT, {
          detail: {
            type: "chat_channel",
            id: at.channelId,
            messageId: at.id,
            ...(at.parentId ? { chainId: at.parentId } : {}),
          },
        }),
      );
    },
    [runtime, seeAllInChat],
  );
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const openRow = useCallback(
    (row: SearchHit, where: OpenWhere = "page") => {
      onLeave();
      // What you open after typing ranks higher for those letters next time (SN-12).
      // Chat's from:/in: filters aren't a search_all query, so nothing there to learn.
      if (!chatFilters.active) learnPick(runtime?.spine, selectedWorkspaceId, trimmed, row);
      if (typeof window === "undefined") return;
      // ⌘↵: beside what you're on; a page with no right panel (Home) opens it in full.
      const item = { type: row.entity_type, id: row.entity_id, title: row.title };
      if (where === "panel" && openInRightPanel(item, pathname)) return;
      if (row.entity_type === "chat_message") {
        void openMessage(row.entity_id, trimmed);
        return;
      }
      // A note found by its body lands on the match (GS-10).
      const q = row.entity_type === "note" && row.match === "body" ? trimmed : undefined;
      window.dispatchEvent(
        new CustomEvent(ENTITY_OPEN_EVENT, {
          detail: { type: row.entity_type, id: row.entity_id, query: q },
        }),
      );
    },
    [openMessage, onLeave, trimmed, runtime, selectedWorkspaceId, chatFilters.active, pathname],
  );

  // Mail's search page is Mail v4's; without it Mail searches here, in the bar.
  const mailPage = flags.on("mail-v4");
  const canSeeAll = useCallback(
    (module: "email" | "chat") => (module === "chat" ? chatOn : mailPage),
    [chatOn, mailPage],
  );
  const seeAll = useCallback(
    (module: "email" | "chat") => {
      if (module === "chat") {
        seeAllInChat(trimmed);
        return;
      }
      onLeave();
      void navigate({ to: "/email" });
      openMailSearchPage(trimmed);
    },
    [navigate, onLeave, seeAllInChat, trimmed],
  );

  const recent = useFindRecent(open, runtime, selectedWorkspaceId);

  return {
    searching: searchable,
    view,
    pending: searchable && pending,
    busy: searchable && pending && busy,
    notice: searchable ? notice : null,
    retry: () => setAttempt((n) => n + 1),
    recent,
    mailOnDevice: engineMail !== null && mail.searching,
    canSeeAll,
    seeAll,
    openRow,
    taskIds,
    fileCounts,
    taskChoices,
    serverChoices,
  };
}

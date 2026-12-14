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

import type { SearchAllRow, SearchHit, SearchRecent } from "@contracts/search";
import { taskCategoryOf } from "@contracts/vocabularies";
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { usePaletteChatFilters } from "../../../../features/chat/find/use-palette-chat-filters";
import { mailEngineEnabled } from "../../../../features/email/engine/behavior";
import { usePaletteEngineMail } from "../../../../features/email/hooks/use-palette-engine-mail";
import { mergeMailRows } from "../../../../features/email/search-palette";
import { openMailSearchPage } from "../../../../features/email/search/open";
import { useMailStore } from "../../../../features/email/store/use-mail-store";
import { taskIdForHandle } from "../../../../features/tasks/search";
import { useFlags } from "../../../../hooks/use-flag";
import { ENTITY_OPEN_EVENT } from "../../../../lib/entity-open";
import { chipTypes, openEntityFromUrl, searchableQuery } from "../../../../lib/palette-search";
import { findWorkspaceStore } from "../../../../lib/sync/store";
import { taskHandle } from "../../../../lib/task-handle";
import { useAuth } from "../../../../providers/auth-provider";
import { useWorkspace } from "../../../../providers/workspace-provider";
import { type BarModuleId, type BarTab, chipOfScope } from "../scope";
import { buildFindView, type FindView } from "./find-view";
import { applyTaskLens, type TaskFacts, type TaskLens } from "./lens";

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
const RECENT_LIMIT = 8;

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

export type FindRecent = {
  rows: SearchRecent[];
  onRemove: (row: SearchRecent) => void;
  onClear: () => void;
};

export type FindData = {
  /** The query is searched (two characters, a word that isn't excluded). */
  searching: boolean;
  view: FindView;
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
  openRow: (row: SearchHit) => void;
  taskIds: ReadonlyMap<string, string> | null;
  fileCounts: ReadonlyMap<string, number> | null;
  /** The Tasks lens's choices, from this computer's copy. */
  taskChoices: TaskChoices;
};

export type TaskChoices = {
  projects: Array<{ id: string; name: string }>;
  members: Array<{ id: string; name: string }>;
};

export function useFind(args: {
  open: boolean;
  scope: BarModuleId;
  query: string;
  tabs: readonly BarTab[];
  taskLens: TaskLens;
  /** Called before a row opens (the bar closes and keeps the search for ↑). */
  onLeave: () => void;
}): FindData {
  const { open, scope, query, tabs, taskLens, onLeave } = args;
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
  const [recents, setRecents] = useState<SearchRecent[]>([]);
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
    setRecents([]);
  }, [open]);

  // Recent, read once per opening; a failed read leaves it out.
  useEffect(() => {
    if (!open || !runtime || !selectedWorkspaceId) return;
    let live = true;
    runtime.spine.recents({ workspaceId: selectedWorkspaceId, limit: RECENT_LIMIT }).then(
      (r) => {
        if (live) setRecents(r);
      },
      () => {
        if (live) setRecents([]);
      },
    );
    return () => {
      live = false;
    };
  }, [open, runtime, selectedWorkspaceId]);

  // search_all, debounced, the last request winning; the previous answer stays up until
  // the next arrives, so typing never flashes the list empty.
  const typesKey = chipTypes(chip).join(",");
  const contextKey = context ? `${context.type}:${context.id}` : "";
  const chatFiltered = chatFilters.active;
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
      void (async () => {
        try {
          const answer = await runtime.spine.searchAll({
            workspaceId: selectedWorkspaceId,
            query: trimmed,
            types: typesKey.split(","),
            limitPerType: chip === "all" ? LIMIT_ALL : LIMIT_SCOPED,
            context: ctx,
          });
          if (!live()) return;
          setRows(answer);
          setNotice(null);
          // Nothing in this module: the first three from everywhere (call 2).
          let wider: SearchAllRow[] = [];
          if (chip !== "all" && answer.length === 0) {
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
          if (live()) setFallback(wider);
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
    runtime,
    selectedWorkspaceId,
    attempt,
  ]);

  // This computer's copy of Tasks: a task's ID finds it at once (MOD-144), task rows show
  // their ID, and the Tasks lens reads status, assignee, project and due from it.
  const tasksReachable = modulePermissions.tasks !== "none";
  const bundle =
    open && runtime && selectedWorkspaceId && tasksReachable
      ? (findWorkspaceStore(runtime, selectedWorkspaceId)?.getSnapshot().bundle ?? null)
      : null;
  const lead = useMemo<SearchAllRow | null>(() => {
    if (!trimmed || !taskKey || !bundle) return null;
    if (scope !== "home" && scope !== "tasks") return null;
    const archived = bundle.archivedTasks ?? [];
    const tasks = [...bundle.tasks, ...archived];
    const id = taskIdForHandle(trimmed, tasks, taskKey);
    const task = id ? tasks.find((t) => t.id === id) : null;
    if (!task) return null;
    return {
      entity_type: "task",
      entity_id: task.id,
      title: task.title,
      context: null,
      snippet: null,
      icon: null,
      match: "handle",
      rank: 1,
      updated_at: (task as { updatedAt?: string }).updatedAt ?? "",
      archived: archived.some((t) => t.id === task.id),
      score: 1,
      type_total: 1,
      top: true,
    };
  }, [trimmed, taskKey, bundle, scope]);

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

  const facts = useMemo(() => {
    const out = new Map<string, TaskFacts>();
    if (!bundle || scope !== "tasks") return out;
    for (const t of [...bundle.tasks, ...(bundle.archivedTasks ?? [])]) {
      out.set(t.id, {
        category: taskCategoryOf(t),
        assigneeId: t.assigneeId,
        projectId: t.bucketId,
        dueOn: t.dueOn ?? t.dueDate?.slice(0, 10) ?? null,
      });
    }
    return out;
  }, [bundle, scope]);

  const view = useMemo(() => {
    if (chatFilters.active) {
      return buildFindView({ hits: chatFilters.rows, scope: "chat", tabs });
    }
    const hits = scope === "tasks" ? applyTaskLens(merged, taskLens, facts, localDay()) : merged;
    return buildFindView({ hits, scope, tabs, lead, fallback });
  }, [chatFilters.active, chatFilters.rows, merged, scope, tabs, lead, fallback, taskLens, facts]);

  const taskChoices = useMemo<TaskChoices>(() => {
    if (!bundle || scope !== "tasks") return { projects: [], members: [] };
    return {
      projects: bundle.buckets
        .filter((b) => !(b as { archivedAt?: string | null }).archivedAt)
        .map((b) => ({ id: b.id, name: b.name })),
      members: members
        .filter((m) => m.isActive && !m.removedAt)
        .map((m) => ({ id: m.userId, name: m.displayName || "Member" })),
    };
  }, [bundle, scope, members]);

  // Every task row says its ID, quieter (MOD-144), and its files (AT-3).
  const taskIds = useMemo(() => {
    if (!taskKey || !bundle) return null;
    const out = new Map<string, string>();
    for (const task of [...bundle.tasks, ...(bundle.archivedTasks ?? [])]) {
      const handle = taskHandle(taskKey, task.number);
      if (handle) out.set(task.id, handle);
    }
    return out.size > 0 ? out : null;
  }, [taskKey, bundle]);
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
  const openRow = useCallback(
    (row: SearchHit) => {
      onLeave();
      if (typeof window === "undefined") return;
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
    [openMessage, onLeave, trimmed],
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

  const recent: FindRecent | null =
    runtime && selectedWorkspaceId
      ? {
          rows: recents,
          onRemove: (row) => {
            const before = recents;
            setRecents(
              before.filter(
                (r) => r.entity_type !== row.entity_type || r.entity_id !== row.entity_id,
              ),
            );
            runtime.spine
              .forgetRecent({
                workspaceId: selectedWorkspaceId,
                type: row.entity_type,
                id: row.entity_id,
              })
              .catch(() => setRecents(before));
          },
          onClear: () => {
            const before = recents;
            setRecents([]);
            runtime.spine
              .clearRecents({ workspaceId: selectedWorkspaceId })
              .catch(() => setRecents(before));
          },
        }
      : null;

  return {
    searching: searchable,
    view,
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
  };
}

// HW-20 — W14 Waiting on (specs/home-widgets.md, studio-group2.js `waitingW`):
// where the ball is in someone else's court. It reads the tasks that wait on
// someone or something (Waiting on… entries, which Hand off writes too) from
// the workspace's shared store, and the mail you asked to be reminded about
// when nobody replies from the desktop mail engine (the `waitingMail` source;
// on the web there's none, and the tile says so). Got it clears the wait:
// the task's entries go, the mail's reminder is cleared; the row stays struck
// through in its place until you leave Home (H27 a), and pressing it again,
// or the toast's Undo, puts the wait back.

import { useContext, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  keepGotIt,
  waitingOnForHome,
  type WaitingOnInclude,
  type WaitingOnItem,
  type WaitingOnRow,
} from "@/features/tasks/home-waiting";
import type { TaskWaitingEntry } from "@/features/tasks/model";
import { WorkspaceContext } from "@/features/workspaces/workspace-context";
import { getRuntime } from "@/lib/runtime";
import { findWorkspaceStore } from "@/lib/sync/store";
import { useAuth } from "@/providers/auth-provider";

import {
  requestDashboardDataRefresh,
  useDashboardSource,
} from "../../context/dashboard-data-context";
import { SourceGate, type SourceSignals } from "../../kit/source-gate";
import type { WidgetComponentProps } from "../../registry/types";
import { openEntity, openModuleRoute } from "../../widget-nav";
import {
  forgetChecked,
  keepUndo,
  markChecked,
  settleUnticked,
  untick,
  useCheckedRows,
} from "./focus-checked";
import { WAITING_NAME, type WaitingOnActions, WaitingOnView } from "./waiting-on-parts";

/** The ages read in minutes and hours: redraw once a minute. */
const TICK_MS = 60_000;
const HOUR_MS = 3_600_000;

/** Waiting on's settings (its config): what it shows, and from what age. */
export type WaitingOnConfig = { include: WaitingOnInclude; minDays: 0 | 1 | 3 };

export const MIN_DAYS = [0, 1, 3] as const;

export function waitingOnConfig(config: Record<string, unknown>): WaitingOnConfig {
  const minDays = MIN_DAYS.find((d) => d === config.minDays) ?? 0;
  return {
    include: { tasks: config.tasks !== false, mail: config.mail !== false },
    minDays,
  };
}

/**
 * The tile's state from its reads: the tasks (the store) decide loading and
 * the error state; the mail (null when it isn't shown) only holds the tile
 * in loading until its first read lands, and a failed mail read is the
 * "Updated" line over the tasks, never the error state.
 */
export function waitingOnSignals(
  tasks: SourceSignals,
  waiting: SourceSignals,
  mail: SourceSignals | null,
): SourceSignals {
  const tasksAt = tasks.updatedAt ?? null;
  const mailPending = mail !== null && (mail.updatedAt ?? null) === null && !mail.error;
  const mailFailed = mail !== null && mail.error && tasksAt !== null;
  const error = tasks.error || waiting.error || mailFailed;
  // The "Updated" time is the oldest good read behind what's shown.
  const at = mailFailed && !tasks.error && !waiting.error ? (mail?.updatedAt ?? tasksAt) : tasksAt;
  return {
    loading: tasks.loading || waiting.loading || mailPending,
    error,
    updatedAt: mailPending ? null : at,
  };
}

/** Now, a minute at a time. */
function useNowMs(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/**
 * The rows a got row was drawn from, per widget: once its wait is cleared it
 * leaves the source, so its copy is held to keep it in place (`keepGotIt`).
 * Dropped with the widget's got set (`useCheckedRows`).
 */
const held = new Map<string, Map<string, WaitingOnItem>>();

function holdRow(widgetId: string, item: WaitingOnItem): void {
  const mine = held.get(widgetId) ?? new Map<string, WaitingOnItem>();
  mine.set(item.key, item);
  held.set(widgetId, mine);
}

const NO_HELD: ReadonlyMap<string, WaitingOnItem> = new Map();

export function useWaitingOn(widgetId: string, config: Record<string, unknown>, canWrite: boolean) {
  const tasks = useDashboardSource("tasks");
  const waiting = useDashboardSource("taskWaiting");
  const mail = useDashboardSource("waitingMail");
  const workspaceId = useDashboardSource("workspaceId");
  const members = useContext(WorkspaceContext)?.members;
  const { userId } = useAuth();
  const got = useCheckedRows(widgetId);
  const nowMs = useNowMs();
  const settings = useMemo(() => waitingOnConfig(config), [config]);

  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members ?? []) {
      const name = m.displayName?.trim();
      if (name) map.set(m.userId, name);
    }
    return map;
  }, [members]);
  const buckets = tasks.data.buckets;
  const projectNames = useMemo(() => new Map(buckets.map((b) => [b.id, b.name])), [buckets]);

  // "Waiting at least" re-checks each hour; the minute tick only redraws the ages.
  const hourMs = Math.floor(nowMs / HOUR_MS) * HOUR_MS;
  const items = useMemo(
    () =>
      waitingOnForHome({
        tasks: tasks.data.tasks,
        waiting: waiting.data,
        me: userId,
        personName: (id) => names.get(id) ?? null,
        projectNames,
        mail: mail.data.rows,
        include: settings.include,
        minDays: settings.minDays,
        nowMs: hourMs,
      }),
    [tasks.data.tasks, waiting.data, userId, names, projectNames, mail.data.rows, settings, hourMs],
  );
  const rows = useMemo(
    () => keepGotIt(items, got, got.size > 0 ? (held.get(widgetId) ?? NO_HELD) : NO_HELD),
    [items, got, widgetId],
  );

  // A got row whose wait came back (its Undo) takes its place again, open.
  useEffect(() => {
    const present = new Set(items.map((i) => i.key));
    settleUnticked(widgetId, (key) => present.has(key));
  }, [items, widgetId]);
  // The got set went (you left Home): drop the held copies with it.
  useEffect(() => {
    if (got.size === 0) held.delete(widgetId);
  }, [got, widgetId]);

  const actions = useMemo<WaitingOnActions>(() => {
    const store = () => {
      const runtime = getRuntime();
      if (!runtime || !workspaceId) return null;
      const found = findWorkspaceStore(runtime, workspaceId);
      return found ? { runtime, store: found, workspaceId } : null;
    };

    /**
     * Put a task's waits back (Got it's Undo): the same people and words,
     * waiting since they were, so the row keeps its age and its place.
     */
    const restoreTask = (entries: readonly TaskWaitingEntry[]) => async () => {
      const found = store();
      if (!found) throw new Error("No store");
      const { runtime, store: s, workspaceId: ws } = found;
      const now = new Date().toISOString();
      const shown = entries.map((e) => ({ ...e, id: crypto.randomUUID(), updatedAt: now }));
      const write = s.begin(shown.map((insert) => ({ table: "waiting" as const, insert })));
      let rows: TaskWaitingEntry[] | null = null;
      try {
        for (const e of shown) {
          rows = await runtime.tasks.addWaiting({
            workspaceId: ws,
            taskId: e.taskId,
            id: e.id,
            kind: e.kind,
            ref: e.ref,
            label: e.label,
            since: e.since,
          });
        }
        write.settle({ waiting: rows ?? [] });
      } catch (e) {
        // Some came back before one failed: the server's list is the truth.
        if (rows) write.settle({ waiting: rows });
        else write.fail();
        throw e;
      }
    };

    /** Clear a task's waits; resolves to their Undo. */
    const clearTask = async (item: WaitingOnItem) => {
      const found = store();
      if (!found) throw new Error("No store");
      const { runtime, store: s, workspaceId: ws } = found;
      const ids = new Set(item.entryIds);
      const entries = waiting.data.filter((w) => ids.has(w.id));
      const write = s.begin(item.entryIds.map((id) => ({ table: "waiting" as const, remove: id })));
      const removed: string[] = [];
      let rows: TaskWaitingEntry[] = [];
      try {
        for (const id of item.entryIds) {
          rows = await runtime.tasks.removeWaiting({ workspaceId: ws, entryId: id });
          removed.push(id);
        }
        s.forget("waiting", removed);
        write.settle({ waiting: rows });
      } catch (e) {
        // Some went before one failed: those stay gone, the rest come back.
        if (removed.length > 0) {
          s.forget("waiting", removed);
          write.settle({ waiting: rows });
        } else write.fail();
        throw e;
      }
      return restoreTask(entries);
    };

    /** Clear a thread's "Remind me if no reply"; resolves to its Undo. */
    const clearMail = async (item: WaitingOnItem) => {
      const engine = getRuntime()?.email.engine;
      if (!engine?.setFollowUp) throw new Error("No mail engine");
      const due = mail.data.rows.find((m) => m.threadId === item.id)?.dueMs ?? null;
      await engine.setFollowUp(item.id, null);
      return async () => {
        // Back as it was: due when it was due, or a day from now if that's unknown.
        await engine.setFollowUp?.(item.id, due ?? Date.now() + 86_400_000);
      };
    };

    const open = (row: WaitingOnRow) => {
      if (row.item.kind === "task") openEntity("task", row.item.id);
      else openModuleRoute("/email", { thread: row.item.id });
    };

    return {
      gotIt: (row, index) => {
        if (!canWrite) return;
        const { item } = row;
        holdRow(widgetId, item);
        markChecked(widgetId, item.key, index);
        const clear = item.kind === "task" ? clearTask(item) : clearMail(item);
        clear.then(
          (undo) => {
            // Runs once, from the row (pressed again) or the toast, whichever is first.
            let undone = false;
            const runUndo = () => {
              if (undone) return;
              undone = true;
              undo().then(requestDashboardDataRefresh, () => {
                forgetChecked(widgetId, item.key);
                toast.error("Couldn't put that back.");
              });
            };
            keepUndo(widgetId, item.key, runUndo);
            requestDashboardDataRefresh();
            // Pressed again before the clear landed: already undone, no toast.
            if (undone) return;
            toast("Got it", {
              action: {
                label: "Undo",
                onClick: () => {
                  // After leaving Home the row's set is gone: the toast's Undo still works.
                  if (!untick(widgetId, item.key)) runUndo();
                  requestDashboardDataRefresh();
                },
              },
            });
          },
          () => {
            forgetChecked(widgetId, item.key);
            toast.error(
              item.kind === "task" ? "Couldn't clear that wait." : "Couldn't clear that reminder.",
            );
          },
        );
      },
      undo: (row) => {
        if (!canWrite) return;
        if (untick(widgetId, row.item.key)) requestDashboardDataRefresh();
      },
      nudge: open,
      open,
    };
  }, [canWrite, mail.data.rows, waiting.data, widgetId, workspaceId]);

  // On the web there's no mail engine: mail is left out, and the tile says so.
  const desktop = Boolean(getRuntime()?.email.engine);
  const mailShown = settings.include.mail !== false && desktop;
  const source = useMemo(
    () => ({
      ...waitingOnSignals(tasks, waiting, mailShown ? mail : null),
      reload: async () => {
        await Promise.all([tasks.reload(), waiting.reload(), mailShown ? mail.reload() : null]);
      },
    }),
    [tasks, waiting, mail, mailShown],
  );
  const web = settings.include.mail !== false && !desktop;
  return { rows, actions, source, nowMs, web };
}

export function WaitingOnWidget({ widget, size, canWrite }: WidgetComponentProps) {
  const { rows, actions, source, nowMs, web } = useWaitingOn(widget.id, widget.config, canWrite);
  return (
    <SourceGate
      tile={{ name: WAITING_NAME }}
      source={source}
      isEmpty={false}
      empty={{ title: "Nobody owes you anything" }}
      errorTitle="Couldn't load what you're waiting on"
    >
      {(stale) => (
        <WaitingOnView
          rows={rows}
          actions={actions}
          canWrite={canWrite}
          size={size}
          nowMs={nowMs}
          web={web}
          stale={stale}
        />
      )}
    </SourceGate>
  );
}

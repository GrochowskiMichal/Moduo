// HW-10 — W09 Focus (specs/home-widgets.md, studio-group1.js `focusW`): the
// queue's next tasks. Check one off with Undo; it stays struck through in its
// place until you leave Home (H27 a), and unticking it is the Undo. From
// 860 px the next task sits large on the left with Start, which drives the
// shared Focus run. Hover a row for "Focus on this" and Remove. Everything
// goes through the workspace's shared store, so every surface agrees.

import { isOpenTask } from "@contracts/vocabularies";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { toast } from "sonner";

import { focusOn, useFocusTaskState } from "@/features/focus/timer";
import { finishOutsideTasks } from "@/features/tasks/check-off";
import { betweenPositions } from "@/features/tasks/helpers";
import { type FocusRow, focusRows } from "@/features/tasks/home";
import type { TaskQueueEntry } from "@/features/tasks/model";
import { queueEntriesOf } from "@/features/tasks/queue";
import { useFocusPrefs } from "@/lib/focus-prefs";
import { getRuntime } from "@/lib/runtime";
import type { ModuoRuntime } from "@/lib/runtime.types";
import { captureTaskToStore } from "@/lib/sync/capture";
import { findWorkspaceStore } from "@/lib/sync/store";
import { useAuth } from "@/providers/auth-provider";

import {
  requestDashboardDataRefresh,
  useDashboardSource,
} from "../../context/dashboard-data-context";
import { ILL_DETAIL, ILL_LINE } from "../../kit/illustrations";
import { SourceGate } from "../../kit/source-gate";
import { useTileBox } from "../../kit/tile-box";
import type { WidgetComponentProps } from "../../registry/types";
import { openEntity } from "../../widget-nav";
import {
  forgetChecked,
  keepUndo,
  markChecked,
  settleUnticked,
  untick,
  useCheckedRows,
} from "./focus-checked";
import {
  FOCUS_NAME,
  type FocusActions,
  focusEmptyTitle,
  focusIsEmpty,
  FocusView,
} from "./focus-parts";

/** The studio's "tasksDone" drawing: a list, checked. */
export const TASKS_DONE_DRAWING = (
  <>
    <g
      className={ILL_LINE}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="20" y="10" width="44" height="52" rx="4" />
      <path d="M30 24h24M30 34h24M30 44h14" />
    </g>
    <circle
      className={`${ILL_DETAIL} fill-card`}
      cx="66"
      cy="52"
      r="12"
      stroke="currentColor"
      strokeWidth={1.25}
    />
    <path
      className={ILL_DETAIL}
      d="m61 52 3.5 3.5L71 49"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </>
);

export const FOCUS_ERROR_TITLE = "Couldn't load your tasks";

function projectIdsOf(config: Record<string, unknown>): string[] {
  return Array.isArray(config.projectIds)
    ? (config.projectIds as unknown[]).filter((id): id is string => typeof id === "string")
    : [];
}

/**
 * Focus's rows and actions for one widget, from the shared store's sources.
 * The tile and its expanded box both use it, so they share the checked set.
 */
export function useFocusWidget(
  widgetId: string,
  config: Record<string, unknown>,
  canWrite: boolean,
) {
  const taskSource = useDashboardSource("tasks");
  const queueSource = useDashboardSource("taskQueue");
  const workspaceId = useDashboardSource("workspaceId");
  const { userId } = useAuth();
  const focus = useFocusTaskState();
  const { prefs } = useFocusPrefs();
  const checked = useCheckedRows(widgetId);

  const projectIds = useMemo(() => projectIdsOf(config), [config]);
  const tasks = taskSource.data.tasks;
  const buckets = taskSource.data.buckets;
  const queue = queueSource.data;
  const sessionTaskId = focus.active && focus.workspaceId === workspaceId ? focus.taskId : null;
  const rows = useMemo(
    () =>
      focusRows({
        tasks,
        buckets,
        queue,
        userId,
        projectIds,
        sessionTaskId,
        checked,
        now: new Date(),
      }),
    [tasks, buckets, queue, userId, projectIds, sessionTaskId, checked],
  );

  // The newest copy and line-up, for a check-off's Undo that runs later.
  const latest = useRef({ tasks, queue });
  useLayoutEffect(() => {
    latest.current = { tasks, queue };
  });

  // An unticked task the line-up has back, open, takes its line-up place again.
  useEffect(() => {
    const lineup = new Set(queueEntriesOf([...queue], userId).map((e) => e.taskId));
    const open = new Set(tasks.filter(isOpenTask).map((t) => t.id));
    settleUnticked(widgetId, (id) => lineup.has(id) && open.has(id));
  }, [queue, tasks, userId, widgetId]);

  const storeOf = useCallback(() => {
    const runtime = getRuntime();
    if (!runtime || !workspaceId) return null;
    const store = findWorkspaceStore(runtime, workspaceId);
    return store ? { runtime, store, workspaceId } : null;
  }, [workspaceId]);

  const actions = useMemo<FocusActions>(() => {
    const refOf = (row: FocusRow) => ({
      id: row.task.id,
      title: row.task.title,
      bucketName: row.project,
      workspaceId,
    });
    const start = (row: FocusRow) => {
      if (!canWrite) return;
      focusOn(refOf(row), { timer: prefs.timer });
    };
    const lineupOp = (
      optimistic: (mine: TaskQueueEntry[]) => TaskQueueEntry[],
      op: (tasks: ModuoRuntime["tasks"], ws: string) => Promise<TaskQueueEntry[]>,
    ) => {
      const found = storeOf();
      if (!found || !canWrite) return;
      void found.store
        .queueOp(optimistic, () => op(found.runtime.tasks, found.workspaceId))
        .then(() => requestDashboardDataRefresh())
        .catch(() => toast.error("Couldn't update your queue."));
    };
    return {
      check: (row, index) => {
        const found = storeOf();
        if (!found || !canWrite) return;
        const { runtime, store } = found;
        markChecked(widgetId, row.task.id, index);
        void finishOutsideTasks({
          store,
          tasks: runtime.tasks,
          workspaceId: found.workspaceId,
          task: row.task,
          copy: latest.current.tasks,
          lineupBefore: queueEntriesOf(latest.current.queue, userId).map((e) => e.taskId),
          sayLone: true,
        }).then(
          (undo) => {
            keepUndo(widgetId, row.task.id, undo);
            requestDashboardDataRefresh();
          },
          () => {
            forgetChecked(widgetId, row.task.id);
            toast.error("Couldn't complete that task.");
          },
        );
      },
      untick: (row) => {
        if (!canWrite) return;
        if (untick(widgetId, row.task.id)) requestDashboardDataRefresh();
      },
      start,
      focusOnThis: (row) => {
        start(row);
        const id = row.task.id;
        lineupOp(
          (mine) => {
            const own = mine.find((e) => e.taskId === id);
            if (!own) return mine;
            const others = mine.filter((e) => e.taskId !== id);
            // Shown first at once; the server's answer brings its real place.
            const position = betweenPositions(null, others[0]?.position ?? null);
            return [{ ...own, position }, ...others];
          },
          (tasks, ws) => tasks.opQueueReorder({ workspaceId: ws, taskId: id, afterTaskId: null }),
        );
      },
      remove: (row) => {
        const id = row.task.id;
        lineupOp(
          (mine) => mine.filter((e) => e.taskId !== id),
          (tasks, ws) => tasks.opQueueRemove({ workspaceId: ws, taskId: id }),
        );
      },
      open: (row) => openEntity("task", row.task.id),
    };
  }, [canWrite, prefs.timer, storeOf, userId, widgetId, workspaceId]);

  /** The box's "Add a task to your queue": a new Inbox task at the queue's end. */
  const add = useCallback(
    async (title: string): Promise<boolean> => {
      const found = storeOf();
      if (!found || !canWrite) return false;
      let saved: Awaited<ReturnType<typeof captureTaskToStore>>["saved"];
      try {
        // Offline it waits on the device and joins the queue once it's sent.
        ({ saved } = await captureTaskToStore(found.store, { title }, { queue: true }));
      } catch {
        toast.error("Couldn't add that task.");
        return false;
      }
      // The task exists now: a failed queue add never makes the title stay
      // (a second Enter would make a second task).
      if (saved) {
        const taskId = saved.id;
        await found.store
          .queueOp(null, () =>
            found.runtime.tasks.opQueueAdd({ workspaceId: found.workspaceId, taskId, at: "end" }),
          )
          .catch(() => toast.error("Added to your Inbox, but couldn't add it to your queue."));
      }
      requestDashboardDataRefresh();
      return true;
    },
    [canWrite, storeOf],
  );

  const source = useMemo(
    () => ({
      loading: taskSource.loading || queueSource.loading,
      error: taskSource.error || queueSource.error,
      updatedAt: taskSource.updatedAt ?? null,
      reload: taskSource.reload,
    }),
    [taskSource.loading, taskSource.error, taskSource.updatedAt, taskSource.reload, queueSource],
  );

  return { rows, actions, add, source };
}

export function FocusWidget({ widget, size, canWrite }: WidgetComponentProps) {
  const { rows, actions, source } = useFocusWidget(widget.id, widget.config, canWrite);
  const box = useTileBox();
  return (
    <SourceGate
      tile={{ name: FOCUS_NAME }}
      source={source}
      isEmpty={focusIsEmpty(rows, size)}
      empty={{ title: focusEmptyTitle(box.width), illustration: TASKS_DONE_DRAWING }}
      errorTitle={FOCUS_ERROR_TITLE}
    >
      {(stale) => (
        <FocusView rows={rows} actions={actions} canWrite={canWrite} size={size} stale={stale} />
      )}
    </SourceGate>
  );
}

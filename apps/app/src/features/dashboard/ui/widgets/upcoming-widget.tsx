// HW-50 — W48 Upcoming (specs/home-widgets.md, studio-group5.js `upcomingW`):
// your scheduled and due tasks for the next days, grouped by day (Earlier,
// Today, Tomorrow, the weekdays by name, Later), at 2×2, 4×2 and 4×4. The
// days come from `upcomingDays` (Tasks' Upcoming's coverage, order and day
// groups); the drawing is `upcoming-parts.tsx`. Check a task off with Undo:
// it stays struck through in its day until you leave Home (H27 a), and
// unticking it is the Undo. Hover a row for Start (the shared Focus run) and,
// on a work session, Unschedule (with Undo). It follows a page's scope (HW-6):
// the tasks source arrives filtered, and the title row names the scope.

import { isOpenTask } from "@contracts/vocabularies";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { toast } from "sonner";

import { focusOn } from "@/features/focus/timer";
import { finishOutsideTasks } from "@/features/tasks/check-off";
import type { FocusRow } from "@/features/tasks/home";
import { upcomingDays, type UpcomingSpan } from "@/features/tasks/home-upcoming";
import { queueEntriesOf } from "@/features/tasks/queue";
import { teamIdsOf } from "@/features/tasks/teams";
import { useToday } from "@/features/tasks/use-today";
import { patchOf } from "@/features/tasks/write-plan";
import { useFocusPrefs } from "@/lib/focus-prefs";
import { getRuntime } from "@/lib/runtime";
import { findWorkspaceStore } from "@/lib/sync/store";
import { useAuth } from "@/providers/auth-provider";

import {
  requestDashboardDataRefresh,
  useDashboardSource,
} from "../../context/dashboard-data-context";
import { usePageScope } from "../../context/page-scope";
import { SourceGate } from "../../kit/source-gate";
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
import type { FocusActions } from "./focus-parts";
import { TASKS_DONE_DRAWING } from "./focus-widget";
import {
  UPCOMING_EMPTY,
  UPCOMING_ERROR,
  UPCOMING_NAME,
  type UpcomingScope,
  UpcomingScopeLabel,
  UpcomingView,
} from "./upcoming-parts";

/** The days the expanded view names one by one (its 7 or 14 switch, in the tile's config). */
export function upcomingSpanOf(config: Record<string, unknown>): UpcomingSpan {
  return config.days === 14 ? 14 : 7;
}

/**
 * Upcoming's days and actions for one widget, from the shared store's
 * sources. The tile and its expanded box both use it, so they share the
 * checked set.
 */
export function useUpcomingWidget(widgetId: string, canWrite: boolean, span: UpcomingSpan = 7) {
  const taskSource = useDashboardSource("tasks");
  const queueSource = useDashboardSource("taskQueue");
  const workspaceId = useDashboardSource("workspaceId");
  const { userId } = useAuth();
  const { prefs } = useFocusPrefs();
  const checked = useCheckedRows(widgetId);
  // The day key: the days re-group at midnight.
  const today = useToday();

  const { tasks, buckets, teamMembers } = taskSource.data;
  const queue = queueSource.data;
  const days = useMemo(
    () =>
      upcomingDays({
        tasks,
        buckets,
        coverage: { me: userId, myTeams: teamIdsOf(teamMembers ?? [], userId) },
        now: new Date(),
        checked,
        span,
      }),
    // `today` re-reads the days past midnight.
    [tasks, buckets, teamMembers, userId, checked, span, today],
  );

  // The newest copy and line-up, for a check-off's Undo that runs later.
  const latest = useRef({ tasks, queue });
  useLayoutEffect(() => {
    latest.current = { tasks, queue };
  });

  // An unticked task that's open again is a plain row again.
  useEffect(() => {
    const open = new Set(tasks.filter(isOpenTask).map((t) => t.id));
    settleUnticked(widgetId, (id) => open.has(id));
  }, [tasks, widgetId]);

  const storeOf = useCallback(() => {
    const runtime = getRuntime();
    if (!runtime || !workspaceId) return null;
    const store = findWorkspaceStore(runtime, workspaceId);
    return store ? { runtime, store, workspaceId } : null;
  }, [workspaceId]);

  const actions = useMemo<FocusActions>(() => {
    const start = (row: FocusRow) => {
      if (!canWrite) return;
      focusOn(
        { id: row.task.id, title: row.task.title, bucketName: row.project, workspaceId },
        { timer: prefs.timer },
      );
    };
    /** Put a task's work session at `scheduledAt` (null: none); true once the server has it. */
    const setSession = async (id: string, scheduledAt: string | null): Promise<boolean> => {
      const found = storeOf();
      if (!found) return false;
      const { runtime, store, workspaceId: ws } = found;
      const write = store.begin([patchOf(id, { scheduledAt })]);
      try {
        const saved = scheduledAt
          ? await runtime.tasks.opReschedule({ workspaceId: ws, taskId: id, scheduledAt })
          : await runtime.tasks.opUnschedule({ workspaceId: ws, taskId: id });
        write.settle({ tasks: [saved] });
        return true;
      } catch {
        write.fail();
        return false;
      } finally {
        requestDashboardDataRefresh();
      }
    };
    const unschedule = (row: FocusRow) => {
      const was = row.task.scheduledAt;
      if (!canWrite || !was) return;
      const id = row.task.id;
      void setSession(id, null).then((ok) => {
        if (!ok) {
          toast.error("Couldn't unschedule that task.");
          return;
        }
        toast("Unscheduled", {
          action: {
            label: "Undo",
            onClick: () => {
              void setSession(id, was).then((back) => {
                if (!back) toast.error("Couldn't put that back.");
              });
            },
          },
        });
      });
    };
    return {
      check: (row, index) => {
        const found = storeOf();
        if (!found || !canWrite) return;
        markChecked(widgetId, row.task.id, index);
        void finishOutsideTasks({
          store: found.store,
          tasks: found.runtime.tasks,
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
      // Hover's two: Start, and Unschedule (a task on a work session).
      focusOnThis: start,
      remove: unschedule,
      open: (row) => openEntity("task", row.task.id),
    };
  }, [canWrite, prefs.timer, storeOf, userId, widgetId, workspaceId]);

  const source = useMemo(
    () => ({
      loading: taskSource.loading,
      error: taskSource.error,
      updatedAt: taskSource.updatedAt ?? null,
      reload: taskSource.reload,
    }),
    [taskSource.loading, taskSource.error, taskSource.updatedAt, taskSource.reload],
  );

  return { days, actions, source };
}

/** What the title row says on a scoped page (HW-6), and whether rows drop their project. */
export function useUpcomingScope(): UpcomingScope | null {
  const { scope } = usePageScope();
  const buckets = useDashboardSource("tasks").data.buckets;
  return useMemo(() => {
    if (!scope) return null;
    const project = scope.kind === "project";
    const bucket = project ? buckets.find((b) => b.id === scope.id) : undefined;
    const label = scope.label?.trim() || bucket?.name || "";
    if (!label) return null;
    return { label, color: bucket?.color ?? null, project };
  }, [scope, buckets]);
}

export function UpcomingWidget({ widget, canWrite }: WidgetComponentProps) {
  const { days, actions, source } = useUpcomingWidget(widget.id, canWrite);
  const scope = useUpcomingScope();
  return (
    <SourceGate
      tile={{
        name: UPCOMING_NAME,
        right: scope ? <UpcomingScopeLabel scope={scope} /> : undefined,
      }}
      source={source}
      isEmpty={days.length === 0}
      empty={{ title: UPCOMING_EMPTY, illustration: TASKS_DONE_DRAWING }}
      errorTitle={UPCOMING_ERROR}
    >
      {(stale) => (
        <UpcomingView
          days={days}
          actions={actions}
          canWrite={canWrite}
          stale={stale}
          scope={scope}
        />
      )}
    </SourceGate>
  );
}

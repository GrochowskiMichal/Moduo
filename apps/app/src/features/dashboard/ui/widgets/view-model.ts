// HW-15 — W37 View's model: what one View tile shows, from its source in its
// config and the data context. The tile, its expanded box and its settings
// all read it. A Tasks list checks off in place (H27 a, through the shared
// store); a Chat channel's rows open the message in Chat.

import { isOpenTask } from "@contracts/vocabularies";
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { toast } from "sonner";

import { channelLabel, type ChatViewRow, chatViewRows } from "@/features/chat/home/view";
import { dateChipLabel } from "@/features/spine/references/ui/date-chip";
import { finishOutsideTasks } from "@/features/tasks/check-off";
import type { FocusRow } from "@/features/tasks/home";
import { type ViewTaskList, viewTaskRows, type ViewTasksSource } from "@/features/tasks/home-view";
import { queueEntriesOf } from "@/features/tasks/queue";
import { useToday } from "@/features/tasks/use-today";
import { WorkspaceContext } from "@/features/workspaces/workspace-context";
import { getRuntime } from "@/lib/runtime";
import { findWorkspaceStore } from "@/lib/sync/store";
import { useAuth } from "@/providers/auth-provider";

import {
  requestDashboardDataRefresh,
  useDashboardSource,
} from "../../context/dashboard-data-context";
import type { WidgetInstance } from "../../engine/types";
import { readViewSource, type ViewFace, viewFaceOf } from "../../view-source";
import { openEntity, openModuleRoute } from "../../widget-nav";
import {
  forgetChecked,
  keepUndo,
  markChecked,
  settleUnticked,
  untick,
  useCheckedRows,
} from "./focus-checked";
import type { FocusActions } from "./focus-parts";

export const VIEW_NAME = "View";

/** The parts of a source the kit's gate reads. */
export interface ViewSignals {
  loading: boolean;
  error: boolean;
  updatedAt: number | null;
  reload: () => Promise<void>;
}

export type ViewModel =
  | { kind: "unset" }
  /** A source a newer client saved: kept, never written over. */
  | { kind: "unknown" }
  | { kind: "noAccess"; module: string }
  /** Its saved view, project or channel is gone (deleted, archived, left). */
  | { kind: "gone"; module: string }
  | {
      kind: "tasks";
      name: string;
      face: ViewFace;
      rows: readonly FocusRow[];
      actions: FocusActions;
      /** Check-off allowed: edit on Tasks and on Home. */
      canCheck: boolean;
      signals: ViewSignals;
    }
  | {
      kind: "chat";
      name: string;
      channelId: string;
      rows: readonly ChatViewRow[];
      signals: ViewSignals;
    };

const noop = () => {};

/** One View tile's model (the tile and its box share the checked set by widget id). */
export function useViewModel(widget: WidgetInstance, canWrite: boolean): ViewModel {
  const read = useMemo(() => readViewSource(widget.config), [widget.config]);
  const source = read.state === "known" ? read.source : null;
  const tasksSource = source && source.kind !== "chat-channel" ? source : null;
  const channelId = source?.kind === "chat-channel" ? source.channelId : null;
  const ws = useContext(WorkspaceContext);
  const tasksAccess = ws?.modulePermissions.tasks ?? "edit";
  const canCheck = canWrite && (tasksAccess === "edit" || tasksAccess === "admin");
  const tasks = useViewTasks(widget.id, tasksSource, canCheck);
  const chat = useViewChat(channelId, ws?.anwEnabled ?? false);

  if (read.state === "unset") return { kind: "unset" };
  if (read.state === "unknown") return { kind: "unknown" };
  if (tasksSource) {
    if (tasksAccess === "none") return { kind: "noAccess", module: "Tasks" };
    return tasksModel(tasks, viewFaceOf(widget.config, tasksSource, widget.size), canCheck);
  }
  return chatModel(chat, channelId, ws?.modulePermissions.chat ?? "edit");
}

function chatModel(
  chat: ReturnType<typeof useViewChat>,
  channelId: string | null,
  access: string,
): ViewModel {
  // No Chat access hides every channel (RLS), so say so rather than "gone".
  if (access === "none") return { kind: "noAccess", module: "Chat" };
  if (chat.gone || !channelId) return { kind: "gone", module: "Chat" };
  return { kind: "chat", name: chat.name, channelId, rows: chat.rows, signals: chat.signals };
}

function tasksModel(
  tasks: ReturnType<typeof useViewTasks>,
  face: ViewFace,
  canCheck: boolean,
): ViewModel {
  if (tasks.gone || !tasks.list) {
    return tasks.gone
      ? { kind: "gone", module: "Tasks" }
      : {
          kind: "tasks",
          name: VIEW_NAME,
          face,
          rows: [],
          actions: tasks.actions,
          canCheck,
          signals: tasks.signals,
        };
  }
  return {
    kind: "tasks",
    name: tasks.list.name,
    face,
    rows: tasks.list.rows,
    actions: tasks.actions,
    canCheck,
    signals: tasks.signals,
  };
}

function useViewTasks(widgetId: string, source: ViewTasksSource | null, canCheck: boolean) {
  const taskSource = useDashboardSource("tasks");
  const queueSource = useDashboardSource("taskQueue");
  const waitingSource = useDashboardSource("taskWaiting");
  const viewsSource = useDashboardSource("taskViews");
  const files = useDashboardSource("taskFiles");
  const workspaceId = useDashboardSource("workspaceId");
  const { userId } = useAuth();
  const checked = useCheckedRows(widgetId);
  const today = useToday();

  const bundle = taskSource.data;
  const queue = queueSource.data;
  const list: ViewTaskList | null = useMemo(
    () =>
      source
        ? viewTaskRows({
            source,
            bundle,
            views: viewsSource.data,
            queue,
            waiting: waitingSource.data,
            files,
            userId,
            now: new Date(),
            checked,
          })
        : null,
    // `today` re-reads the dates (Upcoming, due filters, late labels) past midnight.
    [source, bundle, viewsSource.data, queue, waitingSource.data, files, userId, checked, today],
  );
  const loaded = !taskSource.loading && !taskSource.error;
  const gone = source !== null && loaded && list === null;

  // The newest copy and line-up, for a check-off's Undo that runs later.
  const latest = useRef({ tasks: bundle.tasks, queue });
  useLayoutEffect(() => {
    latest.current = { tasks: bundle.tasks, queue };
  });

  // An unticked task that's open again takes the list's place for it again.
  useEffect(() => {
    const open = new Set(bundle.tasks.filter(isOpenTask).map((t) => t.id));
    settleUnticked(widgetId, (id) => open.has(id));
  }, [bundle.tasks, widgetId]);

  const storeOf = useCallback(() => {
    const runtime = getRuntime();
    if (!runtime || !workspaceId) return null;
    const store = findWorkspaceStore(runtime, workspaceId);
    return store ? { runtime, store, workspaceId } : null;
  }, [workspaceId]);

  const actions = useMemo<FocusActions>(
    () => ({
      check: (row, index) => {
        const found = storeOf();
        if (!found || !canCheck) return;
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
        if (!canCheck) return;
        if (untick(widgetId, row.task.id)) requestDashboardDataRefresh();
      },
      // A View has no queue controls: Start, Focus on this and Remove are Focus's.
      start: noop,
      focusOnThis: noop,
      remove: noop,
      open: (row) => openEntity("task", row.task.id),
    }),
    [canCheck, storeOf, userId, widgetId],
  );

  const signals = useMemo<ViewSignals>(
    () => ({
      loading: taskSource.loading,
      error: taskSource.error,
      updatedAt: taskSource.updatedAt ?? null,
      reload: taskSource.reload,
    }),
    [taskSource.loading, taskSource.error, taskSource.updatedAt, taskSource.reload],
  );
  return { list, gone, actions, signals };
}

function useViewChat(channelId: string | null, anwOn: boolean) {
  const channelsSource = useDashboardSource("viewChannels");
  const chatSource = useDashboardSource("viewChat");
  const channel = channelId ? channelsSource.data.find((c) => c.id === channelId) : undefined;
  const channelsIn = channelsSource.updatedAt != null && !channelsSource.loading;
  const gone =
    channelId !== null &&
    channelsIn &&
    (!channel || channel.archivedAt !== null || (channel.anwRoom === true && !anwOn));
  const { messages, people, failed } = chatSource.data;
  // Its read failed this time: an error, never "gone". Not read yet (just picked): loading.
  const failedHere = channelId !== null && failed.includes(channelId);
  const pending = channelId !== null && !failedHere && !(channelId in messages);
  const rows = useMemo(
    () =>
      channelId
        ? chatViewRows({ messages: messages[channelId] ?? [], people, dayOf: dateChipLabel })
        : [],
    [channelId, messages, people],
  );
  const reloadChannels = channelsSource.reload;
  const reloadChat = chatSource.reload;
  const signals = useMemo<ViewSignals>(
    () => ({
      loading: channelsSource.loading || chatSource.loading || pending,
      error: channelsSource.error || chatSource.error || failedHere,
      // This channel has no good read yet: the first-load states, not "empty".
      updatedAt: pending || failedHere ? null : (chatSource.updatedAt ?? null),
      reload: async () => {
        await Promise.all([reloadChannels(), reloadChat()]);
      },
    }),
    [
      channelsSource.loading,
      channelsSource.error,
      chatSource.loading,
      chatSource.error,
      pending,
      failedHere,
      chatSource.updatedAt,
      reloadChannels,
      reloadChat,
    ],
  );
  return { gone, name: channelLabel(channel) ?? "Chat", rows, signals };
}

/** Open a message in Chat, at its place in the stream. */
export function openChatMessage(row: ChatViewRow): void {
  openModuleRoute("/chat", { c: row.channelId, m: row.id });
}

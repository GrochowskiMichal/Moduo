/**
 * Task lines ride along in the refreshed shell (NO-5, unchanged behaviour):
 * the Tasks module loads so lines render live rows, `/task` searches real
 * tasks, and the transient Task panel edits without leaving /notes. Lifted
 * from the classic page. Reads the Tasks context: `NotesShell` mounts the
 * `<TasksProvider>` (A4).
 */

import { useEffect, useRef, useState } from "react";

import type { ModuoRuntime } from "../../../lib/runtime.types";
import { onLifecycle } from "../../../lib/sync/conductor/lifecycle";
import { useTaskCommands } from "../../tasks/tasks-context";
import { useNotesTaskBridge } from "../hooks/use-notes-task-bridge";

export function useShellTasks(input: {
  runtime: ModuoRuntime | null;
  workspaceId: string | null;
  noteId: string | null;
  noteLabel: string;
  /** Open the right panel (a task opened from a line shows there). */
  onShowPanel?: () => void;
}) {
  const { runtime, workspaceId, noteId, noteLabel } = input;
  const { load: reloadTasks, deleteTask } = useTaskCommands();

  // The Task panel variant: a task line's meta opens it; switching notes closes it.
  const [taskDetailId, setTaskDetailId] = useState<string | null>(null);
  useEffect(() => {
    setTaskDetailId(null);
  }, [noteId]);

  // "Reflects on refresh/refocus": re-pull the tasks bundle when the window
  // regains focus, at most every 5 s.
  const lastFocusReload = useRef(0);
  useEffect(
    () =>
      onLifecycle((event) => {
        if (event !== "focus") return;
        const now = Date.now();
        if (now - lastFocusReload.current < 5000) return;
        lastFocusReload.current = now;
        void reloadTasks();
      }),
    [reloadTasks],
  );

  const taskBridge = useNotesTaskBridge({
    runtime,
    workspaceId,
    noteId,
    noteLabel,
    // Opening a task shows it: the panel starts closed, and a click that only
    // set the id did nothing you could see.
    onOpenTaskDetail: (taskId: string) => {
      setTaskDetailId(taskId);
      input.onShowPanel?.();
    },
  });

  return { deleteTask, taskBridge, taskDetailId, setTaskDetailId };
}

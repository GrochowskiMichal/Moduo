// This computer's copy of Tasks, as the bar's Search reads it (SN-3, MOD-144): a task's ID
// finds it at once, every task row says its ID, and the Tasks lens filters by its facts.

import type { SearchAllRow } from "@contracts/search";
import { taskCategoryOf } from "@contracts/vocabularies";
import { useMemo } from "react";

import type { TasksModuleBundle } from "../../../../features/tasks/model";
import { taskIdForHandle } from "../../../../features/tasks/search";
import type { WorkspaceMember } from "../../../../features/workspaces/types";
import { taskHandle } from "../../../../lib/task-handle";
import type { BarModuleId } from "../scope";
import type { TaskFacts } from "./lens";

export type TaskChoices = {
  projects: Array<{ id: string; name: string }>;
  members: Array<{ id: string; name: string }>;
};

const NO_CHOICES: TaskChoices = { projects: [], members: [] };

function allTasks(bundle: TasksModuleBundle) {
  return [...bundle.tasks, ...(bundle.archivedTasks ?? [])];
}

/** The task a typed ID names ("MOD-99"), as the first row (Home and Tasks only). */
export function leadRow(
  bundle: TasksModuleBundle | null,
  taskKey: string | null,
  query: string,
  scope: BarModuleId,
): SearchAllRow | null {
  if (!query || !taskKey || !bundle || (scope !== "home" && scope !== "tasks")) return null;
  const tasks = allTasks(bundle);
  const id = taskIdForHandle(query, tasks, taskKey);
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
    archived: (bundle.archivedTasks ?? []).some((t) => t.id === task.id),
    score: 1,
    type_total: 1,
    top: true,
  };
}

function factsOf(bundle: TasksModuleBundle): Map<string, TaskFacts> {
  const out = new Map<string, TaskFacts>();
  for (const t of allTasks(bundle)) {
    out.set(t.id, {
      category: taskCategoryOf(t),
      assigneeId: t.assigneeId,
      projectId: t.bucketId,
      dueOn: t.dueOn ?? t.dueDate?.slice(0, 10) ?? null,
    });
  }
  return out;
}

function choicesOf(bundle: TasksModuleBundle, members: readonly WorkspaceMember[]): TaskChoices {
  return {
    projects: bundle.buckets
      .filter((b) => !(b as { archivedAt?: string | null }).archivedAt)
      .map((b) => ({ id: b.id, name: b.name })),
    members: members
      .filter((m) => m.isActive && !m.removedAt)
      .map((m) => ({ id: m.userId, name: m.displayName || "Member" })),
  };
}

function idsOf(bundle: TasksModuleBundle, taskKey: string): Map<string, string> | null {
  const out = new Map<string, string>();
  for (const task of allTasks(bundle)) {
    const handle = taskHandle(taskKey, task.number);
    if (handle) out.set(task.id, handle);
  }
  return out.size > 0 ? out : null;
}

export function useTaskCopy(args: {
  bundle: TasksModuleBundle | null;
  taskKey: string | null;
  query: string;
  scope: BarModuleId;
  members: readonly WorkspaceMember[];
}) {
  const { bundle, taskKey, query, scope, members } = args;
  const inTasks = scope === "tasks" && bundle !== null;
  const lead = useMemo(
    () => leadRow(bundle, taskKey, query, scope),
    [bundle, taskKey, query, scope],
  );
  const facts = useMemo(
    () => (inTasks && bundle ? factsOf(bundle) : new Map<string, TaskFacts>()),
    [bundle, inTasks],
  );
  const taskChoices = useMemo(
    () => (inTasks && bundle ? choicesOf(bundle, members) : NO_CHOICES),
    [bundle, inTasks, members],
  );
  const taskIds = useMemo(
    () => (bundle && taskKey ? idsOf(bundle, taskKey) : null),
    [bundle, taskKey],
  );
  return { lead, facts, taskChoices, taskIds };
}

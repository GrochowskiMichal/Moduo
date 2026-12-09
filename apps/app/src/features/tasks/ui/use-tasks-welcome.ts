// Tasks' welcome (TV-U17, tasks-v3 §16, REPLAN 34), on the first-visit modal
// (AO-10, call 31a): when it opens by itself, what it seeds, and what the role
// answered in onboarding (O3, AO-5, call 12a) does. The pure rules are in
// ../onboarding.ts and features/first-visit/; the dialog is
// tasks-welcome-dialog.tsx.
//
// - It opens by itself once per person (synced preferences), only when Tasks
//   is opened from its tab or ⌘ number, after their preferences and the
//   workspace's tasks have been read, so a new device never flashes it.
//   Someone who already made tasks here never sees it.
// - The workspace's owner, in a workspace with nothing in it, gets the three
//   teaching tasks in their Inbox (once per workspace).
// - The role from onboarding opens its first view (unless a link chose the
//   place) and adds its starter template, only into a workspace the person
//   owns. Someone who already made tasks still gets the starter, in place.
// - The sidebar's ⋯ and Help → "Show me around" reopen the highlights.

import type { TasksRole } from "@contracts/vocabularies";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import {
  currentPreferences,
  type TasksOnboardingPrefs,
  updatePreferences,
  usePreferencesValue,
} from "../../../lib/preferences";
import type { ModuoRuntime } from "../../../lib/runtime.types";
import { formatShortcut, SHORTCUTS } from "../../../lib/shortcuts";
import { type FirstVisitState, useFirstVisit } from "../../first-visit/use-first-visit";
import {
  firstViewFor,
  ROLE_DEFAULTS,
  shouldSeedWorkspace,
  teachingTaskTitles,
} from "../onboarding";
import {
  useTaskCommands,
  useTasksSelector,
  useTasksStatus,
  useTasksUserId,
} from "../tasks-context";
import { refreshTemplates } from "../templates/templates-store";

function patchOnboarding(patch: Partial<TasksOnboardingPrefs>): void {
  const now = currentPreferences().tasksOnboarding;
  updatePreferences({ tasksOnboarding: { ...now, ...patch } });
}

export type TasksWelcome = {
  /** Tasks' first-visit modal: the highlights. */
  visit: FirstVisitState;
  /** Reopen the highlights (the sidebar's ⋯ → Show me around). */
  reopen: () => void;
};

export function useTasksWelcome({
  runtime,
  workspaceId,
  isOwner,
  onFirstView,
  holdFirstView = false,
}: {
  runtime: ModuoRuntime | null;
  workspaceId: string;
  /** The person owns this workspace (they made it). */
  isOwner: boolean;
  /** Open a role's first view: a sidebar place, as its Board when `board`. */
  onFirstView: (view: { selection: string; board: boolean }) => void;
  /** The page opened on a link (a task or a place): the role never moves it. */
  holdFirstView?: boolean;
}): TasksWelcome {
  const userId = useTasksUserId();
  const { createTask } = useTaskCommands();
  const { canEdit, reachedServer, restLoaded } = useTasksStatus();
  const tasks = useTasksSelector((d) => d.liveTasks);
  const buckets = useTasksSelector((d) => d.buckets);
  const inbox = useTasksSelector((d) => d.inbox);
  const archivedTasks = useTasksSelector((d) => d.archivedTasks);
  const archivedBuckets = useTasksSelector((d) => d.archivedBuckets);
  // Async steps read the module as it is by then, not as it was.
  const latestRef = useRef({ buckets, canEdit, isOwner, holdFirstView });
  const firstViewRef = useRef(onFirstView);
  const workspaceRef = useRef(workspaceId);
  useEffect(() => {
    latestRef.current = { buckets, canEdit, isOwner, holdFirstView };
    firstViewRef.current = onFirstView;
    workspaceRef.current = workspaceId;
  });

  // The role answered in onboarding (O3): its first view unless `move` is
  // off, and its starter template, once, when the first visit is decided.
  const applyRole = useCallback(
    (move: boolean) => {
      const role: TasksRole | null = currentPreferences().tasksOnboarding.role;
      if (!role) return;
      const a = latestRef.current;
      if (move && !a.holdFirstView) {
        firstViewRef.current(
          firstViewFor(
            role,
            a.buckets.map((b) => b.id),
          ),
        );
      }
      const starter = ROLE_DEFAULTS[role].starter;
      const create = runtime?.tasks.createStarterTemplate;
      // Only into a workspace the person owns: never into a shared one they
      // joined, where nobody asked for it.
      if (!starter || !a.canEdit || !a.isOwner || !create) return;
      void create({ workspaceId, id: crypto.randomUUID(), starter }).then(
        (template) => {
          // Where the starter went, since the highlights don't say.
          toast(`${template.name} is in your templates`, {
            description: "The sidebar’s ⋯, then New project from template…",
          });
          void refreshTemplates(runtime, workspaceId);
        },
        // A default, not something they asked for: no error toast.
        () => undefined,
      );
    },
    [runtime, workspaceId],
  );

  const tasksReady = reachedServer && restLoaded;
  const hasOwnTasks = useMemo(
    () => !!userId && tasks.some((t) => t.creatorId === userId),
    [tasks, userId],
  );

  // It opened by itself on this page: the moment a new person's empty
  // workspace gets its teaching tasks.
  const [firstShow, setFirstShow] = useState(false);
  const onboardingPrefs = usePreferencesValue().tasksOnboarding;
  // Once per person, from the tab or ⌘ number (AO-10); seen the moment it
  // shows, so a reload mid-way doesn't bring it back.
  const visit = useFirstVisit("tasks", {
    userId: userId ?? null,
    moduleReady: tasksReady,
    experienced: hasOwnTasks,
    onFirstShow: () => {
      setFirstShow(true);
      applyRole(true);
    },
    // Someone who already made a task (captured from Home, say) keeps the
    // place they're on, but their role's starter still lands.
    onSkip: () => applyRole(false),
  });

  // The three teaching tasks, into the owner's Inbox of an empty workspace,
  // once its Inbox exists (a new workspace's is made on its first open).
  const inboxId = inbox?.id ?? null;
  const seedingRef = useRef(false);
  const seedNow =
    firstShow &&
    !!inboxId &&
    shouldSeedWorkspace({
      isOwner,
      canEdit,
      tasksReady,
      seededAlready: !!onboardingPrefs.seeded[workspaceId],
      // An archived project (and its tasks) means the workspace isn't new.
      taskCount: tasks.length + (archivedTasks?.length ?? 0),
      projectCount: buckets.length + (archivedBuckets?.length ?? 0),
    });
  useEffect(() => {
    if (!seedNow || !inboxId || seedingRef.current) return;
    seedingRef.current = true;
    // Stamped first: a second device or a reload never seeds again.
    const seeded = currentPreferences().tasksOnboarding.seeded;
    patchOnboarding({ seeded: { ...seeded, [workspaceId]: new Date().toISOString() } });
    const capture = SHORTCUTS.find((s) => s.id === "capture");
    const titles = teachingTaskTitles(capture ? formatShortcut(capture) : "⌘⇧K");
    // The workspace they're for, taken once: a switch mid-way stops here
    // rather than sending the rest to the workspace switched to.
    const seededFor = workspaceId;
    void (async () => {
      for (const title of titles) {
        if (workspaceRef.current !== seededFor) return;
        // One after another, each from the module as it is after the last
        // (positions follow the copy), so they land in this order.
        await createTask({ bucketId: inboxId, title });
      }
    })();
  }, [seedNow, inboxId, workspaceId, createTask]);

  return { visit, reopen: visit.reopen };
}

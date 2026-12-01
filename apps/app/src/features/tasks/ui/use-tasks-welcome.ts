// Tasks' welcome and the role question (TV-U17, tasks-v3 §16, REPLAN 34): when
// it opens by itself, what it seeds, and what a role answer does. The pure
// rules are in ../onboarding.ts; the dialog is tasks-welcome-dialog.tsx.
//
// - It opens by itself once per person (synced preferences), after their
//   preferences and the workspace's tasks have been read, so a new device
//   never flashes it. Someone who already made tasks here never sees it.
// - The role question comes first, once per person; then the basics.
// - The workspace's owner, in a workspace with nothing in it, gets the three
//   teaching tasks in their Inbox (once per workspace).
// - A role answer opens its first view, sets the row preset (Display), and
//   adds its starter template.
// - The sidebar's ⋯ and Help → "What's in Tasks" reopen it at the basics.

import type { TasksRole } from "@contracts/vocabularies";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  currentPreferences,
  type TasksOnboardingPrefs,
  updatePreferences,
  usePreferencesReady,
  usePreferencesValue,
} from "../../../lib/preferences";
import type { ModuoRuntime } from "../../../lib/runtime.types";
import { formatShortcut, SHORTCUTS } from "../../../lib/shortcuts";
import {
  firstViewFor,
  ROLE_DEFAULTS,
  shouldSeedWorkspace,
  teachingTaskTitles,
  welcomeDecision,
} from "../onboarding";
import {
  useTaskCommands,
  useTasksSelector,
  useTasksStatus,
  useTasksUserId,
} from "../tasks-context";
import { refreshTemplates } from "../templates/templates-store";
import { consumeTasksWelcomeRequest, TASKS_WELCOME_REQUEST_EVENT } from "../welcome-request";

/** The dialog's pages: the basics, then up to three steps. */
export type WelcomeStep = "basics" | 1 | 2 | 3;

function patchOnboarding(patch: Partial<TasksOnboardingPrefs>): void {
  const now = currentPreferences().tasksOnboarding;
  updatePreferences({ tasksOnboarding: { ...now, ...patch } });
}

export type TasksWelcome = {
  open: boolean;
  step: WelcomeStep;
  setStep: (step: WelcomeStep) => void;
  close: () => void;
  /** The starter template the role added ("Client onboarding"), to say where it is. */
  starterName: string | null;
  /** Reopen at the basics (the sidebar's ⋯ → What's in Tasks). */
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
  const prefsReady = usePreferencesReady(userId);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<WelcomeStep>("basics");
  const [starterName, setStarterName] = useState<string | null>(null);

  // Async steps read the module as it is by then, not as it was.
  const latestRef = useRef({ buckets, canEdit, isOwner });
  const firstViewRef = useRef(onFirstView);
  const workspaceRef = useRef(workspaceId);
  useEffect(() => {
    latestRef.current = { buckets, canEdit, isOwner };
    firstViewRef.current = onFirstView;
    workspaceRef.current = workspaceId;
  });

  // The role answered in onboarding (O3): its starter template, and its
  // first view unless `move` is off, once, when the welcome first decides.
  // Read through a ref so the decision effect never re-runs for it.
  const applyRole = useCallback(
    (role: TasksRole | null, move: boolean) => {
      if (!role) return;
      const a = latestRef.current;
      if (move) {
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
          setStarterName(template.name);
          void refreshTemplates(runtime, workspaceId);
        },
        // A default, not something they asked for: no error toast.
        () => undefined,
      );
    },
    [runtime, workspaceId],
  );
  const applyRoleRef = useRef(applyRole);
  const holdFirstViewRef = useRef(holdFirstView);
  useEffect(() => {
    applyRoleRef.current = applyRole;
    holdFirstViewRef.current = holdFirstView;
  });

  const tasksReady = reachedServer && restLoaded;
  const hasOwnTasks = useMemo(
    () => !!userId && tasks.some((t) => t.creatorId === userId),
    [tasks, userId],
  );

  // Opens by itself once per person; decided once per page and person.
  const decidedRef = useRef<string | null>(null);
  // It opened by itself on this page: the moment a new person's empty
  // workspace gets its teaching tasks.
  const [firstShow, setFirstShow] = useState(false);
  const onboardingPrefs = usePreferencesValue().tasksOnboarding;
  const welcomeSeen = !!onboardingPrefs.welcomeSeenAt;
  useEffect(() => {
    if (!userId || decidedRef.current === userId) return;
    const decision = welcomeDecision({ prefsReady, tasksReady, welcomeSeen, hasOwnTasks });
    if (decision === "wait") return;
    decidedRef.current = userId;
    if (decision === "none") return;
    // Shown once, so "seen" the moment it shows (a reload mid-way doesn't
    // bring it back; the ⋯ and Help reopen it).
    patchOnboarding({ welcomeSeenAt: new Date().toISOString() });
    const role = currentPreferences().tasksOnboarding.role;
    // Someone who already made a task (captured from Home, say) keeps the
    // place they're on, but their role's starter still lands.
    if (decision === "skip-experienced") {
      applyRoleRef.current(role, false);
      return;
    }
    setStep("basics");
    setOpen(true);
    setFirstShow(true);
    // A first open already lands on the role's place (`resolveEntryPlace`);
    // this adds its Board, unless a link chose the place.
    applyRoleRef.current(role, !holdFirstViewRef.current);
  }, [userId, prefsReady, tasksReady, welcomeSeen, hasOwnTasks]);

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

  const reopen = useCallback(() => {
    setStarterName(null);
    setStep("basics");
    setOpen(true);
  }, []);

  // Help → "What's in Tasks", from this page or another.
  useEffect(() => {
    if (consumeTasksWelcomeRequest()) reopen();
    const onRequest = () => {
      consumeTasksWelcomeRequest();
      reopen();
    };
    window.addEventListener(TASKS_WELCOME_REQUEST_EVENT, onRequest);
    return () => window.removeEventListener(TASKS_WELCOME_REQUEST_EVENT, onRequest);
  }, [reopen]);

  const close = useCallback(() => setOpen(false), []);

  return { open, step, setStep, close, starterName, reopen };
}

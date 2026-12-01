// Mail v4's web page on /email (MV4-13, AC66): with the flag on and no mail engine, the
// linked conversations from the runtime (the person's refs and their links, read as
// today's web view reads them, with contacts too) and their tasks from Tasks. In the
// lab (`moduo:mail:engine` = fixture with the `web` scenario) the frame's three stand in.
// With the flag off, `/email` on the web is today's view (email-web-view.tsx).

import { taskCategoryOf } from "@contracts/vocabularies";
import { useCallback, useEffect, useMemo, useState } from "react";

import type { EmailThreadRef } from "../../../lib/runtime.types";
import { useAuth } from "../../../providers/auth-provider";
import { useWorkspace } from "../../../providers/workspace-provider";
import { openEntity } from "../../dashboard/widget-nav";
import { TasksProvider, useTaskCommands, useTasksSelector } from "../../tasks/tasks-context";
import { mailEngineMode, mailFixtureScenario } from "../engine/behavior";
import { useEmailTissue } from "../hooks/use-email-tissue";
import { taskDetailFrom } from "../panels/panel-wiring";
import type { V4WebWorld } from "../testing/v4-web-world";
import { OPEN_TYPE } from "../ui/email-web-view";
import { useEmailThreadDeepLink } from "../ui/use-email-thread-deep-link";
import { useWebThreadLinks, type WebLinkedEntity } from "../ui/use-web-thread-links";
import { MailV4Web, type WebMailSource } from "./web-page";

/** What the web page lists links to (§15: tasks, notes and contacts; events as today). */
const V4_WEB_KINDS: ReadonlySet<string> = new Set(["task", "note", "calendar_event", "contact"]);

type DeepLink = { urlThreadId?: string | null; onConsumeThreadDeepLink?: () => void };

/** The lab's web world is on: the fixture engine with the `web` scenario. */
export function mailWebLab(): boolean {
  return mailEngineMode() === "fixture" && mailFixtureScenario().includes("web");
}

const open = (e: WebLinkedEntity) => openEntity(OPEN_TYPE[e.kind], e.id);

/** Who a task's assignee is: you, or a teammate by their workspace name (P17), as the
 *  Mac's side panel names them. */
export function webTaskPeople(
  members: readonly { userId: string; displayName: string | null }[] | undefined,
  selfId: string | null,
) {
  const names = new Map((members ?? []).map((m) => [m.userId, m.displayName?.trim() || null]));
  return { selfId, nameOf: (id: string) => names.get(id) ?? null };
}

function Page({
  source,
  nowMs = Date.now(),
  ...link
}: DeepLink & { source: WebMailSource; nowMs?: number }) {
  const highlighted = useEmailThreadDeepLink({
    urlThreadId: link.urlThreadId ?? null,
    onConsumeThreadDeepLink: link.onConsumeThreadDeepLink,
    email: { loading: source.loading, tissueRefs: source.refs as EmailThreadRef[] },
  });
  return (
    <MailV4Web source={source} nowMs={nowMs} highlightedRefId={highlighted} onOpenEntity={open} />
  );
}

function RuntimeWebPage(props: DeepLink) {
  const { runtime, userId } = useAuth();
  const { selectedWorkspaceId: workspaceId, members } = useWorkspace();
  const email = useEmailTissue(runtime, workspaceId);
  const threadLinks = useWebThreadLinks(runtime, workspaceId, email.tissueRefs, V4_WEB_KINDS);
  const liveTasks = useTasksSelector((d) => d.liveTasks);
  const buckets = useTasksSelector((d) => d.buckets);
  const statuses = useTasksSelector((d) => d.statuses);
  const commands = useTaskCommands();
  const people = useMemo(() => webTaskPeople(members, userId ?? null), [members, userId]);
  const taskFor = useCallback(
    (id: string) => {
      const task = liveTasks.find((t) => t.id === id);
      return task
        ? taskDetailFrom(task, { projects: buckets, statuses, nowMs: Date.now(), people })
        : null;
    },
    [liveTasks, buckets, statuses, people],
  );
  const completeTask = (id: string, done: boolean) => {
    const task = liveTasks.find((t) => t.id === id);
    if (!task) return false;
    if ((taskCategoryOf(task) === "done") !== done) commands.toggleDone(task);
    return true;
  };
  const source: WebMailSource = {
    refs: email.tissueRefs,
    links: threadLinks.links,
    loading: email.loading || threadLinks.loading,
    failed: email.failed ? "refs" : threadLinks.failed ? "links" : null,
    taskFor,
    completeTask,
  };
  return <Page source={source} {...props} />;
}

function LabWebPage(props: DeepLink) {
  const [world, setWorld] = useState<V4WebWorld | null>(null);
  useEffect(() => {
    let gone = false;
    void import("../testing/v4-web-world").then((m) => !gone && setWorld(m.v4WebWorld()));
    return () => {
      gone = true;
    };
  }, []);
  const source: WebMailSource = {
    refs: world?.refs ?? [],
    links: world?.links,
    loading: world === null,
    taskFor: (id) => world?.tasks[id] ?? null,
  };
  return <Page source={source} nowMs={world?.nowMs} {...props} />;
}

export function MailV4WebRoute(props: DeepLink) {
  const { runtime, userId } = useAuth();
  const { selectedWorkspaceId, modulePermissions } = useWorkspace();
  if (mailWebLab()) return <LabWebPage {...props} />;
  return (
    <TasksProvider
      runtime={runtime}
      userId={userId}
      workspaceId={selectedWorkspaceId}
      modulePermission={modulePermissions.tasks}
    >
      <RuntimeWebPage {...props} />
    </TasksProvider>
  );
}

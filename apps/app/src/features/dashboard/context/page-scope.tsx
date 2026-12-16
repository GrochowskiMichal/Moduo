// HW-6 — what the page a widget sits on is about (H6 b), for its widgets.
//
// Each page of the pager, and the expanded box of a widget on it, gives its
// scope to what's inside. A widget whose kind follows a scope (`FOLLOWS_SCOPE`)
// reads its sources filtered to it through `ScopedSources`, so a widget body
// never filters anything itself, and moving a widget to another page re-scopes
// it (the scope is the page's, never in the widget's config). Quick capture
// reads the scope to capture into it.

import { createContext, type ReactNode, useContext, useMemo } from "react";

import {
  FOLLOWS_SCOPE,
  type KnownScope,
  scopeCalendar,
  scopeNotifications,
  type ScopePeople,
  scopeRecentLinks,
  scopeTaskIds,
  scopeTaskRows,
  scopeTasks,
  scopeWaitingMail,
} from "../engine/page-scope";
import type { WidgetKind, WidgetType } from "../engine/types";
import {
  type DashboardData,
  DashboardSourceOverrides,
  useDashboardSource,
  type WidgetSource,
} from "./dashboard-data-context";

export interface PageScopeValue {
  /** What the page's widgets follow; null on a plain page, or when the scope is gone or unknown. */
  scope: KnownScope | null;
  /** A client's people, for events (null until read, or for other scopes). */
  people: ScopePeople | null;
}

const PLAIN: PageScopeValue = { scope: null, people: null };

const PageScopeContext = createContext<PageScopeValue>(PLAIN);

export function PageScopeProvider({
  value,
  children,
}: {
  value: PageScopeValue | null | undefined;
  children: ReactNode;
}) {
  return <PageScopeContext.Provider value={value ?? PLAIN}>{children}</PageScopeContext.Provider>;
}

/** The scope of the page this widget is on. */
export function usePageScope(): PageScopeValue {
  return useContext(PageScopeContext);
}

/** The sources of a widget of this kind: filtered to its page's scope when the kind follows one. */
export function ScopedSources({ kind, children }: { kind: WidgetKind; children: ReactNode }) {
  const { scope, people } = usePageScope();
  if (!scope || !FOLLOWS_SCOPE.has(kind as WidgetType)) return <>{children}</>;
  return (
    <FilteredSources scope={scope} people={people}>
      {children}
    </FilteredSources>
  );
}

function withData<T>(source: WidgetSource<T>, data: T): WidgetSource<T> {
  return { ...source, data };
}

function FilteredSources({
  scope,
  people,
  children,
}: {
  scope: KnownScope;
  people: ScopePeople | null;
  children: ReactNode;
}) {
  const tasks = useDashboardSource("tasks");
  const taskQueue = useDashboardSource("taskQueue");
  const taskWaiting = useDashboardSource("taskWaiting");
  const taskSessions = useDashboardSource("taskSessions");
  const timeReport = useDashboardSource("timeReport");
  const calendar = useDashboardSource("calendar");
  const waitingMail = useDashboardSource("waitingMail");
  // HW-35: Activity's notices and links.
  const notifications = useDashboardSource("notifications");
  const recentLinks = useDashboardSource("recentLinks");

  const ids = useMemo(() => scopeTaskIds(tasks.data, scope), [tasks.data, scope]);
  const value = useMemo<Partial<DashboardData>>(
    () => ({
      tasks: withData(tasks, scopeTasks(tasks.data, ids)),
      taskQueue: withData(taskQueue, scopeTaskRows(taskQueue.data, ids)),
      taskWaiting: withData(taskWaiting, scopeTaskRows(taskWaiting.data, ids)),
      taskSessions: withData(taskSessions, scopeTaskRows(taskSessions.data, ids)),
      timeReport: withData(timeReport, scopeTaskRows(timeReport.data, ids)),
      calendar: withData(
        calendar,
        scopeCalendar(calendar.data, ids, scope.kind === "client" ? people : null),
      ),
      waitingMail: withData(waitingMail, {
        ...waitingMail.data,
        rows: scopeWaitingMail(waitingMail.data.rows, scope.kind === "client" ? people : null),
      }),
      notifications: withData(notifications, scopeNotifications(notifications.data, ids, scope)),
      recentLinks: withData(recentLinks, scopeRecentLinks(recentLinks.data, ids, scope)),
    }),
    [
      tasks,
      taskQueue,
      taskWaiting,
      taskSessions,
      timeReport,
      calendar,
      waitingMail,
      notifications,
      recentLinks,
      ids,
      scope,
      people,
    ],
  );
  return <DashboardSourceOverrides value={value}>{children}</DashboardSourceOverrides>;
}

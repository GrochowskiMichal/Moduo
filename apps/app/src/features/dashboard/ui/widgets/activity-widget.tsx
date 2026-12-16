// HW-35 — W35 Activity (specs/home-widgets.md AC1–AC5, studio-group3.js
// `activityW`): what happened, in Activity's own sentences, newest first under
// its day. It reads the reader's notices (the bell's own read, its mutes from
// Settings applied, names filled in per reader as the bell does) and the
// workspace's recent links, which fold in as sentences (H71 a): Recently
// linked tiles open as this one. On a scoped page it shows the scope's
// (`ScopedSources`), titled "Northwind activity".
//
// A click expands the tile on that row (HW-3); ⌘-click, or a click in the
// expanded view, opens what the row is about. "N more" opens the bell.

import { useContext, useMemo } from "react";

import { useMinuteTick } from "@/features/calendar/ui/use-minute-tick";
import {
  useNotificationDetails,
  useNotificationReferenceNames,
} from "@/features/spine/hooks/use-notification-labels";
import { groupNotifications, withNoticeDetails } from "@/features/spine/notifications";
import { WorkspaceContext } from "@/features/workspaces/workspace-context";
import { ENTITY_OPEN_EVENT } from "@/lib/entity-open";
import { isNotificationEnabled, usePreferencesValue } from "@/lib/preferences";
import { shortcutEvent } from "@/lib/shortcuts";
import { useAuth } from "@/providers/auth-provider";

import { type ActivityRow, foldLinkNotices, shapeActivity } from "../../activity";
import { useDashboardSource } from "../../context/dashboard-data-context";
import { usePageScope } from "../../context/page-scope";
import { SourceGate } from "../../kit/source-gate";
import type { WidgetComponentProps } from "../../registry/types";
import {
  ACTIVITY_EMPTY,
  ACTIVITY_ERROR,
  activityName,
  ActivityView,
  FEED_NONE_DRAWING,
} from "./activity-parts";

/** Open what a row is about, as the bell opens a notice (the message, in its chain). */
export function openActivityRow(row: ActivityRow): void {
  if (!row.open || typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(ENTITY_OPEN_EVENT, { detail: row.open }));
}

/** "N more": the bell, where every notice is. */
export function openNotifications(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(shortcutEvent("notifications")));
}

/** Activity's rows for a tile (or its box), its source, and its name. */
export function useActivity() {
  const notifications = useDashboardSource("notifications");
  const recentLinks = useDashboardSource("recentLinks");
  // Held only for a scoped page (`activityOnScopedPage`): its loading state.
  const tasks = useDashboardSource("tasks");
  const { userId } = useAuth();
  const members = useContext(WorkspaceContext)?.members;
  const { scope } = usePageScope();
  // The bell's own mutes (Settings, Preferences) hide the same notices here.
  const prefs = usePreferencesValue();
  // "5 min" moves on, and "Yesterday" turns over at midnight.
  const nowMs = useMinuteTick();

  const folded = useMemo(
    () =>
      foldLinkNotices(
        notifications.data.filter((item) =>
          isNotificationEnabled(item.op, prefs.notifications, item.payload, userId),
        ),
        recentLinks.data,
      ),
    [notifications.data, recentLinks.data, prefs.notifications, userId],
  );
  const rawGroups = useMemo(() => groupNotifications(folded.items), [folded.items]);
  // Notices name their items by id: names and comment text, looked up per reader.
  const details = useNotificationDetails(rawGroups);
  const groups = useMemo(() => withNoticeDetails(rawGroups, details), [rawGroups, details]);
  const referenceName = useNotificationReferenceNames(groups);

  const rows = useMemo(() => {
    const byUser = new Map((members ?? []).map((m) => [m.userId, m.displayName]));
    return shapeActivity({
      groups,
      links: recentLinks.data,
      unreadLinks: folded.unreadLinks,
      selfId: userId,
      labels: details.labels,
      referenceName,
      memberName: (id) => byUser.get(id) ?? null,
      now: new Date(nowMs),
    });
  }, [
    groups,
    recentLinks.data,
    folded.unreadLinks,
    userId,
    details.labels,
    referenceName,
    members,
    nowMs,
  ]);

  // The notices are the tile's state: a first failure there is the error
  // state. A failed links read, or a later notices failure, keeps the rows
  // with the "Updated" line. On a scoped page the rows wait for the scope's
  // tasks, so it never says "Nothing has happened yet" before they come.
  const tasksLoading = scope !== null && tasks.loading && tasks.updatedAt == null;
  const reloadNotices = notifications.reload;
  const reloadLinks = recentLinks.reload;
  const source = useMemo(
    () => ({
      loading: notifications.loading || recentLinks.loading || tasksLoading,
      error: notifications.error || recentLinks.error,
      updatedAt: notifications.updatedAt ?? null,
      reload: async () => {
        await Promise.all([reloadNotices(), reloadLinks()]);
      },
    }),
    [
      notifications.loading,
      notifications.error,
      notifications.updatedAt,
      recentLinks.loading,
      recentLinks.error,
      tasksLoading,
      reloadNotices,
      reloadLinks,
    ],
  );

  return { rows, source, name: activityName(scope?.label) };
}

export function ActivityWidget(_props: WidgetComponentProps) {
  const { rows, source, name } = useActivity();
  return (
    <SourceGate
      tile={{ name }}
      source={source}
      isEmpty={rows.length === 0}
      empty={{ title: ACTIVITY_EMPTY, illustration: FEED_NONE_DRAWING }}
      errorTitle={ACTIVITY_ERROR}
    >
      {(stale) => (
        <ActivityView
          rows={rows}
          name={name}
          stale={stale}
          onOpen={openActivityRow}
          onMore={openNotifications}
        />
      )}
    </SourceGate>
  );
}

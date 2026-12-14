// Per-type notification switches: the types, their defaults and which feed op each one
// governs. Split out of preferences.ts (its size ratchet); preferences.ts re-exports all of it.

// ── Per-type notification toggles (DF-19f-notif · DF-21e) ─────────────────────
// The quiet set the bell can surface. Two flavours share one prefs record:
//   • the five MUTES (mention/assigned/completed/dueFollowUp/unblocked) — default ON — are a
//     READ-SIDE filter over the notification feed (workspace-provider + the
//     dashboard Activity widget), keyed on each row's module_activity `op`; no
//     generation change, fully reversible (rows persist; un-muting restores them).
//   • `overdueTasks` (DF-21e) — default OFF, opt-in — is NOT an op-mute. No
//     activity op maps to it; it gates a synthetic, client-computed "overdue"
//     section in the bell (drifted tasks), which is never badged and clears when a
//     task resolves. It lives here (not a fork) so the settings UI + synced domain
//     stay single-source (spec Assumption 7).

// TV-D12 (the notification table, spec §13) adds `comments` (a comment on a
// task you created, own or commented on, split from `mention`, which is now
// "@you" only) and `waiting` ("something you were waiting on came in": an
// unblocked task or a Waiting on… entry that cleared; it replaces
// `unblocked`, whose saved value it takes). Reminders have no switch: "turned
// off by the reminder". TV-D13 adds `teams` ("your team's mute": a task routed
// to a team you're in, `@Team` in a comment, and the check-back on a team task
// you created that nobody took).
export type NotificationType =
  | "mention"
  | "assigned"
  | "comments"
  | "completed"
  | "dueFollowUp"
  | "waiting"
  | "teams"
  | "agents"
  | "overdueTasks"
  | "storage"
  | "bookings"
  | "chatDirect"
  | "chatMentions"
  | "chatAnnouncements"
  | "chatEvery";
export type NotificationPrefs = Record<NotificationType, boolean>;

const NOTIFICATION_TYPES: ReadonlyArray<NotificationType> = [
  "mention",
  "assigned",
  "comments",
  "completed",
  "dueFollowUp",
  "waiting",
  "teams",
  "agents",
  "overdueTasks",
  "storage",
  "bookings",
  "chatDirect",
  "chatMentions",
  "chatAnnouncements",
  "chatEvery",
];

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  mention: true,
  assigned: true,
  comments: true,
  completed: true,
  dueFollowUp: true,
  waiting: true,
  teams: true,
  // TV-D16: your agent needs you, is ready for review, or failed.
  agents: true,
  // Opt-in: overdue work otherwise lives in Tasks/Home, not the bell (AC9).
  overdueTasks: false,
  // Only a workspace owner ever gets these (AT-1: the pool passed 80% / 95%).
  storage: true,
  // Someone booked or canceled on one of your booking links (TX-5).
  bookings: true,
  // Chat (CV-6b, spec §11 "The switches"): direct messages · mentions and
  // replies · announcements · Every message. Each one turns off the bell row
  // and the device notice for its rows; Catch up's item is always written.
  // The server reads them at `user_preferences.preferences.notifications.<key>`
  // to hold the push and the email (CV-18's gate).
  chatDirect: true,
  chatMentions: true,
  chatAnnouncements: true,
  chatEvery: true,
};

/** module_activity `op` → the quiet-set toggle that governs it. An op absent from
 *  this map (legacy workspace invite/membership, `overdueTasks` which has no op at
 *  all, any future type) has no toggle and is NEVER muted — mutes are opt-in per
 *  known type. `comments.add` reaches the feed as an @mention-to-me OR a comment on
 *  your entity (DF-21d), both governed by `mention`; the two `email.*_due` ops
 *  share the `dueFollowUp` toggle. A new notification type extends
 *  `NotificationType` and this map, and every feed filtering through
 *  `isNotificationEnabled` picks it up: never build a second prefs classifier
 *  (DF-21a's parallel taxonomy was a permanent no-op). */
const OP_TO_NOTIFICATION_TYPE: Record<string, NotificationType> = {
  "comments.add": "comments",
  // TV-U13: an edit only reaches the people it newly names, so it's a mention.
  "comments.edit": "mention",
  "notes.mention": "mention",
  "tasks.mentioned": "mention",
  "tasks.assigned": "assigned",
  // Tasks handed into your Inbox (a project deleted, REPLAN 20a / U6-2).
  "tasks.project_deleted": "assigned",
  "tasks.completed": "completed",
  "email.snooze_due": "dueFollowUp",
  "email.follow_up_due": "dueFollowUp",
  "tasks.unblocked": "waiting",
  "tasks.waiting_resolved": "waiting",
  // TV-D13: your teams.
  "tasks.routed": "teams",
  "tasks.team_check_back": "teams",
  "comments.team_mention": "teams",
  // TV-D16: an agent you started needs you · is ready for review · failed.
  "tasks.agent_status": "agents",
  // Tasks of yours that came back from someone who left (AC5.6).
  "tasks.handed_back": "assigned",
  "attachments.storage_80": "storage",
  "attachments.storage_95": "storage",
  "calendar.booking_create": "bookings",
  "calendar.booking_cancel": "bookings",
  // Chat (CV-6b): @you and @channel, a reply in your chain, an announcement.
  // A direct message rings no bell (CV-5); `@Team` follows "Your teams" below.
  "chat.mention": "chatMentions",
  "chat.reply": "chatMentions",
  "chat.announcement": "chatAnnouncements",
};

/** The switch that governs a feed row. A comment that names you is a
 *  mention; any other comment notice is "comments". */
export function notificationTypeForOp(
  op: string,
  payload?: Record<string, unknown> | null,
  userId?: string | null,
): NotificationType | null {
  if (op === "comments.add" && userId && payload) {
    const named = payload.mentioned_user_ids;
    if (Array.isArray(named) && named.includes(userId)) return "mention";
  }
  // A chat row that reached you through a team (CV-5) follows "Your teams".
  if (op === "chat.mention" && payload?.reason === "team") return "teams";
  return OP_TO_NOTIFICATION_TYPE[op] ?? null;
}

/** Whether a feed row of this `op` is visible under these prefs. Unmapped ops
 *  (a reminder, legacy types) fail OPEN (always shown) so nothing unknown is
 *  silently hidden. */
export function isNotificationEnabled(
  op: string,
  prefs: NotificationPrefs,
  payload?: Record<string, unknown> | null,
  userId?: string | null,
): boolean {
  const type = notificationTypeForOp(op, payload, userId);
  return type === null ? true : prefs[type];
}

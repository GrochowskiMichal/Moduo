// HW-35 — W35 Activity's rows and fit (specs/home-widgets.md HW-35, studio-group3.js
// `activityW`): what happened, in Activity's own sentences, newest first under
// its day. Pure: the widget hands in the reader's notification cards (mutes
// applied, names filled in per reader) and the workspace's recent links.
//
// Recently linked folds in (H71 a): each recent link is a sentence like any
// other ("Jonas Schmidt linked Phase 2 risks to Northwind"). A link the reader
// was also notified about (`links.create`, which names the link) shows once,
// as the link's sentence, unread while its notice is.

import { localDayKey } from "@/features/calendar/lens";
import {
  notificationDeepLink,
  type NotificationGroup,
  type NotificationItem,
  notificationParts,
  notificationSubject,
} from "@/features/spine/notifications";
import type { RecentLinkEndpoint, RecentLinkItem } from "@/features/spine/recent";
import type { ReferenceRef } from "@/features/spine/references/types";
import { formatPastDay } from "@/lib/time-format";

import { MORE_LINE_H } from "./kit/fit";

export type ActivityDay = "Today" | "Yesterday" | "Earlier";

/** Where a row goes: the entity-open event's detail (as the bell sends it). */
export interface ActivityOpen {
  type: string;
  id: string;
  workspaceId?: string;
  messageId?: string;
  chainId?: string;
}

export interface ActivityRow {
  /** A notice card's key, or `link:<id>`. */
  id: string;
  unread: boolean;
  /** Who did it, drawn strong: "Ana Nowak", "You", "Jonas and 2 others". */
  who: string;
  /** The rest of the sentence: "completed “Homepage illustrations”". */
  line: string;
  /** The module it happened in ("Tasks", "Chat"); null when unknown. */
  where: string | null;
  at: string;
  /** "5 min", "2 h", "Yesterday", "Fri". */
  ago: string;
  day: ActivityDay;
  open: ActivityOpen | null;
}

/** A link's sentence folds its notice in: these ops carry the link's id. */
const LINK_NOTICE_OPS = new Set(["links.create", "contacts.link"]);

function linkIdOf(item: NotificationItem): string | null {
  if (!LINK_NOTICE_OPS.has(item.op)) return null;
  const id = item.payload.link_id;
  return typeof id === "string" && id ? id : null;
}

/**
 * The notices left once the recent links speak for themselves: a notice about
 * a link that's in `links` goes, and that link is unread while its notice is.
 */
export function foldLinkNotices(
  items: readonly NotificationItem[],
  links: readonly RecentLinkItem[],
): { items: NotificationItem[]; unreadLinks: ReadonlySet<string> } {
  const listed = new Set(links.map((l) => l.id));
  const unreadLinks = new Set<string>();
  const kept: NotificationItem[] = [];
  for (const item of items) {
    const linkId = linkIdOf(item);
    if (linkId && listed.has(linkId)) {
      if (!item.readAt) unreadLinks.add(linkId);
      continue;
    }
    kept.push(item);
  }
  return { items: kept, unreadLinks };
}

/** The module a row happened in, by the item's type. */
const WHERE_BY_TYPE: Record<string, string> = {
  task: "Tasks",
  bucket: "Tasks",
  note: "Notes",
  chat_channel: "Chat",
  email_thread: "Mail",
  event: "Calendar",
  contact: "Contacts",
  company: "Contacts",
  settings: "Settings",
};

/** What a deleted end is called in a sentence. */
const NOUN_BY_TYPE: Record<string, string> = {
  email_thread: "mail",
  chat_channel: "conversation",
  bucket: "project",
  company: "client",
};

function linkEnd(end: RecentLinkEndpoint): string {
  if (end.tombstoned) return `a deleted ${NOUN_BY_TYPE[end.type] ?? end.type}`;
  return end.label;
}

/**
 * Home never shows a middle dot: the notices' vocabulary joins a booking's
 * time and "no longer waiting" with one, so it becomes a comma here.
 */
export function withoutDots(text: string): string {
  return text.replace(/\s*·\s*/g, ", ");
}

const MIN = 60_000;

/** The row's age: "Now", "5 min", "2 h" today, then "Yesterday", the weekday, the date. */
export function activityAgo(at: string, now: Date): string {
  const then = new Date(at);
  if (Number.isNaN(then.getTime())) return "";
  if (localDayKey(then) !== localDayKey(now)) return formatPastDay(then, now);
  const mins = Math.floor((now.getTime() - then.getTime()) / MIN);
  if (mins < 1) return "Now";
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)} h`;
}

/** Today, Yesterday, else Earlier: the label a row sits under. */
export function activityDay(at: string, now: Date): ActivityDay {
  const then = new Date(at);
  if (localDayKey(then) === localDayKey(now)) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  return localDayKey(then) === localDayKey(yesterday) ? "Yesterday" : "Earlier";
}

export interface ActivityInput {
  /** The reader's notice cards: mutes applied, details filled in (`withNoticeDetails`). */
  groups: readonly NotificationGroup[];
  links: readonly RecentLinkItem[];
  /** Links whose notice is still unread (`foldLinkNotices`). */
  unreadLinks?: ReadonlySet<string>;
  selfId: string | null;
  /** Task names the registry gave this reader (`notificationSubject`'s labels). */
  labels?: ReadonlyMap<string, string>;
  referenceName?: (ref: ReferenceRef) => string;
  /** A member's name by user id. */
  memberName?: (userId: string) => string | null;
  now: Date;
}

function noticeRow(g: NotificationGroup, input: ActivityInput): ActivityRow {
  const subject = notificationSubject(g, input.labels);
  const { who, verb } = notificationParts(g, input.selfId, subject, input.referenceName);
  const link = notificationDeepLink(g);
  return {
    id: g.key,
    unread: g.unreadCount > 0,
    who: withoutDots(who),
    line: withoutDots(verb),
    where: (link && WHERE_BY_TYPE[link.entityType]) ?? null,
    at: g.latestAt,
    ago: activityAgo(g.latestAt, input.now),
    day: activityDay(g.latestAt, input.now),
    open: link
      ? {
          type: link.entityType,
          id: link.entityId,
          ...(link.workspaceId ? { workspaceId: link.workspaceId } : {}),
          ...(link.messageId ? { messageId: link.messageId } : {}),
          ...(link.chainId ? { chainId: link.chainId } : {}),
        }
      : null,
  };
}

function linkWho(by: string | null | undefined, input: ActivityInput): string {
  if (!by) return "Someone";
  if (by === input.selfId) return "You";
  return input.memberName?.(by)?.trim() || "Someone";
}

function linkRow(l: RecentLinkItem, input: ActivityInput): ActivityRow {
  // A deleted end opens nothing: the row opens the end that's still there.
  const end = !l.source.tombstoned ? l.source : !l.target.tombstoned ? l.target : null;
  return {
    id: `link:${l.id}`,
    unread: input.unreadLinks?.has(l.id) ?? false,
    who: withoutDots(linkWho(l.createdBy, input)),
    line: withoutDots(`linked ${linkEnd(l.source)} to ${linkEnd(l.target)}`),
    where: WHERE_BY_TYPE[l.source.type] ?? null,
    at: l.createdAt,
    ago: activityAgo(l.createdAt, input.now),
    day: activityDay(l.createdAt, input.now),
    open: end ? { type: end.type, id: end.id } : null,
  };
}

/** Every notice card and recent link as Activity's rows, newest first. */
export function shapeActivity(input: ActivityInput): ActivityRow[] {
  const rows = [
    ...input.groups.map((g) => noticeRow(g, input)),
    ...input.links.map((l) => linkRow(l, input)),
  ];
  return rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

// ── Fit (studio `activityW`) ────────────────────────────────────────────────

/** A day label's height, px (the studio's `glab`). */
export const DAY_LABEL_H = 28;
/** From this inner width a row is one line with where it happened beside it. */
export const ACTIVITY_WIDE = 560;

export interface ActivityFit {
  lines: 1 | 2;
  rowHeight: number;
  shown: number;
  /** 0 or at least 2: never "1 more". */
  more: number;
}

/** How many day labels the first `n` rows need (rows come grouped by day). */
function labelsFor(days: readonly string[], n: number): number {
  let count = 0;
  for (let i = 0; i < n; i++) if (i === 0 || days[i] !== days[i - 1]) count++;
  return count;
}

/** The most rows of `rowHeight` that fit `height` with their day labels and the more line. */
function fitN(days: readonly string[], height: number, rowHeight: number): number {
  let best = 0;
  for (let n = 1; n <= days.length; n++) {
    const more = n < days.length ? MORE_LINE_H : 0;
    if (n * rowHeight + labelsFor(days, n) * DAY_LABEL_H + more <= height) best = n;
  }
  // Never "1 more": one fewer row makes it 2 more.
  if (days.length - best === 1 && best > 0) best -= 1;
  return best;
}

/**
 * Rows keep their height and stack, a day label starting each day shown.
 * Two lines a row (narrower than 560 px inside) while that still shows three
 * items, or all of them; else one line. "N more" for what doesn't fit.
 */
export function fitActivity(
  days: readonly string[],
  box: { width: number; height: number },
  heights: { one: number; two: number },
): ActivityFit {
  const total = days.length;
  if (box.width < ACTIVITY_WIDE) {
    const two = fitN(days, box.height, heights.two);
    if (total > 0 && two >= Math.min(3, total)) {
      return { lines: 2, rowHeight: heights.two, shown: two, more: total - two };
    }
  }
  const one = fitN(days, box.height, heights.one);
  return { lines: 1, rowHeight: heights.one, shown: one, more: one > 0 ? total - one : 0 };
}

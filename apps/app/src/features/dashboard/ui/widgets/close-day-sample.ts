// HW-16 — Close the day's sample (studio-group1.js `CLOSE`), shared by its
// fit stories and its expanded story.

import type { CloseDayItem, CloseDayKind } from "../../close-day";
import type { CloseDayActions } from "./close-day-parts";

export const CLOSE_NOW = new Date(2026, 11, 14, 18, 0).getTime();

function c(
  kind: CloseDayKind,
  title: string,
  first: string,
  detail: string,
  minutesAgo: number,
): CloseDayItem {
  return {
    key: `${kind}:${title}`,
    kind,
    id: title,
    title,
    first,
    detail,
    sinceMs: CLOSE_NOW - minutesAgo * 60_000,
    scheduledAt:
      kind === "task" ? new Date(CLOSE_NOW - minutesAgo * 60_000).toISOString() : undefined,
  };
}

export const CLOSE: CloseDayItem[] = [
  c("task", "Review the Q1 hiring plan comments", "Due today", "Task in Operations", 600),
  c("mail", "Jonas Schmidt: invoice question", "2 days", "No reply yet", 2880),
  c("chat", "Ana in #design: can you look at v3?", "14:10", "Asked you in chat", 230),
  c("meeting", "Northwind check-in", "11:30", "Meeting with no notes", 390),
  c("task", "Pay the Stripe invoice", "Due today", "Task in Admin", 300),
];

/** The longest words: a long title, a long project, a chain reply in a long channel. */
export const CLOSE_EDGES: CloseDayItem[] = [
  c(
    "task",
    "Renew the studio insurance before the end of the year, with the second quote",
    "Yesterday",
    "Task in A project with a rather long name for a project",
    1500,
  ),
  c(
    "chat",
    "Konstantinos Papadopoulos-Wiśniewski in #client-northwind-website-relaunch: can you check the footer links again?",
    "14:10",
    "Replied in your chain",
    230,
  ),
  c(
    "mail",
    "Re: Re: Fwd: Quote for the January photo shoot, revised with the second location",
    "12 days",
    "No reply yet",
    17280,
  ),
  c(
    "meeting",
    "Weekly planning with the whole studio and the two freelancers",
    "09:00",
    "Meeting with no notes",
    540,
  ),
];

const noop = () => {};
export const ACTIONS: CloseDayActions = { step: noop, open: noop, roll: noop, close: noop };

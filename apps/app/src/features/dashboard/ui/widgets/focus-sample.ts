// HW-10 — the studio's sample queue (Monday 14 December, 10:40) as Focus rows,
// for the Focus stories.

import { makeTask } from "@/features/tasks/helpers";
import type { FocusRow } from "@/features/tasks/home";

import type { FocusActions } from "./focus-parts";

type Sample = [title: string, project: string, color: string | null, when: string, est: string];

export const FOCUS_SAMPLE: readonly Sample[] = [
  ["Send Northwind the revised scope", "Northwind", "blue", "14:00", "45 min"],
  ["Review the Q1 hiring plan comments", "Operations", "green", "Today", "30 min"],
  ["Book the offsite venue", "Operations", "green", "Today", ""],
  ["Draft the January newsletter", "Moduo", "violet", "Today", "1 h"],
  ["Pay the Stripe invoice", "Admin", "amber", "Today", "5 min"],
  ["Call Paulina about the workshop contract", "Workshops", "red", "Tomorrow", ""],
  ["Update the brand deck with the round-two logos", "Brand", "teal", "Fri", "2 h"],
  ["Reply to the podcast invite", "Moduo", "violet", "Fri", ""],
];

export const SAMPLE_LONG: readonly Sample[] = [
  [
    "Write the onboarding guide for the new agency clients, with the contract checklist and the first-week plan",
    "Client onboarding and account setup",
    "blue",
    "Tomorrow",
    "2 h",
  ],
  [
    "Go through every open invoice from the autumn and chase the ones that are more than thirty days late",
    "Finance and administration",
    "amber",
    "Fri",
    "",
  ],
  ["Book the offsite venue", "Operations", "green", "Today", ""],
];

export function rowsOf(samples: readonly Sample[], done: readonly number[] = []): FocusRow[] {
  return samples.map(([title, project, color, when, est], i) => ({
    task: {
      ...makeTask({ workspaceId: "w", bucketId: project, title, position: String(i) }),
      id: `t${i}`,
    },
    done: done.includes(i),
    project,
    projectColor: color,
    when,
    late: false,
    estimate: est || null,
  }));
}

const noop = () => {};
export const FOCUS_ACTIONS_NOOP: FocusActions = {
  check: noop,
  untick: noop,
  start: noop,
  focusOnThis: noop,
  remove: noop,
  open: noop,
};

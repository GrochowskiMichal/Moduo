// HW-50 — the studio's sample days (studio-group5.js `UPG`, Monday 14
// December 2026, 10:40) as Upcoming's days, for its stories and tests.

import { makeTask } from "@/features/tasks/helpers";
import type { UpcomingDay } from "@/features/tasks/home-upcoming";

type Sample = [title: string, project: string, color: string | null, when: string, est: string];

const HUE: Record<string, string | null> = {
  Northwind: "blue",
  Operations: "green",
  Moduo: "violet",
  Admin: "amber",
  Workshops: "red",
  Brand: "teal",
  Acme: "orange",
};

const s = (title: string, project: string, when = "", est = ""): Sample => [
  title,
  project,
  HUE[project] ?? null,
  when,
  est,
];

/** The studio's days: [key, label, late, rows]. */
const DAYS: readonly [string, string, boolean, Sample[]][] = [
  ["earlier", "Earlier", true, [s("Invoice Łukasz Wiśniewski for October", "Admin", "2 days")]],
  [
    "today",
    "Today",
    false,
    [
      s("Send Northwind the revised scope", "Northwind", "14:00", "45 min"),
      s("Review the Q1 hiring plan comments", "Operations", "", "30 min"),
      s("Draft the January newsletter", "Moduo", "", "1 h"),
      s("Pay the Stripe invoice", "Admin", "", "5 min"),
    ],
  ],
  [
    "tomorrow",
    "Tomorrow",
    false,
    [
      s("Call Paulina about the workshop contract", "Workshops", "10:00"),
      s("Book the offsite venue", "Operations"),
    ],
  ],
  [
    "day2",
    "Wed 16 Dec",
    false,
    [s("Write up the staging review notes", "Northwind", "", "30 min")],
  ],
  [
    "day3",
    "Thu 17 Dec",
    false,
    [
      s("Prepare the Acme launch checklist", "Acme", "09:00", "1 h"),
      s("Reply to the podcast invite", "Moduo"),
    ],
  ],
  [
    "day4",
    "Fri 18 Dec",
    false,
    [
      s("Update the brand deck with the round-two logos", "Brand", "", "2 h"),
      s("Hand over the brand files", "Northwind", "16:00"),
    ],
  ],
  [
    "later",
    "Later",
    false,
    [
      s("Plan the January offsite", "Operations", "4 Jan"),
      s("Send Northwind the phase two estimate", "Northwind", "8 Jan"),
      s("Tidy the Drive folders", "Admin", "15 Jan"),
    ],
  ],
];

/** A timed row in a day stands for a work session (so hover offers Unschedule). */
const TIMED = /^\d\d:\d\d$/;

/**
 * The studio's days as `UpcomingDay`s. `done` checks rows off by task id
 * (H27 a); `scope` keeps only one project's rows (a scoped page).
 */
export function upcomingSample(opts: { done?: readonly string[]; scope?: string } = {}) {
  let i = 0;
  const days: UpcomingDay[] = DAYS.map(([key, label, late, rows]) => ({
    key,
    label,
    late,
    rows: rows
      .filter(([, project]) => !opts.scope || project === opts.scope)
      .map(([title, project, color, when, est]) => {
        const id = `u${i++}`;
        return {
          task: {
            ...makeTask({
              workspaceId: "w",
              bucketId: project,
              title,
              position: id,
              scheduledAt: TIMED.test(when) ? "2026-12-14T13:00:00.000Z" : null,
            }),
            id,
          },
          done: opts.done?.includes(id) ?? false,
          project,
          projectColor: color,
          when: when || null,
          late,
          estimate: est || null,
        };
      }),
  }));
  return days.filter((d) => d.rows.length > 0);
}

/** Long titles and projects, for the fit check. */
export function upcomingLong(): UpcomingDay[] {
  const row = (id: string, title: string, project: string, when: string | null) => ({
    task: { ...makeTask({ workspaceId: "w", bucketId: project, title, position: id }), id },
    done: false,
    project,
    projectColor: "blue",
    when,
    late: false,
    estimate: "2 h 30 min",
  });
  return [
    {
      key: "today",
      label: "Today",
      late: false,
      rows: [
        row(
          "l1",
          "Write the onboarding guide for the new agency clients, with the contract checklist and the first-week plan",
          "Client onboarding and account setup",
          "14:00",
        ),
      ],
    },
    {
      key: "later",
      label: "Later",
      late: false,
      rows: [
        row(
          "l2",
          "Go through every open invoice from the autumn and chase the ones more than thirty days late",
          "Finance and administration",
          "Jan 15, 2027",
        ),
        row("l3", "Book the offsite venue", "Operations", "Jan 4, 2027"),
      ],
    },
  ];
}

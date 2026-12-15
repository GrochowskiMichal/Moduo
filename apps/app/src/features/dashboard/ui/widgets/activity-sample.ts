// HW-35 — Activity's fixture rows: the studio's `ACT` (studio-group3.js), links
// among them as sentences (H71 a), for the stories and the screenshot compare.
// Where reads as the module, as the live tile has it (notices carry no project
// or client name).

import type { ActivityDay, ActivityRow } from "../../activity";

type Act = [unread: 0 | 1, who: string, line: string, where: string, ago: string, day: ActivityDay];

const ACT: readonly Act[] = [
  [1, "Jonas Schmidt", "commented on Send Northwind the revised scope", "Tasks", "5 min", "Today"],
  [1, "Ana Nowak", "completed Homepage illustrations", "Tasks", "22 min", "Today"],
  [1, "Marta Kowalczyk", "mentioned you in #design", "Chat", "1 h", "Today"],
  [0, "Scout", "moved Draft the January newsletter to Thursday", "Tasks", "2 h", "Today"],
  [0, "Tomasz Lewandowski", "added you to #berlin-workshop", "Chat", "3 h", "Today"],
  [0, "Paulina Zielińska", "shared Workshop agenda v2", "Notes", "Yesterday", "Yesterday"],
  [0, "Kasia Mazur", "assigned you Approve the workshop agenda", "Tasks", "Yesterday", "Yesterday"],
  [0, "Jonas Schmidt", "linked Phase 2 risks to Northwind", "Notes", "Yesterday", "Yesterday"],
  [0, "Ana Nowak", "edited Q1 hiring plan", "Notes", "Fri", "Earlier"],
  [0, "Ledger", "drafted a reminder for invoice 2026-114", "Tasks", "Fri", "Earlier"],
  [0, "Marta Kowalczyk", "uploaded logo-v3-directions.pdf", "Tasks", "Thu", "Earlier"],
  [0, "Łukasz Wiśniewski", "replied to Invoice 2026-114", "Mail", "Thu", "Earlier"],
  [0, "Ewa Wójcik", "booked Intro call, Brightline", "Calendar", "Wed", "Earlier"],
  [0, "Piotr Zieliński", "completed Set up the staging site", "Tasks", "Wed", "Earlier"],
];

function row([unread, who, line, where, ago, day]: Act, i: number): ActivityRow {
  return {
    id: `act-${i}`,
    unread: unread === 1,
    who,
    line,
    where,
    at: new Date(Date.UTC(2026, 11, 14, 10, 40) - i * 60_000).toISOString(),
    ago,
    day,
    open: { type: "task", id: `task-${i}` },
  };
}

/** The studio's rows. */
export const ACTIVITY_ROWS: readonly ActivityRow[] = ACT.map(row);

/** On Northwind's page: its rows, titled "Northwind activity". */
export const ACTIVITY_SCOPED: readonly ActivityRow[] = ACTIVITY_ROWS.filter((r) =>
  r.line.includes("Northwind"),
);

const [first, second, ...rest] = ACTIVITY_ROWS;

/** The edges: long names and sentences, several people, no where, a deleted end. */
export const ACTIVITY_EDGES: readonly ActivityRow[] = [
  {
    ...first!,
    id: "edge-long",
    who: "Maria Magdalena Konstantynopolitańczykiewicz",
    line: "commented on “Write the onboarding guide for the new design system tokens and primitives”: “Can we push this to Thursday so the copy lands first?”",
  },
  {
    ...second!,
    id: "edge-others",
    who: "Jonas Schmidt and 3 others",
    line: "commented on “Send Northwind the revised scope”",
    where: null,
  },
  ...rest.map((r) =>
    r.id === "act-7" ? { ...r, line: "linked a deleted task to Northwind", open: null } : r,
  ),
];

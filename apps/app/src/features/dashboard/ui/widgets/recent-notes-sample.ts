// HW-36 — Recent notes' fixture rows: the studio's `RNOTES` (studio-group3.js),
// with the touched labels it draws, plus the edges the fit check needs.

import type { HomeNote } from "@/features/notes/home";

const note = (
  id: string,
  title: string,
  firstLine: string,
  touched: string,
  published = false,
): HomeNote => ({ id, title, firstLine, touched, published });

/** The studio's six notes, last touched first. */
export const RECENT_NOTES: readonly HomeNote[] = [
  note(
    "n1",
    "Phase 2 risks",
    "Timeline slips if the copy isn't in by 8 January. Jonas owns the copy.",
    "Yesterday",
  ),
  note(
    "n2",
    "Workshop agenda v2",
    "Day one: research readout. Day two: three directions, then a vote.",
    "Fri",
    true,
  ),
  note(
    "n3",
    "Northwind kickoff notes",
    "They want the site live before the trade fair in March.",
    "Thu",
  ),
  note(
    "n4",
    "Brand deck outline",
    "Start with the problem, then the three logo directions.",
    "Wed",
  ),
  note(
    "n5",
    "Q1 hiring plan",
    "One designer first. Post the role in the first week of January.",
    "Mon",
  ),
  note(
    "n6",
    "Reading list, week 6",
    "Hart and Risley, then the two follow-up papers on word gaps.",
    "2 Dec",
  ),
];

/** Edges: untitled, no first line, a long published title, a long date, today's time. */
export const RECENT_NOTES_EDGES: readonly HomeNote[] = [
  note("e1", "Untitled", "", "10:31 PM"),
  note(
    "e2",
    "Northwind and Brightline joint workshop: research readout, three directions and the vote",
    "",
    "Yesterday",
    true,
  ),
  note(
    "e3",
    "A note with a very long first line",
    "Everything we heard in the twelve interviews, sorted by theme, with the quotes that matter most and what we think they mean for the next phase of the work.",
    "Dec 2, 2025",
  ),
  note("e4", "Untitled", "A first line under no title at all.", "Fri", true),
  note("e5", "Q1 hiring plan", "One designer first.", "Mon"),
  note("e6", "Reading list, week 6", "Hart and Risley.", "Nov 28"),
  note("e7", "Offsite ideas", "Lisbon, Porto or a cabin.", "Nov 21"),
];

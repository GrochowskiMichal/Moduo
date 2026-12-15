// HW-25 — the studio's Catch up rows (studio-group2.js `CATCH`, `SNIP`), as
// the shaper returns them, for the stories and tests. Monday 14 December, 10:40.

import type { CatchUpRow } from "./catch-up-parts";

function row(
  id: string,
  who: string | null,
  line: string,
  when: string,
  snippet: string,
  quiet = false,
): CatchUpRow {
  return {
    id,
    who,
    whoId: who,
    line,
    snippet,
    at: "2026-12-14T10:31:00.000Z",
    quiet,
    channelId: `c-${id}`,
    messageId: quiet ? null : `m-${id}`,
    when,
  };
}

export const CATCH_ROWS: CatchUpRow[] = [
  row(
    "1",
    "Marta Kowalczyk",
    "mentioned you, design",
    "10:31",
    "Can you look at v3? The wordmark is tighter now.",
  ),
  row(
    "2",
    "Ana Nowak",
    "sent you a message",
    "10:12",
    "Agenda for Friday is in the doc, comments welcome.",
  ),
  row(
    "3",
    "Jonas Schmidt",
    "replied in your chain, northwind",
    "09:58",
    "One more thing: can the March milestone say draft?",
  ),
  row("4", "Tomasz Lewandowski", "added you to offsite", "09:40", "", true),
  row(
    "5",
    "Kasia Mazur",
    "mentioned your team, launch",
    "Yesterday",
    "Launch checklist is ready for a last look.",
  ),
  row(
    "6",
    "Ana Nowak",
    "you asked to be reminded",
    "Yesterday",
    "Agenda for Friday is in the doc, comments welcome.",
  ),
];

/** Waiting for you: quiet lines aren't counted. */
export const countOf = (rows: readonly CatchUpRow[]) => rows.filter((r) => !r.quiet).length;

/** The longest words a row can say, a line with no author, a quiet line, and enough for "N more". */
export const CATCH_EDGES: CatchUpRow[] = [
  row(
    "e1",
    "Aleksandra Konstantynowicz-Wiśniewska",
    "mentioned your team, konstantynowicz-architecture-and-interiors",
    "Yesterday",
    "Signed contract for the second phase of the Warsaw office refit, with the drawings attached",
  ),
  row("e2", null, "northwind-launch-and-everything-around-it, 12 new", "Wednesday", ""),
  row(
    "e3",
    "Łukasz Wiśniewski",
    "added you to konstantynowicz-architecture-and-interiors",
    "Dec 9",
    "",
    true,
  ),
  ...CATCH_ROWS.map((r) => ({ ...r, id: `x${r.id}` })),
  ...CATCH_ROWS.map((r) => ({ ...r, id: `y${r.id}` })),
];

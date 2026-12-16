// HW-53 — the studio's pinned notes (studio-group5.js `PN`, `PNLIST`), as the
// blocks Notes' read gives the tile, for the stories and tests.

import type { PinnedBlock, PinnedNote, PinnedSpan } from "@/features/notes/pinned";

const s = (text: string): PinnedSpan[] => [{ text }];

function blocks(
  rows: readonly (readonly [kind: "p" | "h" | "li" | "todo", text: string, done?: 0 | 1])[],
): PinnedBlock[] {
  let index = 0;
  return rows.map(([kind, text, done]) => {
    if (kind === "todo") {
      return { kind: "check", depth: 0, index: index++, checked: done === 1, spans: s(text) };
    }
    if (kind === "li") return { kind: "li", depth: 0, marker: null, spans: s(text) };
    return { kind, spans: s(text) };
  });
}

/** The kickoff note: a paragraph, decisions, this week's checklist, open questions, links. */
export const PINNED_KICKOFF: PinnedNote = {
  id: "note-kickoff",
  title: "Northwind relaunch: kickoff",
  folder: "Northwind",
  archived: false,
  blocks: blocks([
    [
      "p",
      "Jonas wants the new site live before the spring campaign. Ana owns the copy; we own design and build, and the shop moves over in March.",
    ],
    ["h", "Decisions"],
    ["li", "Keep the current domain and redirect the old blog posts"],
    ["li", "Launch in two phases: marketing pages first, the shop in March"],
    ["li", "Check in every Monday at 11:30"],
    ["h", "This week"],
    ["todo", "Send Northwind the revised scope", 0],
    ["todo", "Collect the brand files from Ana", 1],
    ["todo", "Book the staging review for Wednesday", 1],
    ["todo", "Draft the sitemap with the redirects", 0],
    ["h", "Open questions"],
    [
      "p",
      "Who signs off the German copy? Jonas thinks their Berlin office will want a say, which could add a week to every page. Ask on Wednesday.",
    ],
    [
      "p",
      "The photography budget isn't agreed. We proposed two half days in January; they asked whether stock photos would do for phase one.",
    ],
    ["h", "Links"],
    ["li", "The staging site, shared in Chat on Friday"],
    ["li", "Last year's brand guidelines, in Drive"],
  ]),
};

/** A note that is a checklist. */
export const PINNED_CHECKLIST: PinnedNote = {
  id: "note-launch",
  title: "Launch checklist",
  folder: "Acme",
  archived: false,
  blocks: blocks([
    ["todo", "Final copy from the client", 1],
    ["todo", "Swap in the real product photos", 1],
    ["todo", "Check every form sends", 1],
    ["todo", "Redirects from the old site", 0],
    ["todo", "Analytics with consent", 0],
    ["todo", "Test on a slow phone", 0],
    ["todo", "Press kit page", 1],
    ["todo", "Tell the newsletter list", 0],
    ["todo", "Book the launch-day call", 0],
  ]),
};

/** What the tile must survive: nesting, numbers, a task line, a link, a quote, code, a table. */
export const PINNED_EDGES: PinnedNote = {
  id: "note-edges",
  title: "A note with everything in it, and a long title that runs past the tile's edge",
  folder: "A page with a long name of its own",
  archived: false,
  blocks: [
    {
      kind: "p",
      spans: [
        { text: "The brief is in " },
        { text: "the shared folder", href: "https://example.com/brief" },
        { text: ", and a link that isn't http stays text: " },
        { text: "a mail link", href: "mailto:ana@example.com" },
      ],
    },
    { kind: "li", depth: 0, marker: "1.", spans: s("First, the sitemap") },
    { kind: "li", depth: 1, marker: null, spans: s("Old blog posts redirect") },
    { kind: "check", depth: 1, index: 0, checked: false, spans: s("A nested checklist item") },
    { kind: "task", depth: 0, done: false, spans: s("Send the revised scope (a task)") },
    { kind: "quote", spans: s("Keep it simple, and launch before the campaign.") },
    { kind: "code", text: "redirect /blog/* https://northwind.example/journal/:splat 301" },
    { kind: "other", text: "Page Owner Due Home Ana Friday Shop Jonas March" },
    {
      kind: "p",
      spans: s(
        "Averyveryveryverylongwordwithnospacesthatmustwrapratherthanrunpasttheedgeofthetileatanywidth",
      ),
    },
  ],
};

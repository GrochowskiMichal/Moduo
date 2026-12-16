// HW-53 — Pinned note's read, flow and tick: the shaper and the flow (pure),
// and Notes' own document walked into blocks and ticked headlessly, the way
// Home's tile reads and writes a note.

import { describe, expect, it } from "@rstest/core";
import * as Y from "yjs";

import { buildDocStateFromMarkdown } from "./editor/materialize";
import {
  docFromPull,
  docHasContent,
  pinnedBlocksFromMarkdown,
  readPinnedBlocks,
  tickInDoc,
} from "./editor/pinned-doc";
import {
  blockText,
  canTick,
  CONTINUES_H,
  type FlowItem,
  flowNote,
  NOTE_LINE_H,
  noteBody,
  noteColumns,
  type PinnedBlock,
  pinnedNoteId,
  pinnedNoteLabel,
  pinnedNoteLink,
  pinNotePatch,
  shapePinnedNote,
  withTicks,
} from "./pinned";

const NOTE_ID = "6b0f1d2e-3c4a-4b5d-9e6f-7a8b9c0d1e2f";

const p = (text: string): PinnedBlock => ({ kind: "p", spans: [{ text }] });
const h = (text: string): PinnedBlock => ({ kind: "h", spans: [{ text }] });
const check = (index: number, text: string, checked = false): PinnedBlock => ({
  kind: "check",
  depth: 0,
  index,
  checked,
  spans: [{ text }],
});

describe("pinned note config", () => {
  it("reads the pick from its own keys, never the Hub's", () => {
    expect(pinnedNoteId({})).toBeNull();
    expect(pinnedNoteId({ pinned: { type: "note", id: "n1" } })).toBeNull();
    expect(pinnedNoteId(pinNotePatch("n1", "Kickoff"))).toBe("n1");
    expect(pinnedNoteLabel(pinNotePatch("n1", "Kickoff"))).toBe("Kickoff");
  });

  it("links to the note, and to nothing when unset", () => {
    expect(pinnedNoteLink(pinNotePatch("n1", "Kickoff"))).toEqual({
      route: "/notes",
      search: { id: "n1" },
      module: "Notes",
    });
    expect(pinnedNoteLink({})).toBeNull();
  });
});

describe("shaping a note", () => {
  it("drops empty blocks and a first line that repeats the title", () => {
    const blocks = [p("Kickoff"), p("  "), p("Body")];
    expect(noteBody(blocks, "Kickoff").map(blockText)).toEqual(["Body"]);
    expect(noteBody([p("Other"), p("Body")], "Kickoff").map(blockText)).toEqual(["Other", "Body"]);
  });

  it("collapses the title and the page's name", () => {
    const note = shapePinnedNote({
      id: "n1",
      title: "  Kickoff\n notes ",
      folder: "   ",
      archived: false,
      blocks: [p("Body")],
    });
    expect(note.title).toBe("Kickoff notes");
    expect(note.folder).toBeNull();
  });

  it("view only or an archived note can't tick", () => {
    expect(canTick(true, { archived: false })).toBe(true);
    expect(canTick(false, { archived: false })).toBe(false);
    expect(canTick(true, { archived: true })).toBe(false);
  });

  it("shows a tick over the read until the next one", () => {
    const blocks = [check(0, "A"), check(1, "B", true), p("C")];
    const ticked = withTicks(
      blocks,
      new Map([
        [0, true],
        [1, false],
      ]),
    );
    expect(ticked.map((b) => (b.kind === "check" ? b.checked : null))).toEqual([true, false, null]);
    expect(withTicks(blocks, new Map())).toBe(blocks);
  });
});

describe("columns", () => {
  it("is one column up to 720 px, then more, never wider than 720 or more than four", () => {
    expect(noteColumns(330)).toEqual({ count: 1, width: 330 });
    expect(noteColumns(720)).toEqual({ count: 1, width: 720 });
    expect(noteColumns(721).count).toBe(2);
    expect(noteColumns(1480)).toEqual({ count: 2, width: 720 });
    expect(noteColumns(1500)).toEqual({ count: 3, width: 473 });
    const wide = noteColumns(5000);
    expect(wide.count).toBe(4);
  });
});

describe("the flow", () => {
  const items = (...hs: [FlowItem["kind"], number][]): FlowItem[] =>
    hs.map(([kind, height]) => ({ kind, height }));

  it("keeps everything when it fits, with no Continues line", () => {
    const flow = flowNote(items(["p", 42], ["h", 21], ["li", 21]), 1, 200);
    expect(flow).toEqual({ columns: [[0, 1, 2]], cut: null, more: false });
  });

  it("cuts the last paragraph at a whole line and keeps room for Continues", () => {
    // 21 + 4 + 105: the paragraph has 2 whole lines in 100 - 28 - 25.
    const flow = flowNote(items(["li", 21], ["p", 105]), 1, 100);
    expect(flow.more).toBe(true);
    expect(flow.cut).toEqual({
      index: 1,
      lines: Math.floor((100 - CONTINUES_H - 21 - 4) / NOTE_LINE_H),
    });
    expect(flow.columns).toEqual([[0, 1]]);
  });

  it("never ends a column on a heading", () => {
    const flow = flowNote(items(["p", 63], ["h", 21], ["li", 21], ["li", 21]), 2, 100);
    expect(flow.columns[0]).toEqual([0]);
    expect(flow.columns[1]?.[0]).toBe(1);
  });

  it("cuts a block taller than a whole column instead of leaving it empty", () => {
    const flow = flowNote(items(["check", 400], ["p", 21]), 1, 200);
    expect(flow.columns[0]).toEqual([0]);
    expect(flow.cut?.index).toBe(0);
    expect(flow.cut?.lines).toBe(Math.floor((200 - CONTINUES_H) / NOTE_LINE_H));
    expect(flow.more).toBe(true);
  });

  it("fills columns top to bottom", () => {
    const flow = flowNote(items(["p", 84], ["p", 84], ["p", 84]), 2, 180);
    expect(flow.columns).toEqual([[0, 1], [2]]);
    expect(flow.more).toBe(false);
  });
});

// ── Notes' document ─────────────────────────────────────────────────────────

const NOTE_MD = [
  "Kickoff",
  "",
  "Jonas wants it **live** before [spring](https://example.com/spring).",
  "",
  "## This week",
  "",
  "- [ ] Send the scope",
  "- [x] Collect the brand files",
  "- [ ] Send the scope",
  "",
  "- Keep the domain",
  "",
  "> A quote",
  "",
  "```",
  "redirect /blog",
  "```",
].join("\n");

function docOf(markdown: string): Y.Doc {
  const built = buildDocStateFromMarkdown(NOTE_ID, markdown);
  if (!built) throw new Error("nothing built");
  return docFromPull(built.docStateB64, []);
}

describe("reading a note's document", () => {
  it("walks it into blocks, links kept as spans, checklist items numbered", () => {
    const blocks = readPinnedBlocks(docOf(NOTE_MD));
    expect(blocks.map((b) => b.kind)).toEqual([
      "p",
      "p",
      "h",
      "check",
      "check",
      "check",
      "li",
      "quote",
      "code",
    ]);
    const para = blocks[1];
    expect(para && "spans" in para ? para.spans : null).toEqual([
      { text: "Jonas wants it live before " },
      { text: "spring", href: "https://example.com/spring" },
      { text: "." },
    ]);
    const checks = blocks.filter((b) => b.kind === "check");
    expect(checks.map((b) => (b.kind === "check" ? [b.index, b.checked] : null))).toEqual([
      [0, false],
      [1, true],
      [2, false],
    ]);
  });

  it("reads a body-only note from its markdown the same way", () => {
    const fromDoc = readPinnedBlocks(docOf(NOTE_MD));
    expect(pinnedBlocksFromMarkdown(NOTE_MD)).toEqual(fromDoc);
  });

  it("an empty document has nothing", () => {
    const doc = docFromPull(null, []);
    expect(docHasContent(doc)).toBe(false);
    expect(readPinnedBlocks(doc)).toEqual([]);
  });

  it("skips an update Yjs can't read", () => {
    const built = buildDocStateFromMarkdown(NOTE_ID, NOTE_MD);
    const doc = docFromPull(built?.docStateB64 ?? null, ["bm90IGEgeWpzIHVwZGF0ZQ=="]);
    expect(readPinnedBlocks(doc).length).toBeGreaterThan(0);
  });
});

describe("ticking a checklist item", () => {
  it("sets the item and returns only its own update, with fresh bodies", () => {
    const doc = docOf(NOTE_MD);
    const before = Y.encodeStateAsUpdate(doc);
    const result = tickInDoc(doc, { index: 0, text: "Send the scope", checked: true });
    expect(result.found).toBe(true);
    expect(result.update).not.toBeNull();
    expect(result.bodyMd).toContain("- [x] Send the scope");

    // Another copy of the note takes the update and reads the tick.
    const other = new Y.Doc();
    Y.applyUpdate(other, before);
    Y.applyUpdate(other, result.update as Uint8Array);
    const checks = readPinnedBlocks(other).filter((b) => b.kind === "check");
    expect(checks.map((b) => (b.kind === "check" ? b.checked : null))).toEqual([true, true, false]);
  });

  it("unticks, and does nothing when it's already so", () => {
    const doc = docOf(NOTE_MD);
    const off = tickInDoc(doc, { index: 1, text: "Collect the brand files", checked: false });
    expect(off.found).toBe(true);
    expect(off.bodyMd).toContain("- [ ] Collect the brand files");
    const again = tickInDoc(doc, { index: 1, text: "Collect the brand files", checked: false });
    expect(again).toMatchObject({ found: true, update: null });
  });

  it("finds a moved item by its text when that text is only once in the note", () => {
    const doc = docOf(NOTE_MD.replace("- [ ] Send the scope\n", ""));
    const result = tickInDoc(doc, { index: 5, text: "Collect the brand files", checked: false });
    expect(result.found).toBe(true);
  });

  it("refuses an item that changed, or one it can't tell apart", () => {
    const doc = docOf(NOTE_MD);
    expect(tickInDoc(doc, { index: 1, text: "Something else", checked: true })).toMatchObject({
      found: false,
      update: null,
    });
    // Two items say "Send the scope": the place must match.
    expect(tickInDoc(doc, { index: 1, text: "Send the scope", checked: true }).found).toBe(false);
    expect(tickInDoc(doc, { index: 2, text: "Send the scope", checked: true }).found).toBe(true);
  });
});

// "Make a note" (CF-11, call 22): the note built from messages: the From
// chip, each message's author and time, its words quoted with their chips
// (no titles stored; people as "@Name" text), and a count of files that
// weren't copied.

import { describe, expect, it } from "@rstest/core";

import { parseStored } from "../markup-v2";
import { buildMessagesNote, filesLine } from "./note-doc";
import { noteTitle } from "./task-words";

const NOTE = "00000000-0000-4000-8000-00000000a001";
const CHANNEL = "00000000-0000-4000-8000-00000000c001";
const TASK = "00000000-0000-4000-8000-00000000d001";
const PERSON = "00000000-0000-4000-8000-00000000e001";

describe("the note's content", () => {
  it("opens with From and the conversation, then each message quoted", () => {
    const built = buildMessagesNote(NOTE, {
      channelId: CHANNEL,
      messages: [
        {
          author: "Sofia Lind",
          at: "2026-12-08T10:30:00Z",
          blocks: parseStored(`Ask moduo://person/${PERSON} about moduo://task/${TASK} **today**`),
          fileCount: 0,
        },
        {
          author: "Piotr Kos",
          at: "2026-12-08T10:32:00Z",
          blocks: parseStored("- first\n- second"),
          fileCount: 2,
        },
      ],
      mentionText: (type, id) => (type === "person" && id === PERSON ? "@Ola Nowak" : null),
    });
    expect(built).not.toBeNull();
    const md = built?.bodyMd ?? "";
    expect(md.split("\n")[0]).toBe(`From [conversation](moduo://chat_channel/${CHANNEL})`);
    expect(md).toContain("**Sofia Lind**");
    expect(md).toContain(`> Ask @Ola Nowak about [task](moduo://task/${TASK}) **today**`);
    expect(md).toContain("**Piotr Kos**");
    expect(md).toContain("- first\n- second");
    expect(md).toContain("*2 files*");
    // Sofia's line comes before Piotr's.
    expect(md.indexOf("Sofia Lind")).toBeLessThan(md.indexOf("Piotr Kos"));
    expect(built?.bodyText).toContain("Ask");
    expect(built?.docStateB64.length).toBeGreaterThan(0);
  });

  it("is deterministic for one note id (two builds store the same bytes)", () => {
    const source = {
      channelId: CHANNEL,
      messages: [
        { author: "A", at: "2026-12-08T10:30:00Z", blocks: parseStored("hi"), fileCount: 0 },
      ],
      mentionText: () => null,
    };
    expect(buildMessagesNote(NOTE, source)?.docStateB64).toBe(
      buildMessagesNote(NOTE, source)?.docStateB64,
    );
  });

  it("names files in words", () => {
    expect(filesLine(1)).toBe("1 file");
    expect(filesLine(3)).toBe("3 files");
  });
});

describe("the note's title", () => {
  it("is the conversation and the first message's date, with no middle dot", () => {
    const title = noteTitle("acme", "2026-12-08T10:30:00Z");
    expect(title.startsWith("acme, ")).toBe(true);
    expect(title).toContain("2026");
    expect(title).not.toContain("·");
  });
});

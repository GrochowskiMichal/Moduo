// SN-7 · pill undo, quotes, pasted text (Search and New §4.1 item 5, AC21,
// call 38 a): an undone part stays words where it was, quoted words never
// parse and lose their quotes, and pasted text isn't read.

import { describe, expect, it } from "@rstest/core";

import { EMPTY_DRAFT, storableDraft } from "../capture/capture-draft";
import {
  captureDates,
  resolveTitle,
  type TitleSegment,
  undoToken,
  undoWords,
} from "./capture-tokens";

// Wednesday 16 December 2026, 10:00 local.
const WED_10AM = new Date(2026, 11, 16, 10, 0, 0, 0);
const read = (segments: TitleSegment[]) => resolveTitle(segments, { now: WED_10AM });

describe("pill undo", () => {
  it("undone date words stay words there, and nothing is read from them", () => {
    const segments: TitleSegment[] = [{ text: "Raport do piątku o 15" }];
    const before = read(segments);
    expect(before.title).toBe("Raport");
    expect(before.phrases).toEqual(["do piątku o 15"]);
    const [start, end] = before.highlights[0];
    const undone = undoWords(segments, 0, start, end);
    expect(undone).toEqual([{ text: "Raport " }, { text: "do piątku o 15", literal: true }]);
    const after = read(undone);
    expect(after.title).toBe("Raport do piątku o 15");
    expect(after.highlights).toEqual([]);
    expect(captureDates(after)).toEqual({
      dueDay: null,
      dueTime: null,
      scheduledAt: null,
      recurrence: null,
    });
  });

  it("the same words typed again later are read again", () => {
    const undone = undoWords([{ text: "Zdjęcia jutro" }], 0, 8, 13);
    const typedOn: TitleSegment[] = [...undone, { text: " oddaj jutro" }];
    const r = read(typedOn);
    expect(r.title).toBe("Zdjęcia jutro oddaj");
    expect(captureDates(r).dueDay).toBe("2026-12-17");
  });

  it("an undone token goes back as its words, and a date token's words aren't read", () => {
    const segments: TitleSegment[] = [
      { text: "Call " },
      { token: { kind: "person", userId: "u-ana", label: "Ana Lee" } },
      { text: " " },
      { token: { kind: "due", day: "2026-12-17", label: "Tomorrow" } },
    ];
    expect(read(segments).single.person?.userId).toBe("u-ana");
    const noPerson = undoToken(segments, 1);
    expect(noPerson[1]).toEqual({ text: "@Ana Lee", literal: true });
    expect(read(noPerson).single.person).toBeUndefined();
    expect(read(noPerson).title).toBe("Call @Ana Lee");
    const noDue = undoToken(segments, 3);
    const r = read(noDue);
    expect(r.title).toBe("Call Tomorrow");
    expect(captureDates(r).dueDay).toBeNull();
  });

  it("undo never touches literal words or the wrong kind of segment", () => {
    const segments: TitleSegment[] = [{ text: "jutro", literal: true }];
    expect(undoWords(segments, 0, 0, 5)).toEqual(segments);
    expect(undoToken([{ text: "a" }], 0)).toEqual([{ text: "a" }]);
  });

  it("an undone part survives the draft on the device", () => {
    const segments = undoWords([{ text: "Basen jutro" }], 0, 6, 11);
    const stored = storableDraft({ ...EMPTY_DRAFT, segments });
    expect(stored.segments).toEqual([{ text: "Basen " }, { text: "jutro", literal: true }]);
    expect(read(stored.segments).title).toBe("Basen jutro");
  });
});

describe("quotes keep words literal", () => {
  it("quoted words never parse, and the quotes leave the title", () => {
    for (const [text, title] of [
      ["“Friday” photos", "Friday photos"],
      ['"Friday" photos', "Friday photos"],
      ["Zdjęcia „piątek”", "Zdjęcia piątek"],
      ["Film «jutro»", "Film jutro"],
      ['Read "tomorrow 3pm"', "Read tomorrow 3pm"],
    ] as const) {
      const r = read([{ text }]);
      expect([text, r.title, r.highlights, captureDates(r).dueDay]).toEqual([
        text,
        title,
        [],
        null,
      ]);
    }
  });

  it("words outside the quotes are still read", () => {
    const r = read([{ text: "Print “Friday” flyers jutro" }]);
    expect(r.title).toBe("Print Friday flyers");
    expect(captureDates(r).dueDay).toBe("2026-12-17");
  });

  it("a lone quote mark is just a character", () => {
    const r = read([{ text: 'He said "hi jutro' }]);
    expect(r.title).toBe('He said "hi');
    expect(captureDates(r).dueDay).toBe("2026-12-17");
  });

  it("quotes go even when a token sets the date", () => {
    const r = read([
      { text: "“Friday” photos " },
      { token: { kind: "due", day: "2026-12-20", label: "Sun" } },
    ]);
    expect(r.title).toBe("Friday photos");
    expect(captureDates(r).dueDay).toBe("2026-12-20");
  });

  it("an emoji before the quotes doesn't shift which marks leave", () => {
    const r = read([
      { text: '🎉 "Friday" party ' },
      { token: { kind: "due", day: "2026-12-20", label: "Sun" } },
    ]);
    expect(r.title).toBe("🎉 Friday party");
  });
});

describe("pasted text isn't parsed", () => {
  it("a pasted run stays words; what you type around it is read", () => {
    const r = read([
      { text: "Odpowiedz: " },
      { text: "Spotkajmy się jutro o 15, ok?", literal: true },
      { text: " pt" },
    ]);
    expect(r.title).toBe("Odpowiedz: Spotkajmy się jutro o 15, ok?");
    expect(captureDates(r).dueDay).toBe("2026-12-18");
    expect(captureDates(r).scheduledAt).toBeNull();
  });

  it("quotes inside pasted text stay as they were", () => {
    const r = read([{ text: 'He said "see you jutro"', literal: true }]);
    expect(r.title).toBe('He said "see you jutro"');
    expect(r.highlights).toEqual([]);
  });
});

describe("a deadline's time", () => {
  it('"do piątku o 15" gives the due day and its time', () => {
    const r = read([
      { text: "Wyślij ofertę Acme do piątku o 15 " },
      {
        token: { kind: "tag", tagId: "t-b", label: "billing" },
      },
    ]);
    expect(r.title).toBe("Wyślij ofertę Acme");
    expect(captureDates(r)).toEqual({
      dueDay: "2026-12-18",
      dueTime: "15:00",
      scheduledAt: null,
      recurrence: null,
    });
  });
});

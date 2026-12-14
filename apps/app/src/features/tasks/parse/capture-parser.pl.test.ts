// SN-7 · Polish and English together (Search and New §4.4, AC32, call 37 a):
// both languages in one sentence, 24-hour first; "do"/"by" + a day is a
// deadline; a bare time is its next occurrence; after midnight "tomorrow" is
// the day that's coming.

import { describe, expect, it } from "@rstest/core";

import { parseCapture } from "./capture-parser";

// Wednesday 16 December 2026, 10:00 local.
const WED_10AM = new Date(2026, 11, 16, 10, 0, 0, 0);

const at = (iso: string | null) => (iso ? new Date(iso) : null);
/** The local day of a parsed instant as "M-D" (month 1-based). */
const md = (iso: string | null) => {
  const d = at(iso);
  return d ? `${d.getMonth() + 1}-${d.getDate()}` : null;
};
const hm = (iso: string | null) => {
  const d = at(iso);
  return d ? `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}` : null;
};

describe("Polish day words", () => {
  it("dziś, jutro and pojutrze, with or without Polish letters", () => {
    for (const [text, day] of [
      ["Zadzwoń do Anny dziś", "12-16"],
      ["Zadzwoń do Anny dzis", "12-16"],
      ["Zadzwoń do Anny dzisiaj", "12-16"],
      ["Zadzwoń do Anny jutro", "12-17"],
      ["Zadzwoń do Anny pojutrze", "12-18"],
    ] as const) {
      const p = parseCapture(text, WED_10AM);
      expect([text, md(p.dueDate)]).toEqual([text, day]);
      expect(p.title).toBe("Zadzwoń do Anny");
      expect(p.scheduledAt).toBeNull();
    }
  });

  it("pon … ndz are the next one, today included", () => {
    for (const [word, day] of [
      ["pon", "12-21"],
      ["wt", "12-22"],
      ["śr", "12-16"],
      ["sr", "12-16"],
      ["czw", "12-17"],
      ["pt", "12-18"],
      ["sob", "12-19"],
      ["ndz", "12-20"],
    ] as const) {
      const p = parseCapture(`Raport ${word}`, WED_10AM);
      expect([word, md(p.dueDate), p.title]).toEqual([word, day, "Raport"]);
    }
  });

  it("full day names in their cases, and their leading words, leave the title", () => {
    for (const text of [
      "Wyślij raport piątek",
      "Wyślij raport w piątek",
      "Wyślij raport w piatek",
      "Wyślij raport do piątku",
      "Wyślij raport na piątek",
    ]) {
      const p = parseCapture(text, WED_10AM);
      expect([text, md(p.dueDate), p.title]).toEqual([text, "12-18", "Wyślij raport"]);
    }
    for (const [text, day] of [
      ["Basen we środę", "12-16"],
      ["Basen w srode", "12-16"],
      ["Basen w sobotę", "12-19"],
      ["Basen w niedzielę", "12-20"],
      ["Basen do niedzieli", "12-20"],
      ["Basen w poniedziałek", "12-21"],
      ["Basen we wtorek", "12-22"],
      ["Basen w czwartek", "12-17"],
    ] as const) {
      const p = parseCapture(text, WED_10AM);
      expect([text, md(p.dueDate), p.title]).toEqual([text, day, "Basen"]);
    }
  });
});

describe("24-hour first", () => {
  it('"o 15", "o 9:30", 15:30 and "jutro 1530" are taken as typed', () => {
    expect(hm(parseCapture("Spotkanie o 15", WED_10AM).scheduledAt)).toBe("15:00");
    expect(md(parseCapture("Spotkanie o 15", WED_10AM).scheduledAt)).toBe("12-16");
    expect(hm(parseCapture("Spotkanie o 15:30", WED_10AM).scheduledAt)).toBe("15:30");
    expect(hm(parseCapture("Spotkanie 15:30", WED_10AM).scheduledAt)).toBe("15:30");
    const jutro = parseCapture("Spotkanie jutro 1530", WED_10AM);
    expect([md(jutro.scheduledAt), hm(jutro.scheduledAt), jutro.title]).toEqual([
      "12-17",
      "15:30",
      "Spotkanie",
    ]);
    expect(hm(parseCapture("Spotkanie o 1530", WED_10AM).scheduledAt)).toBe("15:30");
    expect(hm(parseCapture("Call at 1530", WED_10AM).scheduledAt)).toBe("15:30");
  });

  it('a bare time is its next occurrence: "o 9" at 10:00 is tomorrow at 9, "o 3" is 03:00', () => {
    const nine = parseCapture("Standup o 9", WED_10AM);
    expect([md(nine.scheduledAt), hm(nine.scheduledAt), nine.title]).toEqual([
      "12-17",
      "9:00",
      "Standup",
    ]);
    const three = parseCapture("Pobudka o 3", WED_10AM);
    expect([md(three.scheduledAt), hm(three.scheduledAt)]).toEqual(["12-17", "3:00"]);
  });

  it("a day and a time read together, in either language or both", () => {
    for (const text of [
      "Call Anna jutro o 15",
      "Call Anna tomorrow o 15",
      "Call Anna jutro at 3pm",
      "Call Anna tomorrow 15:00",
      "Call Anna w czwartek o 15",
      "Call Anna thu o 15",
    ]) {
      const p = parseCapture(text, WED_10AM);
      expect([text, md(p.scheduledAt), hm(p.scheduledAt), p.title, p.dueDate]).toEqual([
        text,
        "12-17",
        "15:00",
        "Call Anna",
        null,
      ]);
    }
  });
});

describe("do / by + a day is the deadline", () => {
  it('"do piątku o 15" is due Friday at 15:00, and the frame\'s sentence keeps its #tag', () => {
    const p = parseCapture("Wyślij ofertę Acme do piątku o 15 #billing", WED_10AM);
    expect(p.title).toBe("Wyślij ofertę Acme #billing");
    expect(md(p.dueDate)).toBe("12-18");
    expect(p.dueTime).toBe("15:00");
    expect(p.scheduledAt).toBeNull();
  });

  it('"by Friday 3pm" is due Friday at 15:00; "w piątek o 15" schedules', () => {
    const by = parseCapture("Send the quote by Friday 3pm", WED_10AM);
    expect([by.title, md(by.dueDate), by.dueTime, by.scheduledAt]).toEqual([
      "Send the quote",
      "12-18",
      "15:00",
      null,
    ]);
    const w = parseCapture("Wyślij ofertę w piątek o 15", WED_10AM);
    expect([w.title, md(w.scheduledAt), hm(w.scheduledAt), w.dueDate, w.dueTime]).toEqual([
      "Wyślij ofertę",
      "12-18",
      "15:00",
      null,
      null,
    ]);
  });

  it("a deadline without a time is a due day with no time", () => {
    const p = parseCapture("Faktura do jutra", WED_10AM);
    expect([md(p.dueDate), p.dueTime, p.title]).toEqual(["12-17", null, "Faktura"]);
    const d = parseCapture("Faktura do piątku", WED_10AM);
    expect([md(d.dueDate), d.dueTime, d.title]).toEqual(["12-18", null, "Faktura"]);
  });
});

describe("dates and counts", () => {
  it('"25.12." is its next one; a day gone this year is next year\'s; a year is taken as typed', () => {
    const xmas = parseCapture("Prezenty 25.12.", WED_10AM);
    expect([at(xmas.dueDate)?.getFullYear(), md(xmas.dueDate), xmas.title]).toEqual([
      2026,
      "12-25",
      "Prezenty",
    ]);
    const gone = parseCapture("Rocznica 10.12.", WED_10AM);
    expect([at(gone.dueDate)?.getFullYear(), md(gone.dueDate)]).toEqual([2027, "12-10"]);
    const typed = parseCapture("Urlop 3.1.2027", WED_10AM);
    expect([at(typed.dueDate)?.getFullYear(), md(typed.dueDate)]).toEqual([2027, "1-3"]);
    const due = parseCapture("Zeznanie do 30.4.", WED_10AM);
    expect([md(due.dueDate), due.title]).toEqual(["4-30", "Zeznanie"]);
  });

  it('"za 3 dni", "za tydzień", "za 2 tygodnie" and "in 3 days"', () => {
    for (const [text, day] of [
      ["Oddzwoń za 3 dni", "12-19"],
      ["Oddzwoń za 1 dzień", "12-17"],
      ["Oddzwoń za dzień", "12-17"],
      ["Oddzwoń za tydzień", "12-23"],
      ["Oddzwoń za 2 tygodnie", "12-30"],
      ["Oddzwoń za 5 tygodni", "1-20"],
      ["Oddzwoń in 3 days", "12-19"],
    ] as const) {
      const p = parseCapture(text, WED_10AM);
      expect([text, md(p.dueDate), p.title]).toEqual([text, day, "Oddzwoń"]);
    }
  });
});

describe("after midnight", () => {
  it('at 00:30 "tomorrow" and "jutro" mean the day that\'s coming; from 04:00 the next one', () => {
    const late = new Date(2026, 11, 17, 0, 30);
    expect(md(parseCapture("Gym tomorrow", late).dueDate)).toBe("12-17");
    expect(md(parseCapture("Siłownia jutro", late).dueDate)).toBe("12-17");
    expect(md(parseCapture("Gym tomorrow 3pm", late).scheduledAt)).toBe("12-17");
    expect(md(parseCapture("Siłownia pojutrze", late).dueDate)).toBe("12-18");
    expect(md(parseCapture("Siłownia dziś", late).dueDate)).toBe("12-17");
    const morning = new Date(2026, 11, 17, 4, 0);
    expect(md(parseCapture("Gym tomorrow", morning).dueDate)).toBe("12-18");
    expect(md(parseCapture("Siłownia jutro", morning).dueDate)).toBe("12-18");
  });
});

describe("words that only look like dates stay words", () => {
  it("day abbreviations match whole words only", () => {
    for (const text of [
      "Porozmawiaj ze sobą",
      "Ponów płatność",
      "Wtyczka do pt5",
      "Sprawdź ptaki",
      "Kup srebro",
      "Obiad 2nd floor",
    ]) {
      const p = parseCapture(text, WED_10AM);
      expect([text, p.matched, p.title]).toEqual([text, false, text]);
    }
  });

  it('"o" is a preposition unless a time follows it', () => {
    for (const text of ["Rozmowa o pracy", "Zapytaj o 3 projekty", "Notatka o 2 sprawach"]) {
      const p = parseCapture(text, WED_10AM);
      expect([text, p.matched, p.title]).toEqual([text, false, text]);
    }
  });

  it("a bare four-digit number is a time only after a day word", () => {
    for (const text of ["Budget 2025", "Invoice 1045", "Zamów 1200 cegieł"]) {
      const p = parseCapture(text, WED_10AM);
      expect([text, p.matched, p.title]).toEqual([text, false, text]);
    }
    const p = parseCapture("Invoice 1045 jutro", WED_10AM);
    expect([p.title, md(p.dueDate), p.scheduledAt]).toEqual(["Invoice 1045", "12-17", null]);
  });

  it("numbers with dots that aren't a day and a month stay words", () => {
    for (const text of ["Pi to 3.14.", "Wydaj v2.5.", "Wersja 1.2.3"]) {
      const p = parseCapture(text, WED_10AM);
      expect([text, p.matched]).toEqual([text, false]);
    }
  });
});

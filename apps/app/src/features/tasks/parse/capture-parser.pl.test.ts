// SN-7 · Polish and English together (Search and New §4.4, AC32, call 37 a).
// The cases live in fixtures/dates-pl-en.json, shared with Moduo Native's
// parser (SN-N2): both must read every line the same way. Its `rules` say why.

import { afterAll, describe, expect, it } from "@rstest/core";

import { parseCapture } from "./capture-parser";
import fixture from "./fixtures/dates-pl-en.json";

type Case = {
  phrase: string;
  input: string;
  now: string;
  timezone: string;
  expect: { title: string; due: string | null; dueTime: string | null; scheduled: string | null };
};

const pad = (n: number) => String(n).padStart(2, "0");
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localMinute = (d: Date) => `${localDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** "YYYY-MM-DDTHH:MM" as a wall-clock time in the current zone. */
function wallClock(text: string): Date {
  const [day, time] = text.split("T");
  const [y, m, d] = day.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  return new Date(y, m - 1, d, h, min, 0, 0);
}

const originalTz = process.env.TZ;
afterAll(() => {
  process.env.TZ = originalTz;
});

describe("Polish and English dates (fixtures/dates-pl-en.json)", () => {
  it("covers the AC32 phrases", () => {
    const inputs = (fixture.cases as Case[]).map((c) => c.input).join("\n");
    for (const phrase of [
      "dziś",
      "jutro",
      "pojutrze",
      " pt",
      "piątek",
      "do piątku o 15",
      "25.12.",
      "za 3 dni",
      "za tydzień",
      "o 15",
      "1530",
    ]) {
      expect([phrase, inputs.includes(phrase)]).toEqual([phrase, true]);
    }
  });

  for (const c of fixture.cases as Case[]) {
    it(`${c.phrase}: "${c.input}"`, () => {
      process.env.TZ = c.timezone;
      const p = parseCapture(c.input, wallClock(c.now));
      const got = {
        title: p.title,
        due: p.dueDate ? localDay(new Date(p.dueDate)) : null,
        dueTime: p.dueTime,
        scheduled: p.scheduledAt ? localMinute(new Date(p.scheduledAt)) : null,
      };
      expect(got).toEqual(c.expect);
      const read = c.expect.due !== null || c.expect.scheduled !== null;
      expect(p.matched).toBe(read);
    });
  }
});

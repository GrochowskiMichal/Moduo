// Polish and English date words in one sentence (Search and New §4.4, calls
// 37 a and 38 a; SN-7). Chrono has no Polish, so the Polish words live here,
// as matchers both readers share: the task capture parser runs them as chrono
// custom parsers (`dateReader`), and Calendar's composer calls `findDayWords`
// and `findClockWords` directly, so a day typed in either reads the same.
//
// Read 24-hour first: "o 3" is 03:00 and "o 15" is 15:00; "1530" is 15:30
// after a day word or "o"/"at" (never alone: "Budget 2025" stays words).
// "do"/"by" in front of a day marks it as a deadline (`due`). After midnight,
// "tomorrow" and "jutro" mean the day that's coming, not the one after it.
//
// Words match whole: a letter or digit on either side stops them ("sobą",
// "ponów", "2nd"), since JS `\b` only knows ASCII. People often type without
// Polish letters, so "piatek", "sroda" and "dzis" read too.

import * as chrono from "chrono-node";

/** Until this hour, "tomorrow" means the day that's coming (it's still last night). */
export const TOMORROW_CUTOFF_HOUR = 4;

const WORD = "\\p{L}\\p{N}";
const OPEN = `(?<![${WORD}])`;
const CLOSE = `(?![${WORD}])`;

/** Weekday words and the day they name (0 = Sunday), Polish cases included. */
const PL_WEEKDAYS: Record<string, number> = {
  pon: 1,
  poniedziałek: 1,
  poniedziałku: 1,
  poniedzialek: 1,
  poniedzialku: 1,
  wt: 2,
  wtorek: 2,
  wtorku: 2,
  śr: 3,
  sr: 3,
  środa: 3,
  środę: 3,
  środy: 3,
  środzie: 3,
  sroda: 3,
  srode: 3,
  srody: 3,
  srodzie: 3,
  czw: 4,
  czwartek: 4,
  czwartku: 4,
  pt: 5,
  piątek: 5,
  piątku: 5,
  piatek: 5,
  piatku: 5,
  sob: 6,
  sobota: 6,
  sobotę: 6,
  soboty: 6,
  sobocie: 6,
  sobote: 6,
  ndz: 0,
  niedziela: 0,
  niedzielę: 0,
  niedzieli: 0,
  niedziele: 0,
};

const EN_WEEKDAYS: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

/** Days counted from today; "tomorrow" words shift after midnight. */
const PL_RELATIVE: Record<string, number> = {
  dziś: 0,
  dzis: 0,
  dzisiaj: 0,
  jutro: 1,
  // "do jutra", "od pojutrza": the genitive after a preposition.
  jutra: 1,
  pojutrze: 2,
  pojutrza: 2,
};
const EN_RELATIVE: Record<string, number> = { today: 0, tomorrow: 1, tmrw: 1 };

/** Longest first, so "piątku" wins over "pt"-like prefixes in an alternation. */
const alternation = (words: string[]) => [...words].sort((a, b) => b.length - a.length).join("|");

const PL_DAY_WORDS = alternation([...Object.keys(PL_WEEKDAYS), ...Object.keys(PL_RELATIVE)]);
const EN_DAY_WORDS = alternation([...Object.keys(EN_WEEKDAYS), ...Object.keys(EN_RELATIVE)]);

/** The words that only lead into a Polish day ("w piątek", "we środę", "do piątku", "na jutro"). */
const PL_LEAD = "(?:(w|we|na|do)\\s+)?";
const EN_LEAD = "(?:(on|by)\\s+)?";

const PL_DAY_RE = () => new RegExp(`${OPEN}${PL_LEAD}(${PL_DAY_WORDS})${CLOSE}`, "iu");
const EN_DAY_RE = () => new RegExp(`${OPEN}${EN_LEAD}(${EN_DAY_WORDS})${CLOSE}`, "iu");
/**
 * "25.12." (its next occurrence) or "25.12.2027" (a sentence's closing dot
 * after the year belongs to it); the dot after the month is what makes it a date.
 */
const DOTTED_RE = () =>
  new RegExp(
    `(?<![${WORD}.])${PL_LEAD}(\\d{1,2})\\.(\\d{1,2})\\.(?:(\\d{4})\\.?)?(?![${WORD}.])`,
    "iu",
  );
/** "za 3 dni", "za tydzień", "za 2 tygodnie" (English "in 3 days" is chrono's own). */
const IN_DAYS_RE = () =>
  new RegExp(
    `${OPEN}za\\s+(?:(\\d{1,3})\\s+)?(dzień|dzien|dni|dnia|tydzień|tydzien|tygodnie|tygodni)${CLOSE}`,
    "iu",
  );
const IN_DAYS_EN_RE = () => new RegExp(`${OPEN}in\\s+(\\d{1,3})\\s+(days?|weeks?)${CLOSE}`, "iu");

/** A Polish clock: "o 15", "o 9:30", "o 1530" (24-hour, as typed). */
const PL_CLOCK_RE = () =>
  new RegExp(`${OPEN}o\\s+(?:(\\d{1,2})(?::(\\d{2}))?|(\\d{2})(\\d{2}))${CLOSE}`, "iu");
/** "at 1530": the 24-hour form English has no word for. */
const AT_HHMM_RE = () => new RegExp(`${OPEN}at\\s+(\\d{2})(\\d{2})${CLOSE}`, "iu");
/** A bare "1530", read only right after a day word ("jutro 1530"). */
const BARE_HHMM_RE = () => new RegExp(`${OPEN}(\\d{2})(\\d{2})${CLOSE}`, "u");
/** A day word (or a dotted date) ending right before: what lets a bare "1530" be a time. */
const DAY_BEFORE_RE = new RegExp(
  `(?:${OPEN}(?:${PL_DAY_WORDS}|${EN_DAY_WORDS})|\\d{1,2}\\.\\d{1,2}\\.(?:\\d{4})?)\\s*,?\\s+$`,
  "iu",
);

/** "o " ending right before: the preposition "about" ("Napisać o środzie"). */
const ABOUT_BEFORE_RE = new RegExp(`${OPEN}o\\s+$`, "iu");

/**
 * Words that may follow "o 15" and keep it a time. Anything else means "o" was
 * the preposition ("Rozmowa o 3 projektach"), so the number stays a word.
 */
const AFTER_CLOCK_OK = new Set([
  "z",
  "ze",
  "i",
  "a",
  "w",
  "we",
  "do",
  "na",
  "dla",
  "u",
  "przy",
  "przed",
  "po",
  "od",
  "oraz",
  "lub",
  "albo",
  "with",
  "and",
  "for",
  "to",
  "at",
  "on",
  "in",
  "or",
  "by",
  "rano",
  "wieczorem",
  "jutro",
  "dziś",
  "dzis",
  "dzisiaj",
  "pojutrze",
  "today",
  "tomorrow",
  "tmrw",
]);

/** Polish day abbreviations that are also English words ("pt", "sr", "sob"). */
const AMBIGUOUS_ABBREVIATIONS = new Set(["pt", "sr", "sob"]);

/** Polish words that may follow "pt", "sr" or "sob" and keep it a day ("Spotkanie pt z Anną"). */
const AFTER_ABBREVIATION_OK = new Set([
  "z",
  "ze",
  "i",
  "w",
  "we",
  "do",
  "na",
  "dla",
  "u",
  "przy",
  "przed",
  "po",
  "od",
  "oraz",
  "lub",
  "albo",
  "rano",
  "wieczorem",
]);

/** Does an unled "pt", "sr" or "sob" end where a day can (not before an English word)? */
function abbreviationEndsWell(text: string, end: number): boolean {
  const rest = text.slice(end);
  // The end, or punctuation or a number next ("pt, potem", "pt 15:00").
  if (/^\s*$/u.test(rest) || /^\s*[^\p{L}\s]/u.test(rest)) return true;
  const next = /^\s*([\p{L}]+)/u.exec(rest);
  const word = next ? next[1].toLowerCase() : "";
  // "pt o 15": a Polish clock.
  if (word === "o" && /^\s*o\s+\d/u.test(rest)) return true;
  return AFTER_ABBREVIATION_OK.has(word);
}

function midnight(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function plusDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** Days to add for a relative word ("jutro" is 0 at 00:30: the day that's coming). */
function relativeDays(n: number, now: Date): number {
  return n >= 1 && now.getHours() < TOMORROW_CUTOFF_HOUR ? n - 1 : n;
}

/** The next `weekday` from today, today included (as chrono reads "friday"). */
function nextWeekday(weekday: number, now: Date): Date {
  const today = midnight(now);
  return plusDays(today, (weekday - today.getDay() + 7) % 7);
}

/** A day typed in words: where it is, the day it names, and whether it's a deadline. */
export type DayWord = {
  start: number;
  end: number;
  /** Local midnight of the day. */
  day: Date;
  /** "do piątku", "by Friday": the day is a deadline. */
  due: boolean;
  /** The weekday it named, when it named one. */
  weekday: number | null;
};

/** A clock time typed in words: "o 15", "o 9:30", "jutro 1530", "at 1530". */
export type ClockWord = { start: number; end: number; hour: number; minute: number };

type Matcher<T> = {
  re: () => RegExp;
  read: (m: RegExpExecArray, text: string, now: Date) => T | null;
};

const isDue = (lead: string | undefined) => !!lead && /^(do|by)$/i.test(lead);

const plDay: Matcher<Omit<DayWord, "start" | "end">> = {
  re: PL_DAY_RE,
  read: (m, text, now) => {
    const word = m[2].toLowerCase();
    // "o środzie", "o piątku": "about" Wednesday, not a date.
    if (!m[1] && ABOUT_BEFORE_RE.test(text.slice(0, m.index))) return null;
    if (word in PL_RELATIVE) {
      return {
        day: plusDays(midnight(now), relativeDays(PL_RELATIVE[word], now)),
        due: isDue(m[1]),
        weekday: null,
      };
    }
    // "PT", "Sr." and "WT" are English words: the two-letter abbreviations read only in lowercase.
    if (word.length === 2 && m[2] !== word) return null;
    // "a pt session", "the sr designer", "a sob story": English words, unless led ("w pt")
    // or nothing but an ending, a number, a time or a Polish joining word follows (SN-8).
    if (!m[1] && AMBIGUOUS_ABBREVIATIONS.has(word)) {
      if (!abbreviationEndsWell(text, (m.index ?? 0) + m[0].length)) return null;
    }
    const weekday = PL_WEEKDAYS[word];
    return { day: nextWeekday(weekday, now), due: isDue(m[1]), weekday };
  },
};

const enDay: Matcher<Omit<DayWord, "start" | "end">> = {
  re: EN_DAY_RE,
  read: (m, _text, now) => {
    const word = m[2].toLowerCase();
    if (word in EN_RELATIVE) {
      return {
        day: plusDays(midnight(now), relativeDays(EN_RELATIVE[word], now)),
        due: isDue(m[1]),
        weekday: null,
      };
    }
    const weekday = EN_WEEKDAYS[word];
    return { day: nextWeekday(weekday, now), due: isDue(m[1]), weekday };
  },
};

const dotted: Matcher<Omit<DayWord, "start" | "end">> = {
  re: DOTTED_RE,
  read: (m, _text, now) => {
    const date = Number(m[2]);
    const month = Number(m[3]) - 1;
    const typedYear = m[4] ? Number(m[4]) : null;
    const today = midnight(now);
    const on = (year: number) => {
      const d = new Date(year, month, date);
      return d.getMonth() === month && d.getDate() === date ? d : null;
    };
    let day = on(typedYear ?? today.getFullYear());
    if (!day) return null;
    // Without a year it's the next one: today counts, a day gone is next year's.
    if (typedYear === null && day < today) day = on(today.getFullYear() + 1);
    if (!day) return null;
    return { day, due: isDue(m[1]), weekday: null };
  },
};

const inDays: Matcher<Omit<DayWord, "start" | "end">> = {
  re: IN_DAYS_RE,
  read: (m, _text, now) => {
    const unit = m[2].toLowerCase();
    const n = m[1] ? Number(m[1]) : 1;
    // "za dni" and "za tygodnie" need their number; "za tydzień" and "za dzień" don't.
    if (!m[1] && !/^(dzień|dzien|tydzień|tydzien)$/.test(unit)) return null;
    const days = unit.startsWith("ty") ? n * 7 : n;
    return { day: plusDays(midnight(now), days), due: false, weekday: null };
  },
};

const inDaysEn: Matcher<Omit<DayWord, "start" | "end">> = {
  re: IN_DAYS_EN_RE,
  read: (m, _text, now) => {
    const n = Number(m[1]);
    const days = /^week/i.test(m[2]) ? n * 7 : n;
    return { day: plusDays(midnight(now), days), due: false, weekday: null };
  },
};

const validClock = (hour: number, minute: number) =>
  hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59;

/** Is "o 15" followed by something a time can be followed by? */
function clockEndsWell(text: string, end: number): boolean {
  const next = /^\s*([\p{L}]+)/u.exec(text.slice(end));
  if (!next) return true;
  const word = next[1].toLowerCase();
  if (AFTER_CLOCK_OK.has(word)) return true;
  return new RegExp(`^(?:${PL_DAY_WORDS}|${EN_DAY_WORDS})$`, "iu").test(word);
}

const plClock: Matcher<Omit<ClockWord, "start" | "end">> = {
  re: PL_CLOCK_RE,
  read: (m, text) => {
    const hour = Number(m[1] ?? m[3]);
    const minute = Number(m[2] ?? m[4] ?? 0);
    if (!validClock(hour, minute)) return null;
    // A time for sure with colon minutes ("o 9:30"), or an hour from 7 at the
    // start or right after a day word ("Jutro o 15 dentysta"). Otherwise what
    // follows decides: "o 3 projekty", "Prośba o 2000 zł" are words.
    const colonMinutes = m[2] !== undefined;
    const before = text.slice(0, m.index);
    const placed = /^\s*$/.test(before) || DAY_BEFORE_RE.test(before);
    const sure = colonMinutes || (placed && m[1] !== undefined && hour >= 7);
    if (!sure && !clockEndsWell(text, m.index + m[0].length)) return null;
    return { hour, minute };
  },
};

const atHhmm: Matcher<Omit<ClockWord, "start" | "end">> = {
  re: AT_HHMM_RE,
  read: (m) => {
    const hour = Number(m[1]);
    const minute = Number(m[2]);
    return validClock(hour, minute) ? { hour, minute } : null;
  },
};

const bareHhmm: Matcher<Omit<ClockWord, "start" | "end">> = {
  re: BARE_HHMM_RE,
  read: (m, text, now) => {
    const hour = Number(m[1]);
    const minute = Number(m[2]);
    if (!validClock(hour, minute)) return null;
    // "jutro 2025": last year, this year or next year is a year, not 20:25 (SN-8).
    if (Math.abs(hour * 100 + minute - now.getFullYear()) <= 1) return null;
    return DAY_BEFORE_RE.test(text.slice(0, m.index)) ? { hour, minute } : null;
  },
};

/** Every match of one matcher in `text`, left to right. */
function scan<T>(
  matcher: Matcher<T>,
  text: string,
  now: Date,
): Array<T & { start: number; end: number }> {
  const out: Array<T & { start: number; end: number }> = [];
  const re = new RegExp(matcher.re().source, `${matcher.re().flags}g`);
  for (const m of text.matchAll(re)) {
    const read = matcher.read(m as RegExpExecArray, text, now);
    if (read) out.push({ ...read, start: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
  }
  return out;
}

/** Keep the first of overlapping hits (the list sorted by start). */
function firstOfOverlaps<T extends { start: number; end: number }>(hits: T[]): T[] {
  const sorted = [...hits].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: T[] = [];
  for (const hit of sorted) {
    const last = out[out.length - 1];
    if (!last || hit.start >= last.end) out.push(hit);
  }
  return out;
}

/**
 * The days `text` names, left to right: Polish day words in their cases,
 * dotted dates, "za 3 dni"; with `english`, English day words and "in 3 days"
 * too (chrono reads those for tasks; Calendar's composer asks for them here).
 */
export function findDayWords(text: string, now: Date, opts: { english?: boolean } = {}): DayWord[] {
  const matchers = [plDay, dotted, inDays, ...(opts.english ? [enDay, inDaysEn] : [])];
  return firstOfOverlaps(matchers.flatMap((m) => scan(m, text, now)));
}

/** The clock times `text` names in the 24-hour forms: "o 15", "o 9:30", "jutro 1530", "at 1530". */
export function findClockWords(text: string): ClockWord[] {
  const now = new Date();
  return firstOfOverlaps([plClock, atHhmm, bareHhmm].flatMap((m) => scan(m, text, now)));
}

// ── as chrono parsers, for the task capture parser ─────────────────────────

/** Does the match start a word in the full text (chrono re-runs a pattern on a slice)? */
function startsWord(context: chrono.ParsingContext, index: number): boolean {
  return index === 0 || !new RegExp(`[${WORD}]`, "u").test(context.text[index - 1] ?? "");
}

function dayParser(matcher: Matcher<Omit<DayWord, "start" | "end">>): chrono.Parser {
  return {
    pattern: () => matcher.re(),
    extract: (context, found) => {
      // chrono sets the index on every match it hands a parser.
      const match = found as RegExpExecArray;
      if (!startsWord(context, match.index)) return null;
      const read = matcher.read(match, context.text, context.refDate);
      if (!read) return null;
      const components = context.createParsingComponents();
      components.assign("day", read.day.getDate());
      components.assign("month", read.day.getMonth() + 1);
      components.assign("year", read.day.getFullYear());
      if (read.weekday !== null) components.assign("weekday", read.weekday);
      return components;
    },
  };
}

function clockParser(matcher: Matcher<Omit<ClockWord, "start" | "end">>): chrono.Parser {
  return {
    pattern: () => matcher.re(),
    extract: (context, found) => {
      // chrono sets the index on every match it hands a parser.
      const match = found as RegExpExecArray;
      if (!startsWord(context, match.index)) return null;
      const read = matcher.read(match, context.text, context.refDate);
      if (!read) return null;
      const components = context.createParsingComponents();
      components.assign("hour", read.hour);
      components.assign("minute", read.minute);
      // Typed in 24 hours: the reader takes it as it is ("o 3" is 03:00).
      components.assign("meridiem", read.hour >= 12 ? chrono.Meridiem.PM : chrono.Meridiem.AM);
      return components;
    },
  };
}

/** chrono's own "tomorrow" (English), moved to the coming day after midnight. */
const tomorrowAfterMidnight: chrono.Refiner = {
  refine: (context, results) => {
    if (context.refDate.getHours() >= TOMORROW_CUTOFF_HOUR) return results;
    for (const result of results) {
      if (!/(?:^|\s)(?:tomorrow|tmrw|tmr)(?=\s|$)/i.test(result.text)) continue;
      // A calendar day back, not 24 hours: the night clocks change has 23 or 25.
      const day = new Date(
        result.start.get("year") ?? 0,
        (result.start.get("month") ?? 1) - 1,
        (result.start.get("day") ?? 1) - 1,
      );
      result.start.assign("day", day.getDate());
      result.start.assign("month", day.getMonth() + 1);
      result.start.assign("year", day.getFullYear());
    }
    return results;
  },
};

/** A Polish weekday word with no dotted date in the same phrase ("w środę o 8"). */
function namesPolishWeekdayAlone(phrase: string): boolean {
  const day = PL_DAY_RE().exec(phrase);
  if (!day || day[2].toLowerCase() in PL_RELATIVE) return false;
  return !/\d{1,2}\.\d{1,2}\./u.test(phrase);
}

/**
 * Today's weekday with a time already gone is next week's ("w środę o 8" at
 * 10:00 on a Wednesday), as chrono already reads "wednesday 8am".
 */
const weekdayTimePassed: chrono.Refiner = {
  refine: (context, results) => {
    const ref = context.refDate;
    for (const result of results) {
      const start = result.start;
      if (!start.isCertain("weekday") || !start.isCertain("hour")) continue;
      // Only a Polish weekday named alone: chrono already moves English ones,
      // and a date typed in full ("16.12.2026", "Dec 16 2026") is as typed.
      if (!namesPolishWeekdayAlone(result.text)) continue;
      const at = start.date();
      if (at >= ref || midnight(at).getTime() !== midnight(ref).getTime()) continue;
      const next = plusDays(at, 7);
      start.assign("day", next.getDate());
      start.assign("month", next.getMonth() + 1);
      start.assign("year", next.getFullYear());
    }
    return results;
  },
};

/** English (chrono's casual reader) plus the Polish words and 24-hour forms above. */
export const dateReader: chrono.Chrono = (() => {
  const reader = chrono.casual.clone();
  reader.parsers.unshift(
    dayParser(plDay),
    dayParser(dotted),
    dayParser(inDays),
    clockParser(plClock),
    clockParser(atHhmm),
    clockParser(bareHhmm),
  );
  reader.refiners.push(tomorrowAfterMidnight, weekdayTimePassed);
  return reader;
})();

/** Does a date phrase say it's a deadline ("do piątku", "by Friday 3pm")? */
export function isDeadline(phrase: string, before: string): boolean {
  return /(?:^|\s)(?:do|by)\s+\S/iu.test(phrase) || /(?:^|\s)(?:do|by)\s+$/iu.test(before);
}

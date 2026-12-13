//! The Tier-1 capture parser (no AI), ported from `apps/app/src/features/tasks/parse/`
//! (`capture-parser.ts`, `capture-tokens.ts`, `paste-list.ts`; NT-28). It reads one typed line:
//! a clock time or a due date, a repeat, the `/today`-family commands, and the title without them.
//! People, teams, tags, priority and the rest come in as tokens (`segments_from_line` reads a
//! plain `@name` / `#tag`), and `resolve_title` puts the two together. A pasted list splits into
//! one task per line with `paste_list`.
//!
//! It keeps the words people typed (TV-P0, tasks-v3 AC1.3): only a clear date phrase is read as a
//! date (a day, a weekday or a clock time — never a bare month, so "Send March report" stays
//! whole); a bare hour reads as daytime ("at 5" is 5 PM); and a date typed with a repeat starts
//! the repeat there. Dates resolve in the zone of the "now" passed in, by hand: no date library.
//!
//! Spans are byte offsets `[start, end)` into the trimmed input (the TypeScript's are UTF-16).

mod dates;
pub mod paste_list;
mod recur;
mod text;
mod tokens;

use jiff::civil::{DateTime, Time, Weekday};
use jiff::tz::TimeZone;
use jiff::{SignedDuration, ZonedDateTime};

use crate::repeat::recurrence::RecurrenceRule;
use dates::{clock_time, find_date, month_name, slash_dates, Clock, DateHit};
use text::{is_word, merge, squeeze, tidy};

pub use tokens::{
    capture_dates, find_sigil_words, keep_on_clear, local_day, resolve_title, segments_from_line,
    CaptureDates, CaptureToken, ClearedDateField, EntityRef, ManualDates, PlainLineContext,
    PlainPerson, PlainTag, PlainTeam, ResolveOptions, ResolvedTitle, SigilWord, TitleSegment,
    TokenKind,
};

/// A repeat read from the words: the RRULE body, where it starts and when it next falls.
#[derive(Clone, Debug, PartialEq)]
pub struct CaptureRecurrence {
    /// Just the body, e.g. "FREQ=WEEKLY;INTERVAL=1;BYDAY=MO".
    pub rrule: String,
    pub dtstart: ZonedDateTime,
    pub next_occurrence: ZonedDateTime,
}

impl CaptureRecurrence {
    /// The stored shape (`tasks.recurrence`): ISO instants.
    pub fn to_rule(&self) -> RecurrenceRule {
        let mut rule =
            RecurrenceRule::new(&self.rrule, Some(&self.dtstart.timestamp().to_string()));
        rule.next_occurrence = Some(self.next_occurrence.timestamp().to_string());
        rule
    }
}

/// What a recognised phrase is, so a UI can show it as a pill.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CapturePartKind {
    /// A `/today`, `/tomorrow` or `/next week` command.
    Command,
    /// A day, a time, or both ("tomorrow 3pm", "by Dec 15" without its "by").
    When,
    /// The repeat ("every week").
    Repeat,
    /// The day a monthly repeat names ("on the 1st").
    RepeatDay,
    /// A clock time read beside a command ("at 3pm" in "Call at 3pm /tomorrow").
    Clock,
}

/// One recognised phrase: what it is and where (`[start, end)` bytes of the trimmed input).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CapturePart {
    pub kind: CapturePartKind,
    pub span: (usize, usize),
}

#[derive(Clone, Debug, PartialEq)]
pub struct ParsedCapture {
    /// The title with the recognised date and repeat words stripped out.
    pub title: String,
    /// A parsed clock time (hour known), as a plan-able scheduled time.
    pub scheduled_at: Option<ZonedDateTime>,
    /// A parsed date with no time: a due date (at noon in the zone, so every zone reads the day).
    pub due_date: Option<ZonedDateTime>,
    pub recurrence: Option<CaptureRecurrence>,
    /// A human reading for the confirmation ("scheduled Tomorrow, 3:00 PM"); empty if none.
    pub summary: String,
    /// True if any date or repeat was recognised.
    pub matched: bool,
    /// The text clearly meant a repeat ("every …") the vocabulary can't read: say so, don't guess.
    pub unparsed_recurrence: bool,
    /// Where the recognised words are, merged: what capture highlights while you type.
    pub spans: Vec<(usize, usize)>,
    /// The recognised phrases one by one, each with its kind (a pill per part).
    pub parts: Vec<CapturePart>,
}

/// What to leave alone while reading dates (TV-U14), and the week start "/next week" uses.
#[derive(Clone, Debug, PartialEq)]
pub struct CaptureParseOptions {
    /// Phrases the person kept as words (Esc on a highlight): never dates, wherever (any case).
    pub keep: Vec<String>,
    /// `[start, end)` byte ranges of the trimmed input never read as dates (a linked name).
    pub ignore: Vec<(usize, usize)>,
    /// The first day of the week (Settings → Time & region); Monday by default.
    pub week_start: Weekday,
}

impl Default for CaptureParseOptions {
    fn default() -> Self {
        CaptureParseOptions {
            keep: Vec::new(),
            ignore: Vec::new(),
            week_start: Weekday::Monday,
        }
    }
}

/// `text` with `span` taken out and the rest of its words tidied: what removing a pill leaves.
pub fn remove_span(text: &str, span: (usize, usize)) -> String {
    let t = text.trim();
    let (a, b) = (span.0.min(t.len()), span.1.min(t.len()));
    if a >= b || !t.is_char_boundary(a) || !t.is_char_boundary(b) {
        return t.to_string();
    }
    tidy(&format!("{} {}", &t[..a], &t[b..]), &[',', '.'])
}

/// A character no date word holds: what a kept or ignored range reads as (one per byte).
const MASK: char = '\u{1}';

/// Every whole-word occurrence of the kept phrases (any ASCII case).
fn kept_ranges(text: &str, keep: &[String]) -> Vec<(usize, usize)> {
    let lower = text.to_ascii_lowercase();
    let word_before = |i: usize| {
        lower[..i]
            .chars()
            .next_back()
            .is_some_and(char::is_alphanumeric)
    };
    let word_at = |i: usize| lower[i..].chars().next().is_some_and(char::is_alphanumeric);
    let mut out = Vec::new();
    for phrase in keep {
        let needle = phrase.trim().to_ascii_lowercase();
        let (Some(first), Some(last)) = (needle.chars().next(), needle.chars().next_back()) else {
            continue;
        };
        let (opens, closes) = (first.is_alphanumeric(), last.is_alphanumeric());
        let mut from = 0;
        while let Some(off) = lower[from..].find(&needle) {
            let i = from + off;
            let end = i + needle.len();
            if !((opens && word_before(i)) || (closes && word_at(end))) {
                out.push((i, end));
            }
            from = i + first.len_utf8();
        }
    }
    out
}

/// Read a captured line: its date or time, its repeat, and the title without them. Kept phrases
/// and ignored ranges stay words: hidden from the date reader and put back, unchanged.
pub fn parse_capture(
    input: &str,
    now: &ZonedDateTime,
    opts: &CaptureParseOptions,
) -> ParsedCapture {
    let raw = input.trim();
    let floor = |mut i: usize| {
        i = i.min(raw.len());
        while !raw.is_char_boundary(i) {
            i -= 1;
        }
        i
    };
    let mut all: Vec<(usize, usize)> = opts
        .ignore
        .iter()
        .map(|&(a, b)| (floor(a), floor(b)))
        .collect();
    all.extend(kept_ranges(raw, &opts.keep));
    let ranges = merge(&all);
    let reader = Reader {
        now,
        week_start: opts.week_start,
    };
    if ranges.is_empty() {
        return reader.parse(raw);
    }
    // Same length and offsets, so the spans still point into `raw`.
    let mut masked = String::with_capacity(raw.len());
    let mut last = 0;
    for &(a, b) in &ranges {
        masked.push_str(&raw[last..a]);
        masked.extend(std::iter::repeat_n(MASK, b - a));
        last = b;
    }
    masked.push_str(&raw[last..]);
    let mut parsed = reader.parse(&masked);
    // Each masked run is one merged range, in order: put the words back.
    let mut title = String::with_capacity(parsed.title.len());
    let mut n = 0;
    let mut in_run = false;
    for c in parsed.title.chars() {
        if c == MASK {
            if !in_run {
                if let Some(&(a, b)) = ranges.get(n) {
                    title.push_str(&raw[a..b]);
                }
                n += 1;
            }
            in_run = true;
            continue;
        }
        in_run = false;
        title.push(c);
    }
    parsed.title = title;
    parsed
}

/// 9:00 AM local when a repeat has no time.
const DEFAULT_RECUR_HOUR: i8 = 9;

struct Reader<'a> {
    now: &'a ZonedDateTime,
    week_start: Weekday,
}

impl Reader<'_> {
    fn tz(&self) -> &TimeZone {
        self.now.time_zone()
    }

    fn zoned(&self, dt: DateTime) -> ZonedDateTime {
        dt.to_zoned_datetime(self.tz().clone())
            .unwrap_or_else(|_| self.now.clone())
    }

    fn noon(&self, day: jiff::civil::Date) -> ZonedDateTime {
        self.zoned(day.at(12, 0, 0, 0))
    }

    fn label(&self, at: &ZonedDateTime, with_time: bool) -> String {
        let day = crate::dates::format_day(at.date(), self.now.date());
        if !with_time {
            return day;
        }
        let h = at.hour();
        let h12 = if h % 12 == 0 { 12 } else { h % 12 };
        let ampm = if h < 12 { "AM" } else { "PM" };
        format!("{day}, {h12}:{:02} {ampm}", at.minute())
    }

    fn empty(raw: &str) -> ParsedCapture {
        ParsedCapture {
            title: raw.to_string(),
            scheduled_at: None,
            due_date: None,
            recurrence: None,
            summary: String::new(),
            matched: false,
            unparsed_recurrence: false,
            spans: Vec::new(),
            parts: Vec::new(),
        }
    }

    fn parse(&self, input: &str) -> ParsedCapture {
        let raw = input.trim();
        if raw.is_empty() {
            return Self::empty(raw);
        }
        let commands = slash_dates(raw, self.now.date(), self.week_start);
        match commands.last() {
            Some(&(_, _, day)) => self.with_command(raw, &commands, day),
            None => self.read(raw),
        }
    }

    /// `/today`, `/tomorrow`, `/next week`: an explicit command sets the day and leaves the
    /// title. It wins over date words, which then stay the person's words; a clock time still
    /// schedules on that day; a repeat keeps its own start.
    fn with_command(
        &self,
        raw: &str,
        commands: &[(usize, usize, jiff::civil::Date)],
        day: jiff::civil::Date,
    ) -> ParsedCapture {
        let mut rest_text = String::with_capacity(raw.len());
        let mut last = 0;
        for &(a, b, _) in commands {
            rest_text.push_str(&raw[last..a]);
            last = b;
        }
        rest_text.push_str(&raw[last..]);
        let rest_text = squeeze(&rest_text);
        let spans: Vec<(usize, usize)> = commands.iter().map(|&(a, b, _)| (a, b)).collect();
        let parts: Vec<CapturePart> = spans
            .iter()
            .map(|&span| CapturePart {
                kind: CapturePartKind::Command,
                span,
            })
            .collect();
        let due = |title: String| {
            let at = self.noon(day);
            ParsedCapture {
                title,
                summary: format!("due {}", self.label(&at, false)),
                due_date: Some(at),
                matched: true,
                spans: spans.clone(),
                parts: parts.clone(),
                ..Self::empty("")
            }
        };
        if rest_text.is_empty() {
            // Only a command: nothing to call the task but its words.
            return due(String::new());
        }
        let rest = self.parse(&rest_text);
        if rest.recurrence.is_some() {
            // The command's day starts the repeat, like a typed date does.
            let named = format!(
                "{rest_text} on {} {} {}",
                month_name(day.month()),
                day.day(),
                day.year()
            );
            let started = self.parse(&named);
            let base = if started.recurrence.is_some() {
                started
            } else {
                rest.clone()
            };
            return ParsedCapture {
                title: rest.title,
                spans,
                parts,
                ..base
            };
        }
        if let Some(at) = &rest.scheduled_at {
            let when = self.zoned(
                day.to_datetime(Time::new(at.hour(), at.minute(), 0, 0).unwrap_or_default()),
            );
            // Only the clock time leaves the title; a date word stays the person's ("Call Anna
            // Friday at 3pm /tomorrow" → "Call Anna Friday"), when it reads exactly like the
            // parser's own title once its date words go.
            let without = clock_time(&rest_text)
                .map(|(a, b)| tidy(&format!("{} {}", &rest_text[..a], &rest_text[b..]), &[]))
                .unwrap_or_else(|| rest_text.clone());
            let clean = !without.is_empty()
                && without != rest_text
                && self.parse(&without).title == rest.title;
            let mut spans = spans;
            let mut parts = parts;
            if let (true, Some(clock)) = (clean, clock_time(raw)) {
                spans.push(clock);
                spans = merge(&spans);
                parts.push(CapturePart {
                    kind: CapturePartKind::Clock,
                    span: clock,
                });
            }
            return ParsedCapture {
                title: if clean { without } else { rest.title.clone() },
                summary: format!("scheduled {}", self.label(&when, true)),
                scheduled_at: Some(when),
                spans,
                parts,
                ..rest
            };
        }
        // A date alone is due on that day, at noon like a typed date word.
        due(if rest.due_date.is_some() {
            rest_text
        } else {
            rest.title
        })
    }

    /// The moment a date phrase names: its day (or today) at its daytime clock time.
    fn resolve(&self, hit: &DateHit) -> ZonedDateTime {
        let Some(Clock { hour, minute }) = hit.clock else {
            return self.noon(hit.day.unwrap_or(self.now.date()));
        };
        if let Some(day) = hit.day {
            return self.zoned(day.at(hour, minute, 0, 0));
        }
        // Only a time ("at 5"): today if it's still ahead, else tomorrow.
        let today = self.zoned(self.now.date().at(hour, minute, 0, 0));
        if today.timestamp() <= self.now.timestamp() {
            return self.zoned(dates::add_days(self.now.date(), 1).at(hour, minute, 0, 0));
        }
        today
    }

    fn read(&self, raw: &str) -> ParsedCapture {
        let lower = raw.to_ascii_lowercase();
        let b = lower.as_bytes();
        let mut spans = Vec::new();
        let mut parts = Vec::new();
        let mut summary = Vec::new();
        let (mut scheduled_at, mut due_date, mut recurrence) = (None, None, None);

        let recur = recur::with_month_day(b, recur::detect(b));
        // The first clear date phrase. One inside the repeat ("every monday at 9") only lends
        // its clock time; the repeat already says which days.
        let hit = find_date(b, self.now.date());
        let inside = match (&hit, &recur) {
            (Some(h), Some(r)) => r.span.0 < h.end && h.start < r.span.1,
            _ => false,
        };
        if let Some(h) = &hit {
            spans.push((h.start, h.end));
            parts.push(CapturePart {
                kind: CapturePartKind::When,
                span: (h.start, h.end),
            });
        }

        let mut unparsed = false;
        if let Some(r) = &recur {
            spans.push(r.span);
            parts.push(CapturePart {
                kind: CapturePartKind::Repeat,
                span: r.span,
            });
            if let Some(extra) = r.extra_span {
                spans.push(extra);
                parts.push(CapturePart {
                    kind: CapturePartKind::RepeatDay,
                    span: extra,
                });
            }
            // DTSTART: the date typed with the repeat, or today; at its time of day, or 9am.
            let base = match &hit {
                Some(h) if !inside => self.resolve(h).date(),
                _ => self.now.date(),
            };
            let (hour, minute) = hit
                .and_then(|h| h.clock)
                .map_or((DEFAULT_RECUR_HOUR, 0), |c| (c.hour, c.minute));
            let start = base.at(hour, minute, 0, 0);
            let dtstart = self.zoned(start);
            let from = self.now.timestamp().max(dtstart.timestamp()) - SignedDuration::from_secs(1);
            let next = recur::next_occurrence(&r.options, start, self.tz(), from)
                .unwrap_or_else(|| dtstart.clone());
            summary.push(format!("recurs {}", recur::label(&r.options)));
            // A recurring task is scheduled at its next occurrence.
            scheduled_at = Some(next.clone());
            recurrence = Some(CaptureRecurrence {
                rrule: recur::rrule_body(&r.options),
                dtstart,
                next_occurrence: next,
            });
        } else if hit.is_none() && has_every(b) {
            // The person clearly meant a repeat we can't read: don't guess.
            unparsed = true;
        }

        if let (None, Some(h)) = (&recurrence, &hit) {
            let at = self.resolve(h);
            if h.clock.is_some() {
                summary.push(format!("scheduled {}", self.label(&at, true)));
                scheduled_at = Some(at);
            } else {
                summary.push(format!("due {}", self.label(&at, false)));
                due_date = Some(at);
            }
        }

        let matched = recurrence.is_some() || hit.is_some();
        let title = strip_spans(raw, &spans, hit.map(|h| h.start));
        ParsedCapture {
            title: if title.is_empty() {
                raw.to_string()
            } else {
                title
            },
            scheduled_at,
            due_date,
            recurrence,
            summary: summary.join(" · "),
            matched,
            unparsed_recurrence: unparsed,
            spans: if matched { merge(&spans) } else { Vec::new() },
            parts: if matched { parts } else { Vec::new() },
        }
    }
}

/// `/\b(every|each)\b/`.
fn has_every(b: &[u8]) -> bool {
    (0..b.len()).any(|i| {
        [&b"every"[..], b"each"].iter().any(|w| {
            b[i..].starts_with(w) && text::boundary(b, i) && text::boundary(b, i + w.len())
        })
    })
}

/// Words that only introduce a date ("by Dec 15", "on Monday") and go with it.
const CONNECTIVES: [&str; 6] = ["at", "on", "by", "due", "starting", "from"];

/// `head` without a connective and the whitespace after it at its end.
fn drop_connective(head: &str) -> &str {
    let t = head.trim_end_matches(|c: char| c.is_whitespace());
    if t.len() == head.len() {
        return head;
    }
    for w in CONNECTIVES {
        if t.len() >= w.len() && t.is_char_boundary(t.len() - w.len()) {
            let cut = t.len() - w.len();
            if t[cut..].eq_ignore_ascii_case(w) && !(cut > 0 && is_word(t.as_bytes()[cut - 1])) {
                return &t[..cut];
            }
        }
    }
    head
}

fn strip_spans(text: &str, spans: &[(usize, usize)], date_start: Option<usize>) -> String {
    // Remove right to left so offsets stay valid.
    let mut ordered = merge(spans);
    ordered.reverse();
    let mut out = text.to_string();
    for (start, end) in ordered {
        // The connective right before a date goes with it ("Essay by Dec 15 …"); never before
        // a repeat ("Log on every day" keeps "on").
        let head = &out[..start];
        let before = if Some(start) == date_start {
            drop_connective(head)
        } else {
            head
        };
        out = format!("{before} {}", &out[end..]);
    }
    tidy(&out, &[',', '.'])
}

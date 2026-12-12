//! The time report, "Add time…" and getting a list out (TV-D14, spec §14, REPLAN 75), one module
//! for \`apps/app/src/features/tasks/time-report.ts\` with the parts of \`time-entries.ts\`,
//! \`time-format.ts\` (\`parseMinutes\`) and \`list-export.ts\` its test covers. Pure.
//!
//! Rows are signed (a give-back after a Focus takeover is negative) and are summed per line; a
//! line never shows below zero. Rounding to 15 minutes is per line, so the total is the sum of
//! what the lines say. The server decides which rows the reader sees.
//!
//! The traps this file exists for:
//! - a period starts from the saved zone's day (MOD-110), never UTC's or the device's;
//! - a CSV cell starting with = + - @ or a tab is a formula to a spreadsheet: it gets an apostrophe;
//! - a note-only edit of a Focus stretch must not round its seconds to the minute.

use std::sync::Arc;

use std::collections::HashMap;

use jiff::civil::Date;
use jiff::tz::TimeZone;
use jiff::{Span, ZonedDateTime};
use moduo_contracts::model::Task;
use moduo_contracts::rows::{TaskTimeEntryRow, TimeReportRow};
use moduo_contracts::task_rows::local_day_of;

use crate::dates::{day_in, format_date, format_day, format_tracked};
use crate::upcoming::format_duration;

const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const DAYS: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

fn plus(d: Date, n: i64) -> Date {
    d.checked_add(Span::new().days(n)).unwrap_or(d)
}

fn sunday_zero(d: Date) -> i64 {
    i64::from(d.weekday().to_sunday_zero_offset())
}

/// A day as YYYY-MM-DD (\`isoDay\`).
pub fn iso_day(d: Date) -> String {
    d.to_string()
}

/// YYYY-MM-DD as the day it names, or None (\`dayToDate\`).
pub fn day_to_date(day: &str) -> Option<Date> {
    let b = day.as_bytes();
    let shape = b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && b.iter()
            .enumerate()
            .all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit());
    if !shape {
        return None;
    }
    let (y, m, d) = (
        day[..4].parse().ok()?,
        day[5..7].parse().ok()?,
        day[8..].parse().ok()?,
    );
    Date::new(y, m, d).ok()
}

// ---- Report periods ----

/// \`REPORT_PERIODS\`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ReportPeriod {
    ThisWeek,
    LastWeek,
    ThisMonth,
    LastMonth,
    Last30,
    Custom,
}

pub const REPORT_PERIODS: [ReportPeriod; 6] = [
    ReportPeriod::ThisWeek,
    ReportPeriod::LastWeek,
    ReportPeriod::ThisMonth,
    ReportPeriod::LastMonth,
    ReportPeriod::Last30,
    ReportPeriod::Custom,
];

impl ReportPeriod {
    /// The stored id ("this_week").
    pub fn as_str(self) -> &'static str {
        match self {
            ReportPeriod::ThisWeek => "this_week",
            ReportPeriod::LastWeek => "last_week",
            ReportPeriod::ThisMonth => "this_month",
            ReportPeriod::LastMonth => "last_month",
            ReportPeriod::Last30 => "last_30",
            ReportPeriod::Custom => "custom",
        }
    }

    /// \`REPORT_PERIOD_LABELS\`.
    pub fn label(self) -> &'static str {
        match self {
            ReportPeriod::ThisWeek => "This week",
            ReportPeriod::LastWeek => "Last week",
            ReportPeriod::ThisMonth => "This month",
            ReportPeriod::LastMonth => "Last month",
            ReportPeriod::Last30 => "Last 30 days",
            ReportPeriod::Custom => "Pick dates",
        }
    }
}

/// First and last day, inclusive, YYYY-MM-DD.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ReportRange {
    pub from: String,
    pub to: String,
}

/// A period's days, the week starting on \`week_starts_on\` (0 = Sunday). With \`zone\` (Time &
/// region's), "today" is that zone's day; without it, \`now\`'s own zone's (the device's).
pub fn report_range(
    id: ReportPeriod,
    now: &ZonedDateTime,
    week_starts_on: i8,
    custom: Option<&ReportRange>,
    zone: Option<&TimeZone>,
) -> ReportRange {
    let today = match zone {
        Some(tz) => now.timestamp().to_zoned_datetime(tz.clone()).date(),
        None => now.date(),
    };
    let r = |a: Date, b: Date| ReportRange {
        from: iso_day(a),
        to: iso_day(b),
    };
    let week_start = plus(
        today,
        -((sunday_zero(today) - i64::from(week_starts_on) + 7) % 7),
    );
    let month = today.first_of_month();
    match id {
        ReportPeriod::ThisWeek => r(week_start, plus(week_start, 6)),
        ReportPeriod::LastWeek => r(plus(week_start, -7), plus(week_start, -1)),
        ReportPeriod::ThisMonth => r(month, today.last_of_month()),
        ReportPeriod::LastMonth => {
            let last = plus(month, -1);
            r(last.first_of_month(), last)
        }
        ReportPeriod::Last30 => r(plus(today, -29), today),
        ReportPeriod::Custom => match custom {
            Some(c) if c.from <= c.to => c.clone(),
            _ => r(today, today),
        },
    }
}

/// Why picked dates can't make a report (up to a year, first day first), or None.
pub fn custom_range_problem(range: &ReportRange) -> Option<&'static str> {
    let (Some(from), Some(to)) = (day_to_date(&range.from), day_to_date(&range.to)) else {
        return Some("Pick both dates.");
    };
    if range.from > range.to {
        return Some("The first day comes after the last. Pick them the other way round.");
    }
    if (to - from).get_days() > 366 {
        return Some("A report covers up to a year. Pick a shorter period.");
    }
    None
}

fn full_date(d: Date) -> String {
    format!(
        "{} {}, {}",
        MONTHS[(d.month() - 1) as usize],
        d.day(),
        d.year()
    )
}

/// "Oct 5 – Oct 11", "Oct 5, 2025 – Jan 4, 2026".
pub fn range_label(range: &ReportRange, now: &ZonedDateTime) -> String {
    let (Some(from), Some(to)) = (day_to_date(&range.from), day_to_date(&range.to)) else {
        return String::new();
    };
    let today = now.date();
    let same_year = from.year() == to.year() && to.year() == today.year();
    let fmt = |d: Date| {
        if same_year {
            format_date(d, today)
        } else {
            full_date(d)
        }
    };
    if range.from == range.to {
        fmt(from)
    } else {
        format!("{} – {}", fmt(from), fmt(to))
    }
}

// ---- Shaping the report ----

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ReportGroupBy {
    Task,
    Day,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ReportLine {
    pub key: String,
    pub task_id: String,
    pub title: String,
    pub project: String,
    /// Who tracked it; None when the report is one person's.
    pub person: Option<String>,
    /// YYYY-MM-DD when grouped by day.
    pub day: Option<String>,
    pub seconds: i64,
    pub notes: Vec<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ReportSection {
    pub key: String,
    pub label: String,
    pub seconds: i64,
    pub lines: Vec<ReportLine>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ShapedReport {
    pub sections: Vec<ReportSection>,
    pub total_seconds: i64,
    /// Everyone whose time is in it, by name.
    pub people: Vec<String>,
    /// More than one person's time: lines say whose.
    pub show_people: bool,
}

const QUARTER: i64 = 15 * 60;

/// Up to the next quarter hour (nothing stays nothing).
pub fn round_up_to_quarter(seconds: i64) -> i64 {
    if seconds <= 0 {
        0
    } else {
        (seconds + QUARTER - 1) / QUARTER * QUARTER
    }
}

/// The project a row reads under: its name, "Inbox", or "Private project".
pub fn project_label(row: &TimeReportRow) -> String {
    if row.project_is_inbox == Some(true) {
        return crate::INBOX_BUCKET_NAME.into();
    }
    row.project_name
        .clone()
        .unwrap_or_else(|| crate::PRIVATE_PROJECT_LABEL.into())
}

/// "Tue, Oct 6".
fn weekday_date(d: Date) -> String {
    format!(
        "{}, {} {}",
        DAYS[sunday_zero(d) as usize],
        MONTHS[(d.month() - 1) as usize],
        d.day()
    )
}

/// \`localeCompare\` with base sensitivity, near enough: case-blind, then as written.
fn by_text(a: &str, b: &str) -> std::cmp::Ordering {
    a.to_lowercase().cmp(&b.to_lowercase())
}

/// Groups, nets and (when asked) rounds the rows into the sheet's sections.
pub fn shape_time_report(
    rows: &[TimeReportRow],
    group_by: ReportGroupBy,
    round_to_quarter: bool,
    name_of: &dyn Fn(&str) -> String,
) -> ShapedReport {
    let by_day = group_by == ReportGroupBy::Day;
    let mut people: Vec<&str> = Vec::new();
    for r in rows {
        if !people.contains(&r.user_id.as_str()) {
            people.push(&r.user_id);
        }
    }
    let show_people = people.len() > 1 || rows.iter().any(|r| !r.is_mine);
    // (line, section key, section label, raw seconds), in first-seen order.
    let mut lines: Vec<(ReportLine, String, String, f64)> = Vec::new();
    let mut index: HashMap<String, usize> = HashMap::new();
    for r in rows {
        let project = project_label(r);
        let key = [
            if by_day { r.entry_day.as_str() } else { "" },
            r.task_id.as_str(),
            if show_people { r.user_id.as_str() } else { "" },
        ]
        .join("|");
        let i = *index.entry(key.clone()).or_insert_with(|| {
            let (section, label) = if by_day {
                let label = day_to_date(&r.entry_day).map_or(r.entry_day.clone(), weekday_date);
                (r.entry_day.clone(), label)
            } else {
                (
                    format!("{}|{project}", r.project_id.as_deref().unwrap_or("")),
                    project.clone(),
                )
            };
            lines.push((
                ReportLine {
                    key,
                    task_id: r.task_id.clone(),
                    title: r.task_title.clone(),
                    project,
                    person: show_people.then(|| name_of(&r.user_id)),
                    day: by_day.then(|| r.entry_day.clone()),
                    seconds: 0,
                    notes: Vec::new(),
                },
                section,
                label,
                0.0,
            ));
            lines.len() - 1
        });
        let entry = &mut lines[i];
        entry.3 += r.seconds;
        if let Some(note) = r.note.as_deref().map(str::trim).filter(|n| !n.is_empty()) {
            if !entry.0.notes.iter().any(|n| n == note) {
                entry.0.notes.push(note.into());
            }
        }
    }

    let mut sections: Vec<ReportSection> = Vec::new();
    for (mut line, key, label, raw) in lines {
        let raw = raw.max(0.0).round() as i64;
        let seconds = if round_to_quarter {
            round_up_to_quarter(raw)
        } else {
            raw
        };
        if seconds <= 0 {
            continue;
        }
        line.seconds = seconds;
        let s = match sections.iter().position(|s| s.key == key) {
            Some(i) => &mut sections[i],
            None => {
                sections.push(ReportSection {
                    key,
                    label,
                    seconds: 0,
                    lines: Vec::new(),
                });
                sections.last_mut().expect("just pushed")
            }
        };
        s.seconds += seconds;
        s.lines.push(line);
    }
    if by_day {
        sections.sort_by(|a, b| a.key.cmp(&b.key));
    } else {
        sections.sort_by(|a, b| by_text(&a.label, &b.label));
    }
    for s in &mut sections {
        s.lines.sort_by(|a, b| {
            by_text(&a.title, &b.title).then_with(|| {
                by_text(
                    a.person.as_deref().unwrap_or(""),
                    b.person.as_deref().unwrap_or(""),
                )
            })
        });
    }
    let mut names: Vec<String> = people.into_iter().map(name_of).collect();
    names.sort_by(|a, b| by_text(a, b));
    ShapedReport {
        total_seconds: sections.iter().map(|s| s.seconds).sum(),
        sections,
        people: names,
        show_people,
    }
}

/// "2h 15m".
pub fn report_length(seconds: i64) -> String {
    format_tracked(seconds)
}

/// Hours as a number for spreadsheets: "2.25".
pub fn decimal_hours(seconds: i64) -> String {
    format!("{:.2}", (seconds as f64 / 3600.0 * 100.0).round() / 100.0)
}

/// One CSV cell: quoted when it holds a comma, quote or line break, and never read as a formula.
pub fn csv_cell(value: &str) -> String {
    let mut text = value.to_string();
    if text.starts_with(['=', '+', '-', '@', '\t', '\r']) {
        text.insert(0, '\'');
    }
    if text.contains(['"', ',', '\n', '\r']) {
        format!("\"{}\"", text.replace('"', "\"\""))
    } else {
        text
    }
}

pub fn csv_line<S: AsRef<str>>(cells: &[S]) -> String {
    cells
        .iter()
        .map(|c| csv_cell(c.as_ref()))
        .collect::<Vec<_>>()
        .join(",")
}

/// The report as CSV, the same lines the sheet shows, with a total.
pub fn report_csv(report: &ShapedReport, group_by: ReportGroupBy) -> String {
    let by_day = group_by == ReportGroupBy::Day;
    let mut header: Vec<&str> = Vec::new();
    if by_day {
        header.push("Date");
    }
    header.extend(["Project", "Task"]);
    if report.show_people {
        header.push("Person");
    }
    header.extend(["Hours", "Duration", "Notes"]);
    let mut out = vec![csv_line(&header)];
    for line in report.sections.iter().flat_map(|s| &s.lines) {
        let mut cells: Vec<String> = Vec::new();
        if by_day {
            cells.push(line.day.clone().unwrap_or_default());
        }
        cells.extend([line.project.clone(), line.title.clone()]);
        if report.show_people {
            cells.push(line.person.clone().unwrap_or_default());
        }
        cells.extend([
            decimal_hours(line.seconds),
            report_length(line.seconds),
            line.notes.join("; "),
        ]);
        out.push(csv_line(&cells));
    }
    let pad = usize::from(by_day) + usize::from(report.show_people);
    let mut total = vec!["Total".to_string(), String::new()];
    total.extend(std::iter::repeat_n(String::new(), pad));
    total.extend([
        decimal_hours(report.total_seconds),
        report_length(report.total_seconds),
        String::new(),
    ]);
    out.push(csv_line(&total));
    format!("{}\r\n", out.join("\r\n"))
}

/// A file name for an export: "time-report-acme-2026-10-01-2026-10-31.csv". Without NFKD, an
/// accented letter becomes a dash rather than its base letter.
pub fn report_file_name(scope: &str, range: &ReportRange, ext: &str) -> String {
    let mut slug = String::new();
    for c in scope.to_lowercase().chars() {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            slug.push(c);
        } else if !slug.ends_with('-') {
            slug.push('-');
        }
    }
    let slug: String = slug.trim_matches('-').chars().take(40).collect();
    let slug = if slug.is_empty() {
        String::new()
    } else {
        format!("-{slug}")
    };
    format!("time-report{slug}-{}-{}.{ext}", range.from, range.to)
}

// ---- "Add time…" (time-entries.ts) ----

/// The longest logged time an entry may hold (24 hours), in minutes.
pub const MAX_ENTRY_MINUTES: i64 = 24 * 60;

/// Minutes from what someone typed: "90", "45m", "1h", "1.5h", "1h 30m", "1:30" (\`parseMinutes\`).
pub fn parse_minutes(input: &str) -> Option<i64> {
    let lower = input.trim().to_lowercase();
    let s = lower.strip_prefix('~').unwrap_or(&lower);
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    if s.is_empty() {
        return None;
    }
    if digits(s) {
        return s.parse().ok();
    }
    if let Some((h, m)) = s.split_once(':') {
        let ok = digits(h) && m.len() == 2 && digits(m) && m.as_bytes()[0] <= b'5';
        return ok.then(|| {
            h.parse::<i64>()
                .ok()
                .map(|h| h * 60 + m.parse::<i64>().unwrap_or(0))
        })?;
    }
    let lead = |s: &str| s.find(|c: char| !c.is_ascii_digit()).unwrap_or(s.len());
    let mut rest = s;
    let mut hours = None;
    // The hours part: a number (decimal by . or ,), then h, hr, hrs, hour or hours.
    let n = lead(rest);
    if n > 0 {
        let mut end = n;
        if let Some(c) = rest[n..].chars().next().filter(|c| *c == '.' || *c == ',') {
            let frac = lead(&rest[n + c.len_utf8()..]);
            if frac > 0 {
                end = n + 1 + frac;
            }
        }
        let after = rest[end..].trim_start();
        if let Some(tail) = after.strip_prefix('h') {
            let tail = ["ours", "our", "rs", "r"]
                .iter()
                .find_map(|x| tail.strip_prefix(x))
                .unwrap_or(tail);
            hours = rest[..end].replace(',', ".").parse::<f64>().ok();
            rest = tail.trim_start();
        }
    }
    let mut mins = None;
    let n = lead(rest);
    if n > 0 {
        let after = rest[n..].trim_start();
        if let Some(tail) = after.strip_prefix('m') {
            mins = rest[..n].parse::<f64>().ok();
            rest = ["inutes", "inute", "ins", "in"]
                .iter()
                .find_map(|x| tail.strip_prefix(x))
                .unwrap_or(tail);
        }
    }
    if !rest.is_empty() || (hours.is_none() && mins.is_none()) {
        return None;
    }
    Some((hours.unwrap_or(0.0) * 60.0 + mins.unwrap_or(0.0)).round() as i64)
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ParsedTimeEntry {
    pub minutes: i64,
    /// YYYY-MM-DD.
    pub day: String,
    pub note: Option<String>,
}

fn weekday_index(word: &str) -> Option<i64> {
    Some(match word {
        "sun" | "sunday" => 0,
        "mon" | "monday" => 1,
        "tue" | "tues" | "tuesday" => 2,
        "wed" | "wednesday" => 3,
        "thu" | "thur" | "thurs" | "thursday" => 4,
        "fri" | "friday" => 5,
        "sat" | "saturday" => 6,
        _ => return None,
    })
}

/// A day word first in \`words\`: today, yesterday, a weekday (the last one, today included), or
/// a date.
fn take_day(words: &[&str], today: Date) -> Option<String> {
    let first = words.first()?.to_lowercase();
    let first = first.trim_end_matches([',', '·']);
    let day = match first {
        "today" => today,
        "yesterday" => plus(today, -1),
        w => match weekday_index(w) {
            Some(i) => plus(today, -((sunday_zero(today) - i + 7) % 7)),
            None => day_to_date(w)?,
        },
    };
    Some(iso_day(day))
}

/// "2h yesterday call with Anna" → 120 minutes, yesterday, "call with Anna". None without a
/// length, for one over 24 hours, or for a day after today.
pub fn parse_time_entry(input: &str, now: &ZonedDateTime) -> Option<ParsedTimeEntry> {
    parse_time_entry_with(input, now, true, MAX_ENTRY_MINUTES)
}

/// \`parseTimeEntry\` with its options: a Focus stretch's edit reads no day (\`with_day\` false)
/// and takes up to a week.
pub fn parse_time_entry_with(
    input: &str,
    now: &ZonedDateTime,
    with_day: bool,
    max_minutes: i64,
) -> Option<ParsedTimeEntry> {
    let cleaned = input.trim().replace('·', " ");
    let words: Vec<&str> = cleaned.split_whitespace().collect();
    let (minutes, used) = (1..=words.len().min(3))
        .rev()
        .find_map(|n| parse_minutes(&words[..n].join(" ")).map(|m| (m, n)))?;
    if !(1..=max_minutes).contains(&minutes) {
        return None;
    }
    let rest = &words[used..];
    let today = now.date();
    let day = if with_day {
        take_day(rest, today)
    } else {
        None
    };
    let skip = usize::from(day.is_some());
    let on = day.unwrap_or_else(|| iso_day(today));
    if on > iso_day(today) {
        return None;
    }
    let note = rest[skip..].join(" ");
    let note = note.trim_start_matches(['-', '–', '—', ':']).trim();
    Some(ParsedTimeEntry {
        minutes,
        day: on,
        note: (!note.is_empty()).then(|| note.to_string()),
    })
}

/// What an edit sends: only what changed (\`Some("")\` clears the note).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct EntryEdit {
    pub seconds: Option<i64>,
    pub on: Option<String>,
    pub note: Option<String>,
}

fn entry_seconds(entry: &TaskTimeEntryRow) -> i64 {
    entry.seconds.round() as i64
}

/// The day an entry is on in \`tz\`: a logged entry's own day, else when it happened.
pub fn entry_day(entry: &TaskTimeEntryRow, tz: &TimeZone) -> String {
    if let Some(on) = &entry.entry_on {
        return on.clone();
    }
    let at = entry.started_at.as_deref().unwrap_or(&entry.created_at);
    day_in(at, tz).map(iso_day).unwrap_or_default()
}

/// The line an edit starts from: "2h 2026-10-07 call" (a Focus stretch: no day).
pub fn entry_edit_line(entry: &TaskTimeEntryRow, tz: &TimeZone) -> String {
    let mut parts = vec![format_tracked(entry_seconds(entry))];
    if entry.kind == "manual" {
        parts.push(entry_day(entry, tz));
    }
    parts.extend(entry.note.clone().filter(|n| !n.is_empty()));
    parts.join(" ")
}

/// What an edited line changes, field by field. None when the line doesn't read; the default
/// (nothing set) when nothing changed.
pub fn entry_edit_change(
    entry: &TaskTimeEntryRow,
    text: &str,
    now: &ZonedDateTime,
) -> Option<EntryEdit> {
    let focus = entry.kind == "focus";
    let max = if focus {
        7 * 24 * 60
    } else {
        MAX_ENTRY_MINUTES
    };
    let original = format_tracked(entry_seconds(entry));
    let old_note = entry.note.clone().unwrap_or_default();
    let Some(parsed) = parse_time_entry_with(text, now, !focus, max) else {
        // An unchanged length only the bounds refuse (under a minute) still lets the note change.
        let note = text.trim().strip_prefix(original.as_str())?.trim();
        return Some(EntryEdit {
            note: (note != old_note).then(|| note.to_string()),
            ..EntryEdit::default()
        });
    };
    let new_note = parsed.note.unwrap_or_default();
    let tz = now.time_zone();
    Some(EntryEdit {
        seconds: (format_tracked(parsed.minutes * 60) != original).then_some(parsed.minutes * 60),
        on: (!focus && parsed.day != entry_day(entry, tz)).then_some(parsed.day),
        note: (new_note != old_note).then_some(new_note),
    })
}

/// How one of your entries reads, and whether it can change.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EntryLine {
    /// "Yesterday", "Oct 6".
    pub day: String,
    /// "2h", "−3m".
    pub length: String,
    /// "Logged" · "Focus" · "Waiting" · "Adjusted" · "Given back".
    pub label: &'static str,
    pub note: Option<String>,
    /// Logged and Focus entries can be edited and removed by their person.
    pub editable: bool,
}

pub fn entry_line(entry: &TaskTimeEntryRow, now: &ZonedDateTime) -> EntryLine {
    let give_back = entry.reason.as_deref() == Some("give_back");
    let label = match entry.kind.as_str() {
        "manual" => "Logged",
        "focus" => "Focus",
        _ if give_back => "Given back",
        "waiting" => "Waiting",
        _ => "Adjusted",
    };
    let secs = entry_seconds(entry);
    EntryLine {
        day: day_to_date(&entry_day(entry, now.time_zone()))
            .map(|d| format_day(d, now.date()))
            .unwrap_or_default(),
        length: format!(
            "{}{}",
            if secs < 0 { "−" } else { "" },
            format_tracked(secs.abs())
        ),
        label,
        note: if give_back {
            Some("Counted on two devices at once".into())
        } else {
            entry.note.clone()
        },
        editable: matches!(entry.kind.as_str(), "manual" | "focus"),
    }
}

// ---- Getting a list out (list-export.ts) ----

/// A word read off a task, or none.
pub type TaskWord<'a> = &'a dyn Fn(&Task) -> Option<String>;

/// What the exports read names through. \`now\`'s zone is the device's.
pub struct ListExportContext<'a> {
    /// The project's name as the reader may see it.
    pub project_name: &'a dyn Fn(&str) -> String,
    pub assignee_name: &'a dyn Fn(Option<&str>) -> Option<String>,
    /// The project's own status name, falling back to the category's words.
    pub status_name: Option<TaskWord<'a>>,
    /// "MOD-142".
    pub handle_of: Option<TaskWord<'a>>,
    pub now: ZonedDateTime,
}

fn category_words(task: &Task) -> &'static str {
    match task.category().as_str() {
        "backlog" => "Backlog",
        "in_progress" => "In progress",
        "done" => "Done",
        "wont_do" => "Won’t do",
        _ => "To do",
    }
}

/// Tasks in order, each subtask right under its parent when the parent is in the list too.
fn nested(tasks: &[Arc<Task>]) -> Vec<(&Arc<Task>, usize)> {
    let has = |id: &Option<String>| {
        id.as_ref()
            .is_some_and(|p| tasks.iter().any(|t| &t.id == p))
    };
    fn walk<'t>(
        t: &'t Arc<Task>,
        depth: usize,
        tasks: &'t [Arc<Task>],
        out: &mut Vec<(&'t Arc<Task>, usize)>,
    ) {
        out.push((t, depth));
        for c in tasks
            .iter()
            .filter(|c| c.parent_id.as_deref() == Some(&t.id))
        {
            walk(c, depth + 1, tasks, out);
        }
    }
    let mut out = Vec::new();
    for t in tasks.iter().filter(|t| !has(&t.parent_id)) {
        walk(t, 0, tasks, &mut out);
    }
    out
}

/// "Copy as text": a title, then "- [ ] Send the quote · due Oct 16 · Anna" per task.
pub fn tasks_as_text(tasks: &[Arc<Task>], ctx: &ListExportContext, title: Option<&str>) -> String {
    let tz = ctx.now.time_zone();
    let today = ctx.now.date();
    let mut lines: Vec<String> = Vec::new();
    if let Some(t) = title.filter(|t| !t.is_empty()) {
        lines.extend([t.to_string(), String::new()]);
    }
    for (task, depth) in nested(tasks) {
        let boxed = if task.category().is_closed() {
            "[x]"
        } else {
            "[ ]"
        };
        let handle = ctx.handle_of.and_then(|h| h(task));
        let due = day_in(task.due_date.as_deref().unwrap_or(""), tz).map(|d| format_date(d, today));
        let who = (ctx.assignee_name)(task.assignee_id.as_deref());
        let extra: Vec<String> = due
            .map(|d| format!("due {d}"))
            .into_iter()
            .chain(who)
            .collect();
        let title = if task.title.is_empty() {
            "Untitled"
        } else {
            &task.title
        };
        let name = match handle {
            Some(h) => format!("{title} ({h})"),
            None => title.to_string(),
        };
        let extra = if extra.is_empty() {
            String::new()
        } else {
            format!(" · {}", extra.join(" · "))
        };
        lines.push(format!("{}- {boxed} {name}{extra}", "  ".repeat(depth)));
    }
    lines.join("\n")
}

/// The project a project overview copies.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ProjectOverview {
    pub name: String,
    /// "active" · "on_hold" · "done"; None reads as active.
    pub status: Option<String>,
    pub starts_on: Option<String>,
    pub target_on: Option<String>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ProjectFacts {
    pub done: i64,
    pub total: i64,
    pub open: i64,
}

/// TV-U16: the overview's description and its "Done this month · 14 · 22h" line.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct OverviewExtra {
    pub description: Option<String>,
    pub done_this_month: Option<String>,
}

/// "Copy as text" on a project's overview: name, state and dates, progress, then open tasks.
pub fn project_overview_text(
    project: &ProjectOverview,
    facts: ProjectFacts,
    open_tasks: &[Arc<Task>],
    ctx: &ListExportContext,
    extra: Option<&OverviewExtra>,
) -> String {
    let today = ctx.now.date();
    let day = |d: &Option<String>| {
        d.as_deref()
            .and_then(day_to_date)
            .map(|d| format_date(d, today))
    };
    let dates = (project.starts_on.is_some() || project.target_on.is_some()).then(|| {
        let or = |d: Option<String>| d.unwrap_or_else(|| "…".into());
        format!(
            "{} → {}",
            or(day(&project.starts_on)),
            or(day(&project.target_on))
        )
    });
    let state = match project.status.as_deref().unwrap_or("active") {
        "active" => Some("Active"),
        "on_hold" => Some("On hold"),
        "done" => Some("Done"),
        _ => None,
    };
    let state_line: Vec<String> = state.map(String::from).into_iter().chain(dates).collect();
    let mut head = vec![project.name.clone()];
    if !state_line.is_empty() {
        head.push(state_line.join(" · "));
    }
    head.push(format!(
        "{} of {} done · {} open",
        facts.done, facts.total, facts.open
    ));
    let extra = extra.cloned().unwrap_or_default();
    head.extend(extra.done_this_month.filter(|d| !d.is_empty()));
    let mut blocks = vec![head.join("\n")];
    if let Some(about) = extra
        .description
        .as_deref()
        .map(str::trim)
        .filter(|a| !a.is_empty())
    {
        blocks.push(about.to_string());
    }
    let list = tasks_as_text(open_tasks, ctx, None);
    if !list.is_empty() {
        blocks.push(list);
    }
    blocks.join("\n\n")
}

/// "Export view as CSV": the tasks the view shows, one row each.
pub fn tasks_as_csv(tasks: &[Arc<Task>], ctx: &ListExportContext) -> String {
    let tz = ctx.now.time_zone();
    let mut out = vec![csv_line(&[
        "ID",
        "Title",
        "Status",
        "Project",
        "Parent",
        "Assignee",
        "Due",
        "Priority",
        "Estimate",
        "Tracked hours",
        "Created",
        "Completed",
    ])];
    let title_of = |t: &Task| {
        if t.title.is_empty() {
            "Untitled".to_string()
        } else {
            t.title.clone()
        }
    };
    for (task, _) in nested(tasks) {
        let parent = task.parent_id.as_ref().map_or(String::new(), |p| {
            tasks
                .iter()
                .find(|t| &t.id == p)
                .map(|t| title_of(t))
                .unwrap_or_default()
        });
        let status = ctx
            .status_name
            .and_then(|s| s(task))
            .unwrap_or_else(|| category_words(task).into());
        out.push(csv_line(&[
            ctx.handle_of
                .and_then(|h| h(task))
                .unwrap_or_else(|| task.id.clone()),
            title_of(task),
            status,
            (ctx.project_name)(&task.bucket_id),
            parent,
            (ctx.assignee_name)(task.assignee_id.as_deref()).unwrap_or_default(),
            // The day on this device (TV-D9), never the instant's UTC day.
            task.due_on
                .clone()
                .or_else(|| local_day_of(task.due_date.as_deref(), tz))
                .unwrap_or_default(),
            task.priority
                .map(|p| p.as_str().to_string())
                .unwrap_or_default(),
            task.estimate()
                .filter(|e| *e > 0)
                .map(format_duration)
                .unwrap_or_default(),
            if task.time_spent_seconds > 0 {
                decimal_hours(task.time_spent_seconds)
            } else {
                String::new()
            },
            local_day_of(Some(&task.created_at), tz).unwrap_or_default(),
            local_day_of(task.completed_at.as_deref(), tz).unwrap_or_default(),
        ]));
    }
    format!("{}\r\n", out.join("\r\n"))
}

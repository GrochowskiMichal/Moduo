//! The capture title's grammar (`capture-tokens.ts`, tasks-v3 §10, calls 33, 33a, 92; TV-U14).
//! A title is text with tokens in it. Tokens that SET a property (a person, a team, a tag, a
//! date, a priority) leave the title and fill their pill; tokens that LINK a thing stay as words.
//! Plain date words are read by the parser and leave the title too, unless kept as words. An
//! explicit date (a token or a pill) wins over date words, which then stay the person's words.

use jiff::civil::Weekday;
use jiff::ZonedDateTime;

use super::text::tidy;
use super::{parse_capture, CaptureParseOptions, CaptureRecurrence, ParsedCapture};
use moduo_contracts::vocab::PriorityLevel;

/// A linked thing (`EntityRef`): its type ("contact", "note", …) and id.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct EntityRef {
    pub kind: String,
    pub id: String,
}

/// A recognised token in a capture title.
#[derive(Clone, Debug, PartialEq)]
pub enum CaptureToken {
    Person {
        user_id: String,
        label: String,
    },
    Team {
        team_id: String,
        label: String,
        letters: Option<String>,
        color: Option<String>,
    },
    /// A tag by id, or a new one to make by name (`tag_id: None`).
    Tag {
        tag_id: Option<String>,
        label: String,
        color: Option<String>,
    },
    /// A due day (`YYYY-MM-DD`).
    Due {
        day: String,
        label: String,
    },
    Schedule {
        at: ZonedDateTime,
        label: String,
    },
    Repeat {
        rule: CaptureRecurrence,
        label: String,
    },
    Priority {
        level: PriorityLevel,
        label: String,
    },
    Estimate {
        minutes: i64,
        label: String,
    },
    Remind {
        at: ZonedDateTime,
        label: String,
    },
    /// A linked thing: it stays in the title as words and becomes a link.
    Thing {
        entity: EntityRef,
        label: String,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum TokenKind {
    Person,
    Team,
    Tag,
    Due,
    Schedule,
    Repeat,
    Priority,
    Estimate,
    Remind,
    Thing,
}

impl CaptureToken {
    pub fn kind(&self) -> TokenKind {
        match self {
            CaptureToken::Person { .. } => TokenKind::Person,
            CaptureToken::Team { .. } => TokenKind::Team,
            CaptureToken::Tag { .. } => TokenKind::Tag,
            CaptureToken::Due { .. } => TokenKind::Due,
            CaptureToken::Schedule { .. } => TokenKind::Schedule,
            CaptureToken::Repeat { .. } => TokenKind::Repeat,
            CaptureToken::Priority { .. } => TokenKind::Priority,
            CaptureToken::Estimate { .. } => TokenKind::Estimate,
            CaptureToken::Remind { .. } => TokenKind::Remind,
            CaptureToken::Thing { .. } => TokenKind::Thing,
        }
    }

    pub fn label(&self) -> &str {
        match self {
            CaptureToken::Person { label, .. }
            | CaptureToken::Team { label, .. }
            | CaptureToken::Tag { label, .. }
            | CaptureToken::Due { label, .. }
            | CaptureToken::Schedule { label, .. }
            | CaptureToken::Repeat { label, .. }
            | CaptureToken::Priority { label, .. }
            | CaptureToken::Estimate { label, .. }
            | CaptureToken::Remind { label, .. }
            | CaptureToken::Thing { label, .. } => label,
        }
    }

    /// Does it leave the title on save (92)? Everything but a linked thing.
    pub fn leaves_title(&self) -> bool {
        self.kind() != TokenKind::Thing
    }

    /// What it reads as when it falls back to words (a replaced one, Esc).
    pub fn token_text(&self) -> String {
        match self {
            CaptureToken::Person { label, .. } | CaptureToken::Team { label, .. } => {
                format!("@{label}")
            }
            CaptureToken::Tag { label, .. } => format!("#{label}"),
            other => other.label().to_string(),
        }
    }
}

/// One piece of a capture title: words, or a token.
#[derive(Clone, Debug, PartialEq)]
pub enum TitleSegment {
    Text(String),
    Token(CaptureToken),
}

/// Dates set by hand on the pills (they beat date words, like a `/` command).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct ManualDates {
    pub due_day: Option<String>,
    pub scheduled_at: Option<ZonedDateTime>,
    pub recurrence: Option<CaptureRecurrence>,
}

impl ManualDates {
    fn any(&self) -> bool {
        self.due_day.is_some() || self.scheduled_at.is_some() || self.recurrence.is_some()
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct ResolveOptions {
    pub now: ZonedDateTime,
    /// Date phrases the person kept as words (Esc on the highlight).
    pub keep: Vec<String>,
    /// Dates set on the pills: when any is set, date words stay words.
    pub manual_dates: ManualDates,
    pub week_start: Weekday,
}

impl ResolveOptions {
    pub fn new(now: ZonedDateTime) -> Self {
        ResolveOptions {
            now,
            keep: Vec::new(),
            manual_dates: ManualDates::default(),
            week_start: Weekday::Monday,
        }
    }
}

/// A capture title, read.
#[derive(Clone, Debug, PartialEq)]
pub struct ResolvedTitle {
    /// The title the task gets: words and linked things, without property tokens or dates.
    pub title: String,
    /// The words as the date reader saw them; `highlights` point into this (bytes).
    pub text: String,
    /// Where each text segment starts in `text`: (segment index, byte offset).
    pub segment_starts: Vec<(usize, usize)>,
    /// Date words that apply, as `[start, end)` in `text`.
    pub highlights: Vec<(usize, usize)>,
    /// The phrases behind `highlights`, in order.
    pub phrases: Vec<String>,
    /// The last token of each single-value kind, in the order the kinds first came.
    pub singles: Vec<CaptureToken>,
    /// Every tag token, first to last, without repeats.
    pub tags: Vec<CaptureToken>,
    /// Every linked thing, without repeats.
    pub things: Vec<CaptureToken>,
    /// What the date words say, when they apply (no explicit date anywhere).
    pub words: Option<ParsedCapture>,
}

impl ResolvedTitle {
    /// The last token of a single-value kind.
    pub fn single(&self, kind: TokenKind) -> Option<&CaptureToken> {
        self.singles.iter().find(|t| t.kind() == kind)
    }
}

const DATE_KINDS: [TokenKind; 3] = [TokenKind::Due, TokenKind::Schedule, TokenKind::Repeat];

fn collapse(s: &str) -> String {
    tidy(s, &[',', '.', ';', ':', '!', '?'])
}

/// Read a capture title. Property tokens drop out; linked things stay as their names; date words
/// are read (and leave the title) only when no explicit date is set by a token or a pill.
pub fn resolve_title(segments: &[TitleSegment], opts: &ResolveOptions) -> ResolvedTitle {
    let mut text = String::new();
    let mut segment_starts = Vec::new();
    let mut ignore = Vec::new();
    let mut singles: Vec<CaptureToken> = Vec::new();
    let mut tags: Vec<CaptureToken> = Vec::new();
    let mut things: Vec<CaptureToken> = Vec::new();
    let mut seen_tags = Vec::new();
    let mut seen_things = Vec::new();
    for (index, segment) in segments.iter().enumerate() {
        let token = match segment {
            TitleSegment::Text(t) => {
                segment_starts.push((index, text.len()));
                text.push_str(t);
                continue;
            }
            TitleSegment::Token(token) => token,
        };
        match token {
            CaptureToken::Thing { entity, label } => {
                // Its name stays, but is never read as a date ("Prepare @Monday notes").
                let start = text.len();
                text.push_str(label);
                ignore.push((start, text.len()));
                if !seen_things.contains(entity) {
                    seen_things.push(entity.clone());
                    things.push(token.clone());
                }
            }
            CaptureToken::Tag { tag_id, label, .. } => {
                text.push(' ');
                let key = tag_id
                    .clone()
                    .unwrap_or_else(|| format!("new:{}", label.to_lowercase()));
                if !seen_tags.contains(&key) {
                    seen_tags.push(key);
                    tags.push(token.clone());
                }
            }
            _ => {
                // A property token leaves a gap, so the words on either side stay apart.
                text.push(' ');
                match singles.iter_mut().find(|t| t.kind() == token.kind()) {
                    Some(slot) => *slot = token.clone(),
                    None => singles.push(token.clone()),
                }
            }
        }
    }

    let explicit =
        singles.iter().any(|t| DATE_KINDS.contains(&t.kind())) || opts.manual_dates.any();
    // Offsets below are into the trimmed text; keep the lead to map back.
    let lead = text.len() - text.trim_start().len();
    let mut words = None;
    let title = if explicit {
        collapse(&text)
    } else {
        let shifted = ignore
            .iter()
            .map(|&(a, b): &(usize, usize)| (a.saturating_sub(lead), b.saturating_sub(lead)))
            .collect();
        let parse_opts = CaptureParseOptions {
            keep: opts.keep.clone(),
            ignore: shifted,
            week_start: opts.week_start,
        };
        let parsed = parse_capture(&text, &opts.now, &parse_opts);
        let title = collapse(if parsed.matched { &parsed.title } else { &text });
        if parsed.matched || parsed.unparsed_recurrence {
            words = Some(parsed);
        }
        title
    };
    let highlights: Vec<(usize, usize)> = words
        .as_ref()
        .map(|w| w.spans.iter().map(|&(a, b)| (a + lead, b + lead)).collect())
        .unwrap_or_default();
    ResolvedTitle {
        title,
        phrases: highlights
            .iter()
            .map(|&(a, b)| text[a..b].to_string())
            .collect(),
        text,
        segment_starts,
        highlights,
        singles,
        tags,
        things,
        words: words.filter(|w| w.matched),
    }
}

/// The dates a capture ends up with: a token, else the pills, else the words.
#[derive(Clone, Debug, PartialEq)]
pub struct CaptureDates {
    /// `YYYY-MM-DD` (a date alone sets due, 33a).
    pub due_day: Option<String>,
    /// A date with a time schedules it.
    pub scheduled_at: Option<ZonedDateTime>,
    pub recurrence: Option<CaptureRecurrence>,
}

/// A local day (`YYYY-MM-DD`) of a time, in its own zone.
pub fn local_day(at: &ZonedDateTime) -> String {
    at.date().to_string()
}

pub fn capture_dates(resolved: &ResolvedTitle, manual: &ManualDates) -> CaptureDates {
    let due = resolved.single(TokenKind::Due);
    let schedule = resolved.single(TokenKind::Schedule);
    let repeat = resolved.single(TokenKind::Repeat);
    // Per field, a token beats a hand pick; either beats date words.
    if due.is_some() || schedule.is_some() || repeat.is_some() || manual.any() {
        let recurrence = match repeat {
            Some(CaptureToken::Repeat { rule, .. }) => Some(rule.clone()),
            _ => manual.recurrence.clone(),
        };
        let due_day = match due {
            Some(CaptureToken::Due { day, .. }) => Some(day.clone()),
            _ => manual.due_day.clone(),
        };
        let scheduled_at = match schedule {
            Some(CaptureToken::Schedule { at, .. }) => Some(at.clone()),
            _ => manual
                .scheduled_at
                .clone()
                .or_else(|| recurrence.as_ref().map(|r| r.next_occurrence.clone())),
        };
        return CaptureDates {
            due_day,
            scheduled_at,
            recurrence,
        };
    }
    match &resolved.words {
        None => CaptureDates {
            due_day: None,
            scheduled_at: None,
            recurrence: None,
        },
        Some(w) => CaptureDates {
            due_day: w.due_date.as_ref().map(local_day),
            scheduled_at: w.scheduled_at.clone(),
            recurrence: w.recurrence.clone(),
        },
    }
}

/// The pills a hand clear empties that the title could fill again.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ClearedDateField {
    Due,
    Schedule,
    Repeat,
    Remind,
}

impl ClearedDateField {
    fn kind(self) -> TokenKind {
        match self {
            ClearedDateField::Due => TokenKind::Due,
            ClearedDateField::Schedule => TokenKind::Schedule,
            ClearedDateField::Repeat => TokenKind::Repeat,
            ClearedDateField::Remind => TokenKind::Remind,
        }
    }
}

/// The phrases to keep as words when a date pill is cleared by hand, so the clear sticks
/// (MOD-133): the field's token words, and of the date words only the phrase behind this field
/// when one is ("every week" for a cleared repeat), else all of them.
pub fn keep_on_clear(
    segments: &[TitleSegment],
    field: ClearedDateField,
    opts: &ResolveOptions,
) -> Vec<String> {
    let mut added: Vec<String> = Vec::new();
    // The title once the field's tokens have fallen back to their words.
    let after: Vec<TitleSegment> = segments
        .iter()
        .map(|s| match s {
            TitleSegment::Token(t) if t.kind() == field.kind() => {
                let text = t.token_text();
                if !text.trim().is_empty() {
                    added.push(text.clone());
                }
                TitleSegment::Text(text)
            }
            other => other.clone(),
        })
        .collect();
    // A reminder is never read from words: its token's words are enough.
    if field == ClearedDateField::Remind {
        return added;
    }
    let mut manual = opts.manual_dates.clone();
    match field {
        ClearedDateField::Due => manual.due_day = None,
        ClearedDateField::Schedule => manual.scheduled_at = None,
        _ => manual.recurrence = None,
    }
    let read = |added: &[String], extra: Option<&String>| {
        let mut keep = opts.keep.clone();
        keep.extend(added.iter().cloned());
        keep.extend(extra.cloned());
        let o = ResolveOptions {
            keep,
            manual_dates: manual.clone(),
            ..opts.clone()
        };
        let resolved = resolve_title(&after, &o);
        let d = capture_dates(&resolved, &manual);
        let value = match field {
            ClearedDateField::Due => d.due_day.is_some(),
            ClearedDateField::Schedule => d.scheduled_at.is_some(),
            _ => d.recurrence.is_some(),
        };
        (resolved, value)
    };
    // A round per phrase the words could still set it from; three is plenty.
    for _ in 0..3 {
        let (resolved, value) = read(&added, None);
        if !value || resolved.words.is_none() {
            break;
        }
        let fresh: Vec<String> = resolved
            .phrases
            .iter()
            .filter(|p| !added.contains(p))
            .cloned()
            .collect();
        if fresh.is_empty() {
            break;
        }
        if let Some(behind) = fresh.iter().find(|p| !read(&added, Some(p)).1) {
            added.push(behind.clone());
            break;
        }
        added.extend(fresh);
    }
    added
}

// ── typed lines (subtasks, pasted lists) ────────────────────────────────────

#[derive(Clone, Debug, PartialEq)]
pub struct PlainPerson {
    pub user_id: String,
    pub name: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct PlainTeam {
    pub id: String,
    pub name: String,
    pub letters: Option<String>,
    pub color: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct PlainTag {
    pub id: String,
    pub name: String,
    pub color: Option<String>,
}

/// Who and what a typed line's `@` and `#` words can name.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct PlainLineContext {
    pub people: Vec<PlainPerson>,
    pub teams: Vec<PlainTeam>,
    pub tags: Vec<PlainTag>,
}

/// One finished `#word` / `@word` / `/word` in a line: `[start, end)` bytes, sigil included.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SigilWord {
    pub sigil: char,
    pub word: String,
    pub start: usize,
    pub end: usize,
}

/// Every finished sigil word in `text`: a sigil at a token start (line start or after
/// whitespace) and a word running to whitespace or the next `@` / `#`, then whitespace (or the
/// end, when `final_word`). `#123` and symbols inside words (`C#`) are skipped.
pub fn find_sigil_words(text: &str, sigils: &[char], final_word: bool) -> Vec<SigilWord> {
    let mut out = Vec::new();
    let chars: Vec<(usize, char)> = text.char_indices().collect();
    let mut i = 0;
    while i < chars.len() {
        let (start, c) = chars[i];
        if !matches!(c, '@' | '#' | '/') {
            i += 1;
            continue;
        }
        let mut j = i + 1;
        while j < chars.len()
            && !chars[j].1.is_whitespace()
            && chars[j].1 != '@'
            && chars[j].1 != '#'
        {
            j += 1;
        }
        if j == i + 1 {
            i += 1;
            continue;
        }
        let end = chars.get(j).map_or(text.len(), |&(b, _)| b);
        let token_start = i == 0 || chars[i - 1].1.is_whitespace();
        let finished = chars.get(j).map_or(final_word, |&(_, n)| n.is_whitespace());
        let word = &text[start + 1..end];
        let literal = c == '#' && word.bytes().all(|b| b.is_ascii_digit());
        if sigils.contains(&c) && token_start && finished && !literal {
            out.push(SigilWord {
                sigil: c,
                word: word.to_string(),
                start,
                end,
            });
        }
        i = j;
    }
    out
}

/// "anna" names "Anna Kowalski" (a first name or the whole name, no spaces).
fn name_matches(name: &str, word: &str) -> bool {
    let w = word.to_lowercase();
    let full = name.to_lowercase();
    full.split_whitespace().collect::<String>() == w
        || full.split_whitespace().next() == Some(w.as_str())
}

/// A line typed without menus as segments: `@word` naming exactly one person or team and
/// `#word` naming an existing tag become tokens; anything else stays text. `/today`-family
/// commands stay in the words, where the date reader takes them.
pub fn segments_from_line(line: &str, ctx: &PlainLineContext) -> Vec<TitleSegment> {
    let mut segments = Vec::new();
    let mut at = 0;
    for w in find_sigil_words(line, &['@', '#'], true) {
        let token = if w.sigil == '@' {
            let people: Vec<&PlainPerson> = ctx
                .people
                .iter()
                .filter(|p| name_matches(&p.name, &w.word))
                .collect();
            let teams: Vec<&PlainTeam> = ctx
                .teams
                .iter()
                .filter(|t| name_matches(&t.name, &w.word))
                .collect();
            match (people.as_slice(), teams.as_slice()) {
                ([p], []) => Some(CaptureToken::Person {
                    user_id: p.user_id.clone(),
                    label: p.name.clone(),
                }),
                ([], [t]) => Some(CaptureToken::Team {
                    team_id: t.id.clone(),
                    label: t.name.clone(),
                    letters: t.letters.clone(),
                    color: t.color.clone(),
                }),
                _ => None,
            }
        } else {
            ctx.tags
                .iter()
                .find(|t| t.name.to_lowercase() == w.word.to_lowercase())
                .map(|t| CaptureToken::Tag {
                    tag_id: Some(t.id.clone()),
                    label: t.name.clone(),
                    color: t.color.clone(),
                })
        };
        let Some(token) = token else { continue };
        if w.start > at {
            segments.push(TitleSegment::Text(line[at..w.start].to_string()));
        }
        segments.push(TitleSegment::Token(token));
        at = w.end;
    }
    if at < line.len() {
        segments.push(TitleSegment::Text(line[at..].to_string()));
    }
    segments
}

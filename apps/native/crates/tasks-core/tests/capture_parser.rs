//! NT-28: the capture parser, ported one to one from `apps/app/src/features/tasks/parse/`
//! `capture-parser.test.ts` (44 cases) and `paste-list.test.ts` (7 cases).
//!
//! TypeScript's "local" dates (`new Date(2026, 9, 9, 10)`) are written here in a named zone
//! (Europe/Warsaw); "now" and the zone are parameters. Spans are byte offsets into the trimmed
//! input (the TypeScript ones are UTF-16 offsets; every input here is ASCII, so they agree).
//! The "/next week" cases run with a Monday week start, as the TypeScript file sets.
//!
//! Every case is ported; none is skipped.

use jiff::civil::{date, Date};
use jiff::tz::TimeZone;
use jiff::ZonedDateTime;
use moduo_contracts::vocab::PriorityLevel;
use moduo_tasks_core::capture_parser::paste_list::{
    is_pasted_list, keep_as_one, parse_pasted_list, KeptAsOne, PastedItem, PASTE_CAP,
};
use moduo_tasks_core::capture_parser::{
    capture_dates, keep_on_clear, parse_capture, resolve_title, segments_from_line,
    CaptureParseOptions, CaptureToken, ClearedDateField, EntityRef, ManualDates, ParsedCapture,
    PlainLineContext, PlainPerson, PlainTag, PlainTeam, ResolveOptions, TitleSegment, TokenKind,
};

fn tz() -> TimeZone {
    TimeZone::get("Europe/Warsaw").expect("tzdb")
}

/// Friday 9 October 2026, 10:00 local — the research probe's reference time.
fn friday_10am() -> ZonedDateTime {
    date(2026, 10, 9)
        .at(10, 0, 0, 0)
        .to_zoned_datetime(tz())
        .expect("a time")
}

fn parse(text: &str) -> ParsedCapture {
    parse_capture(text, &friday_10am(), &CaptureParseOptions::default())
}

fn parse_keep(text: &str, keep: &[&str]) -> ParsedCapture {
    let opts = CaptureParseOptions {
        keep: keep.iter().map(|s| s.to_string()).collect(),
        ..Default::default()
    };
    parse_capture(text, &friday_10am(), &opts)
}

fn opts() -> ResolveOptions {
    ResolveOptions::new(friday_10am())
}

fn opts_keep(keep: &[&str]) -> ResolveOptions {
    ResolveOptions {
        keep: keep.iter().map(|s| s.to_string()).collect(),
        ..opts()
    }
}

fn text(s: &str) -> TitleSegment {
    TitleSegment::Text(s.to_string())
}

fn token(t: CaptureToken) -> TitleSegment {
    TitleSegment::Token(t)
}

fn day(y: i16, m: i8, d: i8) -> Date {
    date(y, m, d)
}

fn has_part(rrule: &str, part: &str) -> bool {
    rrule.split(';').any(|p| p == part)
}

fn ctx() -> PlainLineContext {
    PlainLineContext {
        people: vec![
            PlainPerson {
                user_id: "u-sam".into(),
                name: "Sam Ortiz".into(),
            },
            PlainPerson {
                user_id: "u-ana".into(),
                name: "Ana Lee".into(),
            },
        ],
        teams: vec![PlainTeam {
            id: "t-design".into(),
            name: "Design".into(),
            letters: Some("DS".into()),
            color: None,
        }],
        tags: vec![PlainTag {
            id: "g-client".into(),
            name: "client".into(),
            color: Some("blue".into()),
        }],
    }
}

// ── parseCapture — keeps the words people typed (tasks-v3 AC1.3) ──────────────

#[test]
fn a_bare_month_is_a_word_not_a_date() {
    let p = parse("Send March report");
    assert_eq!(p.title, "Send March report");
    assert!(p.due_date.is_none());
    assert!(p.scheduled_at.is_none());
    assert!(!p.matched);
}

#[test]
fn a_clear_day_still_parses_and_its_connective_goes_with_it() {
    let p = parse("Essay by Dec 15 #school @ola p1");
    assert_eq!(p.title, "Essay #school @ola p1");
    let due = p.due_date.expect("due");
    assert_eq!(due.month(), 12);
    assert_eq!(due.day(), 15);
}

#[test]
fn numbers_that_arent_dates_stay_text() {
    for t in ["Buy 2 apples", "Plan Q3", "Review PR 123"] {
        let p = parse(t);
        assert_eq!(p.title, t);
        assert!(!p.matched, "{t}");
    }
}

// ── parseCapture — a bare hour is daytime ──────────────────────────────────────

#[test]
fn at_5_is_5_pm_today_not_5_am_tomorrow() {
    let p = parse("Call Mike at 5");
    assert_eq!(p.title, "Call Mike");
    let at = p.scheduled_at.expect("scheduled");
    assert_eq!(at.hour(), 17);
    assert_eq!(at.minute(), 0);
    assert_eq!(at.day(), 9);
}

#[test]
fn at_5_30_is_17_30_at_9_stays_morning_tomorrow_since_9_am_has_passed() {
    let half = parse("meet at 5:30").scheduled_at.expect("half");
    assert_eq!(half.hour(), 17);
    assert_eq!(half.minute(), 30);
    let nine = parse("standup at 9").scheduled_at.expect("nine");
    assert_eq!(nine.hour(), 9);
    assert_eq!(nine.day(), 10);
}

#[test]
fn an_explicit_am_pm_a_24_hour_or_zero_padded_time_is_taken_as_typed() {
    assert_eq!(parse("run at 5am").scheduled_at.map(|t| t.hour()), Some(5));
    assert_eq!(parse("call at 17").scheduled_at.map(|t| t.hour()), Some(17));
    assert_eq!(
        parse("train at 05:30").scheduled_at.map(|t| t.hour()),
        Some(5)
    );
}

#[test]
fn a_zero_padded_day_doesnt_make_the_time_24_hour() {
    assert_eq!(
        parse("Dentist Oct 15 at 3").scheduled_at.map(|t| t.hour()),
        Some(15)
    );
    assert_eq!(
        parse("Dentist 2026-10-15 at 3")
            .scheduled_at
            .map(|t| t.hour()),
        Some(15)
    );
}

#[test]
fn a_named_day_keeps_its_day_with_the_daytime_hour() {
    let at = parse("Dentist Monday at 3").scheduled_at.expect("at");
    assert_eq!(at.weekday(), jiff::civil::Weekday::Monday);
    assert_eq!(at.hour(), 15);
}

// ── parseCapture — a date and a repeat both stick ──────────────────────────────

#[test]
fn tomorrow_3pm_every_week_starts_the_weekly_repeat_tomorrow_at_3_pm() {
    let p = parse("Team sync tomorrow 3pm every week");
    assert_eq!(p.title, "Team sync");
    let start = p.scheduled_at.expect("start");
    assert_eq!(start.day(), 10);
    assert_eq!(start.hour(), 15);
    let rec = p.recurrence.expect("recurrence");
    assert_eq!(rec.dtstart.day(), 10);
    assert!(has_part(&rec.rrule, "FREQ=WEEKLY"), "{}", rec.rrule);
}

#[test]
fn every_month_on_the_1st_repeats_on_the_1st_and_leaves_the_title_clean() {
    let p = parse("Pay rent every month on the 1st");
    assert_eq!(p.title, "Pay rent");
    let next = p.scheduled_at.expect("next");
    assert_eq!(next.day(), 1);
    assert_eq!(next.month(), 11); // 1 November: October's 1st has passed
    assert!(has_part(&p.recurrence.expect("rec").rrule, "BYMONTHDAY=1"));
}

#[test]
fn an_ordinal_that_names_a_place_isnt_a_day() {
    let p = parse("Clean the office every month on the 3rd floor");
    assert_eq!(p.title, "Clean the office on the 3rd floor");
    assert!(!p.recurrence.expect("rec").rrule.contains("BYMONTHDAY"));
}

#[test]
fn a_connective_before_a_repeat_stays_its_often_a_verbs() {
    assert_eq!(parse("Log on every day").title, "Log on");
    assert_eq!(
        parse("On-call handover every friday").title,
        "On-call handover"
    );
}

#[test]
fn words_between_the_repeat_and_its_day_stay_in_the_title() {
    let p = parse("Pay rent every month for the flat on the 1st");
    assert_eq!(p.title, "Pay rent for the flat");
    assert!(has_part(&p.recurrence.expect("rec").rrule, "BYMONTHDAY=1"));
}

#[test]
fn a_time_inside_the_repeat_lends_its_clock_not_its_day() {
    let p = parse("Standup every weekday at 9");
    assert_eq!(p.title, "Standup");
    let next = p.scheduled_at.expect("next");
    assert_eq!(next.hour(), 9);
    assert_eq!(next.weekday(), jiff::civil::Weekday::Monday); // Friday 9 AM has passed
}

#[test]
fn every_friday_at_5_is_today_at_5_pm() {
    let next = parse("Timesheet every friday at 5")
        .scheduled_at
        .expect("next");
    assert_eq!(next.day(), 9);
    assert_eq!(next.hour(), 17);
}

#[test]
fn an_unknown_repeat_is_flagged_never_guessed() {
    let p = parse("Water plants every so often");
    assert!(p.recurrence.is_none());
    assert!(p.unparsed_recurrence);
    assert_eq!(p.title, "Water plants every so often");
}

// ── parseCapture — the `/` date commands (33a, RF-1's grammar) ──────────────────

#[test]
fn slash_tomorrow_sets_the_due_date_and_leaves_the_title() {
    let p = parse("Send the March report /tomorrow");
    assert_eq!(p.title, "Send the March report");
    assert_eq!(p.due_date.map(|d| d.date()), Some(day(2026, 10, 10)));
    assert!(p.scheduled_at.is_none());
}

#[test]
fn slash_next_week_is_the_coming_monday_an_explicit_command_wins_over_date_words() {
    let p = parse("Prepare Monday notes /next week");
    assert_eq!(p.title, "Prepare Monday notes");
    assert_eq!(p.due_date.map(|d| d.date()), Some(day(2026, 10, 12)));
}

#[test]
fn a_time_with_the_command_schedules_on_that_day_a_repeat_keeps_its_own_start() {
    let timed = parse("Call Anna at 3pm /tomorrow");
    assert_eq!(timed.title, "Call Anna");
    let at = timed.scheduled_at.expect("at");
    assert_eq!(at.date(), day(2026, 10, 10));
    assert_eq!(at.hour(), 15);
    let worded = parse("Call Anna Friday at 3pm /tomorrow");
    assert_eq!(worded.title, "Call Anna Friday");
    for odd in [
        "Call Anna at 3 p.m. /tomorrow",
        "Call Anna at 3 o'clock /tomorrow",
        "Call Anna 3PM-4PM /tomorrow",
    ] {
        assert_eq!(parse(odd).title, "Call Anna", "{odd}");
    }
    assert_eq!(
        worded.scheduled_at.map(|t| t.date()),
        Some(day(2026, 10, 10))
    );
    let repeat = parse("Standup every Monday /next week");
    assert!(repeat.recurrence.is_some());
    assert_eq!(repeat.title, "Standup");
}

#[test]
fn a_repeat_typed_with_a_command_starts_on_the_commands_day() {
    let p = parse("Pay rent /tomorrow every month");
    assert_eq!(p.title, "Pay rent");
    assert_eq!(p.recurrence.expect("rec").dtstart.date(), day(2026, 10, 10));
}

#[test]
fn a_slash_inside_a_word_is_text_and_or() {
    assert_eq!(
        parse("Decide and/or delegate").title,
        "Decide and/or delegate"
    );
}

// ── parseCapture — keeps the words people typed: Esc on a highlight (AC10.5) ───

#[test]
fn reports_where_the_recognised_words_are_for_the_highlight() {
    let t = "Call Anna tomorrow 3pm";
    let p = parse(t);
    let phrases: Vec<&str> = p.spans.iter().map(|&(a, b)| &t[a..b]).collect();
    assert_eq!(phrases, vec!["tomorrow 3pm"]);
    assert!(parse("Send March report").spans.is_empty());
}

#[test]
fn a_kept_phrase_stays_words_and_is_never_read_as_a_date() {
    let p = parse_keep("Prepare Monday notes", &["Monday"]);
    assert_eq!(p.title, "Prepare Monday notes");
    assert!(!p.matched);
    assert!(p.due_date.is_none());
}

#[test]
fn keeping_one_phrase_leaves_the_others_read() {
    let p = parse_keep("Prepare Monday notes tomorrow", &["monday"]);
    assert_eq!(p.title, "Prepare Monday notes");
    assert_eq!(p.due_date.map(|d| d.day()), Some(10));
}

#[test]
fn an_ignored_range_a_linked_things_name_is_never_a_date() {
    let o = CaptureParseOptions {
        ignore: vec![(5, 17)],
        ..Default::default()
    };
    let p = parse_capture("Read Friday recap at 5", &friday_10am(), &o);
    assert_eq!(p.title, "Read Friday recap");
    let at = p.scheduled_at.expect("at");
    assert_eq!(at.hour(), 17);
    assert_eq!(at.day(), 9);
}

// ── capture title tokens — grammar tokens (AC10.3, AC10.4) ─────────────────────

#[test]
fn at_person_assigns_and_leaves_the_title() {
    let r = resolve_title(
        &[
            text("Review the brief "),
            token(CaptureToken::Person {
                user_id: "u-sam".into(),
                label: "Sam Ortiz".into(),
            }),
        ],
        &opts(),
    );
    assert_eq!(r.title, "Review the brief");
    assert!(
        matches!(r.single(TokenKind::Person), Some(CaptureToken::Person { user_id, .. }) if user_id == "u-sam")
    );
}

#[test]
fn at_anna_a_contact_stays_in_the_title_as_words_and_becomes_a_link() {
    let anna = EntityRef {
        kind: "contact".into(),
        id: "c-anna".into(),
    };
    let r = resolve_title(
        &[
            text("Call "),
            token(CaptureToken::Thing {
                entity: anna.clone(),
                label: "Anna Kowalski".into(),
            }),
            text(" about the launch"),
        ],
        &opts(),
    );
    assert_eq!(r.title, "Call Anna Kowalski about the launch");
    let refs: Vec<EntityRef> = r
        .things
        .iter()
        .filter_map(|t| match t {
            CaptureToken::Thing { entity, .. } => Some(entity.clone()),
            _ => None,
        })
        .collect();
    assert_eq!(refs, vec![anna]);
}

#[test]
fn slash_tomorrow_sets_the_due_date_and_leaves_the_title_typed_or_picked() {
    let typed = resolve_title(
        &segments_from_line("Send invoice /tomorrow", &ctx()),
        &opts(),
    );
    assert_eq!(typed.title, "Send invoice");
    assert_eq!(
        capture_dates(&typed, &ManualDates::default())
            .due_day
            .as_deref(),
        Some("2026-10-10")
    );
    let picked = resolve_title(
        &[
            text("Send invoice "),
            token(CaptureToken::Due {
                day: "2026-10-10".into(),
                label: "Tomorrow".into(),
            }),
        ],
        &opts(),
    );
    assert_eq!(picked.title, "Send invoice");
    assert_eq!(
        capture_dates(&picked, &ManualDates::default())
            .due_day
            .as_deref(),
        Some("2026-10-10")
    );
}

#[test]
fn c_sharp_hash_123_and_and_or_stay_text() {
    for t in ["Learn C# basics", "Fix #123", "Decide and/or delegate"] {
        let r = resolve_title(&segments_from_line(t, &ctx()), &opts());
        assert_eq!(r.title, t);
        assert!(r.tags.is_empty());
    }
}

#[test]
fn a_typed_line_at_first_name_assigns_at_team_routes_hash_tag_tags_an_unknown_at_stays() {
    let r = resolve_title(
        &segments_from_line("Banner @design @sam #client for @nobody", &ctx()),
        &opts(),
    );
    assert_eq!(r.title, "Banner for @nobody");
    assert!(
        matches!(r.single(TokenKind::Team), Some(CaptureToken::Team { team_id, .. }) if team_id == "t-design")
    );
    assert!(
        matches!(r.single(TokenKind::Person), Some(CaptureToken::Person { user_id, .. }) if user_id == "u-sam")
    );
    let ids: Vec<Option<String>> = r
        .tags
        .iter()
        .map(|t| match t {
            CaptureToken::Tag { tag_id, .. } => tag_id.clone(),
            _ => None,
        })
        .collect();
    assert_eq!(ids, vec![Some("g-client".to_string())]);
}

#[test]
fn an_explicit_date_wins_date_words_then_stay_the_persons_words() {
    let r = resolve_title(
        &[
            text("Prepare Monday notes "),
            token(CaptureToken::Due {
                day: "2026-10-14".into(),
                label: "Oct 14".into(),
            }),
        ],
        &opts(),
    );
    assert_eq!(r.title, "Prepare Monday notes");
    assert!(r.highlights.is_empty());
    assert_eq!(
        capture_dates(&r, &ManualDates::default())
            .due_day
            .as_deref(),
        Some("2026-10-14")
    );
    // A date set on the pill counts the same.
    let manual = ManualDates {
        due_day: Some("2026-10-20".into()),
        ..Default::default()
    };
    let pill = resolve_title(
        &[text("Prepare Monday notes")],
        &ResolveOptions {
            manual_dates: manual.clone(),
            ..opts()
        },
    );
    assert_eq!(pill.title, "Prepare Monday notes");
    assert_eq!(
        capture_dates(&pill, &manual).due_day.as_deref(),
        Some("2026-10-20")
    );
}

#[test]
fn date_words_leave_the_title_highlighted_where_they_are_esc_keeps_them() {
    let segments = vec![
        text("Call "),
        token(CaptureToken::Person {
            user_id: "u-ana".into(),
            label: "Ana Lee".into(),
        }),
        text(" tomorrow 3pm"),
    ];
    let r = resolve_title(&segments, &opts());
    assert_eq!(r.title, "Call");
    assert_eq!(r.phrases, vec!["tomorrow 3pm".to_string()]);
    let at = capture_dates(&r, &ManualDates::default())
        .scheduled_at
        .expect("at");
    assert_eq!(at.day(), 10);
    assert_eq!(at.hour(), 15);
    let kept = resolve_title(&segments, &opts_keep(&["tomorrow 3pm"]));
    assert_eq!(kept.title, "Call tomorrow 3pm");
    assert!(kept.highlights.is_empty());
}

#[test]
fn a_thing_named_like_a_date_stays_a_name() {
    let r = resolve_title(
        &[
            text("Read "),
            token(CaptureToken::Thing {
                entity: EntityRef {
                    kind: "note".into(),
                    id: "n1".into(),
                },
                label: "Monday notes".into(),
            }),
        ],
        &opts(),
    );
    assert_eq!(r.title, "Read Monday notes");
    assert!(capture_dates(&r, &ManualDates::default()).due_day.is_none());
}

#[test]
fn the_last_token_of_a_single_value_field_wins_tags_add_up() {
    let r = resolve_title(
        &[
            token(CaptureToken::Priority {
                level: PriorityLevel::Low,
                label: "Low".into(),
            }),
            text("Ship it "),
            token(CaptureToken::Tag {
                tag_id: Some("a".into()),
                label: "one".into(),
                color: None,
            }),
            token(CaptureToken::Tag {
                tag_id: None,
                label: "two".into(),
                color: None,
            }),
            token(CaptureToken::Tag {
                tag_id: Some("a".into()),
                label: "one".into(),
                color: None,
            }),
            token(CaptureToken::Priority {
                level: PriorityLevel::High,
                label: "High".into(),
            }),
        ],
        &opts(),
    );
    assert_eq!(r.title, "Ship it");
    assert!(matches!(
        r.single(TokenKind::Priority),
        Some(CaptureToken::Priority {
            level: PriorityLevel::High,
            ..
        })
    ));
    let labels: Vec<String> = r.tags.iter().map(|t| t.label().to_string()).collect();
    assert_eq!(labels, vec!["one".to_string(), "two".to_string()]);
}

// ── parseCapture — "now" is a word (MOD-133) ───────────────────────────────────

#[test]
fn now_stays_in_the_sentence_wherever_it_is() {
    for t in [
        "Call back now",
        "Do it right now",
        "Now fix the bug",
        "Fine for now",
    ] {
        let p = parse(t);
        assert_eq!(p.title, t);
        assert!(!p.matched, "{t}");
        assert!(p.spans.is_empty());
    }
}

#[test]
fn a_real_time_beside_now_still_reads() {
    let p = parse("Call back now or at 5");
    assert_eq!(p.scheduled_at.map(|t| t.hour()), Some(17));
    assert_eq!(p.title, "Call back now or");
}

#[test]
fn today_tonight_a_weekday_a_date_and_a_time_all_still_read() {
    assert_eq!(parse("Ship today").due_date.map(|d| d.day()), Some(9));
    assert!(parse("Ship tonight").matched);
    assert_eq!(parse("Ship Monday").due_date.map(|d| d.day()), Some(12));
    assert_eq!(parse("Ship Oct 20").due_date.map(|d| d.day()), Some(20));
    assert_eq!(
        parse("Ship at 3pm").scheduled_at.map(|t| t.hour()),
        Some(15)
    );
}

// ── keepOnClear — a date cleared by hand stays cleared (MOD-133) ───────────────

#[test]
fn keeps_the_date_words_it_came_from_and_the_title_keeps_them_too() {
    let segments = vec![text("Call the printer tomorrow 3pm")];
    assert!(
        capture_dates(&resolve_title(&segments, &opts()), &ManualDates::default())
            .scheduled_at
            .is_some()
    );
    let kept = keep_on_clear(&segments, ClearedDateField::Schedule, &opts());
    assert_eq!(kept, vec!["tomorrow 3pm".to_string()]);
    let keep: Vec<&str> = kept.iter().map(String::as_str).collect();
    let after = resolve_title(&segments, &opts_keep(&keep));
    assert!(capture_dates(&after, &ManualDates::default())
        .scheduled_at
        .is_none());
    assert_eq!(after.title, "Call the printer tomorrow 3pm");
}

#[test]
fn keeps_a_tokens_words_which_would_read_as_a_date_once_theyre_text() {
    let segments = vec![
        text("Pay the rent "),
        token(CaptureToken::Due {
            day: "2026-10-10".into(),
            label: "Tomorrow".into(),
        }),
    ];
    let kept = keep_on_clear(&segments, ClearedDateField::Due, &opts());
    assert_eq!(kept, vec!["Tomorrow".to_string()]);
    // The token falls back to its words: kept, they set nothing.
    let keep: Vec<&str> = kept.iter().map(String::as_str).collect();
    let after = resolve_title(&[text("Pay the rent Tomorrow")], &opts_keep(&keep));
    assert!(capture_dates(&after, &ManualDates::default())
        .due_day
        .is_none());
    assert_eq!(after.title, "Pay the rent Tomorrow");
}

#[test]
fn a_reminders_token_words_are_kept_they_hold_a_date_and_a_time() {
    let at = date(2026, 10, 16)
        .at(16, 0, 0, 0)
        .to_zoned_datetime(tz())
        .expect("at");
    let segments = vec![
        text("Pay the rent "),
        token(CaptureToken::Remind {
            at,
            label: "Remind Oct 16, 4:00 PM".into(),
        }),
    ];
    assert_eq!(
        keep_on_clear(&segments, ClearedDateField::Remind, &opts()),
        vec!["Remind Oct 16, 4:00 PM".to_string()]
    );
}

#[test]
fn a_cleared_repeat_keeps_only_the_repeats_words_the_date_still_schedules() {
    let segments = vec![text("Standup tomorrow 9am every weekday")];
    let kept = keep_on_clear(&segments, ClearedDateField::Repeat, &opts());
    assert_eq!(kept, vec!["every weekday".to_string()]);
    let keep: Vec<&str> = kept.iter().map(String::as_str).collect();
    let dates = capture_dates(
        &resolve_title(&segments, &opts_keep(&keep)),
        &ManualDates::default(),
    );
    assert!(dates.recurrence.is_none());
    assert_eq!(dates.scheduled_at.map(|t| t.hour()), Some(9));
}

#[test]
fn a_date_picked_by_hand_with_no_words_behind_it_keeps_nothing() {
    let o = ResolveOptions {
        manual_dates: ManualDates {
            due_day: Some("2026-10-12".into()),
            ..Default::default()
        },
        ..opts()
    };
    assert!(keep_on_clear(&[text("Pay the rent")], ClearedDateField::Due, &o).is_empty());
}

#[test]
fn a_kept_weekday_label_is_a_whole_word_longer_words_around_it_still_read() {
    // A cleared Due token picked a few days out keeps its "Mon" or "Sat".
    let monthly = parse_keep("Pay rent Mon every month", &["Mon"]);
    assert!(monthly
        .recurrence
        .expect("rec")
        .rrule
        .contains("FREQ=MONTHLY"));
    assert_eq!(monthly.title, "Pay rent Mon");
    let monday = parse_keep("Pay rent Mon next Monday", &["Mon"]);
    assert_eq!(monday.due_date.map(|d| d.day()), Some(12));
    let saturday = parse_keep("Walk Saturday 3pm", &["Sat"]);
    let at = saturday.scheduled_at.expect("at");
    assert_eq!(at.day(), 10);
    assert_eq!(at.hour(), 15);
    // The label itself stays a word.
    assert!(!parse_keep("Ship Mon", &["Mon"]).matched);
}

#[test]
fn date_words_a_hand_pick_was_hiding_are_kept_once_its_cleared() {
    // The pick won over the words; cleared, the words would set it again.
    let o = ResolveOptions {
        manual_dates: ManualDates {
            due_day: Some("2026-10-12".into()),
            ..Default::default()
        },
        ..opts()
    };
    let kept = keep_on_clear(&[text("Essay due Friday")], ClearedDateField::Due, &o);
    assert_eq!(kept, vec!["Friday".to_string()]);
}

// ── a pasted list (AC10.8) ─────────────────────────────────────────────────────

fn item(title: &str, children: &[&str]) -> PastedItem {
    PastedItem {
        title: title.into(),
        children: children.iter().map(|s| s.to_string()).collect(),
    }
}

#[test]
fn two_or_more_lines_with_words_make_a_list_one_line_doesnt() {
    assert!(!is_pasted_list("Buy milk"));
    assert!(!is_pasted_list("Buy milk\n\n"));
    assert!(is_pasted_list("Buy milk\nCall Mo"));
}

#[test]
fn strips_bullets_numbers_and_boxes_skips_done_lines_and_blanks() {
    let list = parse_pasted_list(
        "- Buy milk\n\n2. Call Mo\n* [ ] Book flights\n[x] Pay rent\n• Pack",
        PASTE_CAP,
    );
    let titles: Vec<&str> = list.items.iter().map(|i| i.title.as_str()).collect();
    assert_eq!(titles, vec!["Buy milk", "Call Mo", "Book flights", "Pack"]);
    assert_eq!(list.skipped_done, 1);
    assert_eq!(list.count, 4);
}

#[test]
fn indented_lines_become_subtasks_of_the_line_above_deeper_levels_flatten() {
    let list = parse_pasted_list(
        "Launch\n  Write copy\n    Proofread\n\tShip\nRetro\n  Notes",
        PASTE_CAP,
    );
    assert_eq!(
        list.items,
        vec![
            item("Launch", &["Write copy", "Proofread", "Ship"]),
            item("Retro", &["Notes"])
        ]
    );
    assert_eq!(list.count, 6);
}

#[test]
fn caps_at_500_tasks_and_counts_the_rest() {
    let t: Vec<String> = (1..=612).map(|i| format!("Task {i}")).collect();
    let list = parse_pasted_list(&t.join("\n"), PASTE_CAP);
    assert_eq!(list.count, PASTE_CAP);
    assert_eq!(list.items.len(), 500);
    assert_eq!(list.over_cap, 112);
}

#[test]
fn a_parent_past_the_cap_takes_its_subtasks_with_it() {
    let list = parse_pasted_list("A\nB\n  b1\n  b2", 1);
    assert_eq!(list.items, vec![item("A", &[])]);
    assert_eq!(list.over_cap, 3);
}

#[test]
fn a_done_parents_subtasks_stand_on_their_own() {
    let list = parse_pasted_list("[x] Done thing\n  Follow-up\nNext", PASTE_CAP);
    let titles: Vec<&str> = list.items.iter().map(|i| i.title.as_str()).collect();
    assert_eq!(titles, vec!["Follow-up", "Next"]);
    assert_eq!(list.skipped_done, 1);
}

#[test]
fn keep_as_one_the_first_line_is_the_title_the_rest_the_description() {
    assert_eq!(
        keep_as_one("\n- Plan trip\nbook flights\nhotel\n"),
        KeptAsOne {
            title: "Plan trip".into(),
            description: "book flights\nhotel".into()
        }
    );
}

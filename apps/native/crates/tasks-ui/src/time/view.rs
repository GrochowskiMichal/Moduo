//! The time surfaces' drawing (old `time_view.rs`; app `tasks_time.rs` `detail_rows`,
//! `open_report`): the detail pane's Tracked row with the timer and your entries, and the time
//! report sheet (`--sheet-w-lg`, from the right).

use moduo_contracts::model::Task;
use moduo_tasks_core::time_report::{ReportGroupBy, REPORT_PERIODS};
use moduo_tokens::Token;
use moduo_ui::primitives::{
    Button, ButtonSize, ButtonVariant, MenuState, Overlays, SegmentedControl, SegmentedSize,
    Select, SelectSize, Sheet, SheetSide, Switch, SwitchSize,
};
use moduo_ui::rune::{self, El, ScrollSpec, TextEdit};
use moduo_ui::text::{self, Family};
use moduo_ui::{sp, theme, IconName};

use super::report::{FAILED, NO_TIME, ROUND, TITLE};
use super::{
    entry_field_key, tracked_label, TimeState, ADD_KEY, ADD_PLACEHOLDER, ENTRIES_FAILED,
    YOUR_ENTRIES,
};
use crate::capture::field::EditField;
use crate::host::{on, on_tx, TasksHost};
use crate::ui::TasksUi;
use crate::words::format_duration;

fn sm(words: impl Into<String>, ink: Token) -> El {
    text::styled(words, text::body(Token::TextSm), ink)
}

fn time_of<S: TasksHost>(s: &mut S) -> &mut TimeState {
    &mut s.tasks().time
}

fn period_lens<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut time_of(s).period_menu
}

fn edit_lens<S: TasksHost>(s: &mut S) -> &mut TextEdit {
    let t = time_of(s);
    match t.editing.as_mut() {
        Some(e) => &mut e.field,
        None => &mut t.scratch,
    }
}

/// A read that failed, said in place (`key` finds it).
fn failed_line(key: &str, words: &str) -> El {
    rune::el()
        .key(key.to_string())
        .label(words.to_string())
        .child(sm(words.to_string(), Token::Destructive))
}

/// The detail pane's Tracked row (`detail-time`, `tracked_label`) and, open, the task's timer and
/// entries. Nothing unless there is something to show (`TimeState::shows_tracked`).
pub fn tracked_view<S: TasksHost>(t: &TasksUi, task: &Task) -> El {
    let time = &t.time;
    if !time.shows_tracked(task) {
        return rune::el();
    }
    let id = task.id.clone();
    let row = Button::new(tracked_label(task, time.is_running(&task.id)))
        .key("detail-time")
        .variant(ButtonVariant::Ghost)
        .on_press(on::<S>(move |t| t.time.toggle_entries(&id, &mut t.out)))
        .build();
    let mut col = rune::col()
        .key("detail-time-slot")
        .w_full()
        .gap(sp(1.))
        .px(sp(2.))
        .child(rune::row().child(row));
    if time.open.as_deref() == Some(task.id.as_str()) {
        col = col.child(entries_view::<S>(t));
    }
    col
}

/// The timer's Start/Stop, "Add time…", and your entries (each editable in place).
pub fn entries_view<S: TasksHost>(t: &TasksUi) -> El {
    let time = &t.time;
    let Some(task_id) = time.open.as_deref() else {
        return rune::el();
    };
    let timer = if time.is_running(task_id) {
        Button::new("Stop")
            .key("time-stop")
            .on_press(on::<S>(|t| t.time.stop(&t.ctx, &mut t.out)))
    } else {
        Button::new("Start")
            .key("time-start")
            .on_press(on::<S>(|t| t.time.start(&t.ctx, &mut t.out)))
    };
    let add = EditField::new(ADD_KEY, &time.add, |s: &mut S| &mut time_of(s).add)
        .placeholder(ADD_PLACEHOLDER)
        .on_submit(on_tx::<S>(|t| t.time.commit_add(&t.ctx, &mut t.out)))
        .build();
    let mut list = rune::col()
        .key("time-entries")
        .w_full()
        .gap(sp(1.))
        .child(sm(YOUR_ENTRIES, Token::MutedForeground));
    if time.entries_failed {
        list = list.child(failed_line("time-entries-failed", ENTRIES_FAILED));
    }
    for e in time.entry_rows(&t.ctx) {
        let editing = time.editing.as_ref().filter(|x| x.entry_id == e.id);
        if let Some(edit) = editing {
            list = list.child(
                EditField::new(entry_field_key(&e.id), &edit.field, edit_lens::<S>)
                    .on_submit(on_tx::<S>(|t| t.time.commit_edit(&t.ctx, &mut t.out)))
                    .on_cancel(on_tx::<S>(|t| t.time.cancel_edit()))
                    .build(),
            );
            continue;
        }
        let mut row = rune::row()
            .key(format!("time-entry-{}", e.id))
            .label(e.text.clone())
            .w_full()
            .items_center()
            .gap(sp(2.))
            .child(
                rune::el()
                    .grow(1.0)
                    .min_w(0.0)
                    .child(sm(e.text.clone(), Token::Foreground)),
            );
        if e.editable {
            let (a, b) = (e.id.clone(), e.id.clone());
            row = row
                .child(
                    Button::new("Edit the entry")
                        .key(format!("time-entry-{}-edit", e.id))
                        .on_press_tx(on_tx::<S>(move |t| t.time.start_edit(&a, &mut t.out)))
                        .build(),
                )
                .child(
                    Button::new("Remove the entry")
                        .key(format!("time-entry-{}-remove", e.id))
                        .on_press(on::<S>(move |t| t.time.remove(&b, &t.ctx, &mut t.out)))
                        .build(),
                );
        }
        list = list.child(row);
    }
    rune::col()
        .w_full()
        .gap(sp(3.))
        .padding(sp(2.))
        .child(
            rune::row()
                .w_full()
                .gap(sp(2.))
                .child(timer.build())
                .child(rune::el().grow(1.0).min_w(0.0).child(add)),
        )
        .child(list)
}

fn hairline_under(el: El) -> El {
    el.border_sides([0.0, 0.0, 1.0, 0.0], theme::c(Token::Hairline))
}

/// The time report sheet's body: header, toolbar (period, By task · By day, Round to 15 min), the
/// lines, and the footer's Total · Export CSV · Export PDF. Its period list goes into `ov` (the
/// sheet's nested layer). Nothing when no report is open.
pub fn report_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    let Some(r) = t.time.report.as_ref() else {
        return rune::el();
    };
    let report = r.shaped();
    let total = format_duration(report.total_seconds / 60);
    let description = r.description();

    let header = hairline_under(
        rune::col()
            .w_full()
            .gap(sp(1.5))
            .padding(sp(4.))
            .pb(sp(4.) + 1.0) // design-literal: the border sits under the padding (border-box)
            .child(
                rune::el()
                    .key("time-report-title")
                    .label(TITLE)
                    .child(text::styled(
                        TITLE,
                        text::snug(text::font(
                            Family::Display,
                            Token::TextLg,
                            Token::FontWeightRegular,
                        )),
                        Token::Foreground,
                    )),
            )
            .child(
                rune::el()
                    .key("time-report-description")
                    .label(description.clone())
                    .child(sm(description, Token::MutedForeground)),
            ),
    );

    let mut period = Select::new(
        "time-report-period",
        r.period.as_str(),
        &t.time.period_menu,
        period_lens::<S>,
    )
    .size(SelectSize::Sm)
    .full_width()
    .on_change(|s: &mut S, v: &str| {
        if let Some(p) = REPORT_PERIODS.into_iter().find(|p| p.as_str() == v) {
            on::<S>(move |t| t.time.pick_period(p, &t.ctx, &mut t.out))(s);
        }
    });
    for p in REPORT_PERIODS {
        period = period.option(p.as_str(), p.label());
    }
    let group = SegmentedControl::new("time-report-group", r.group_value())
        .size(SegmentedSize::Sm)
        .item("task", "By task")
        .item("day", "By day")
        .on_change(|s: &mut S, v: &str| {
            let g = if v == "day" {
                ReportGroupBy::Day
            } else {
                ReportGroupBy::Task
            };
            on::<S>(move |t| t.time.set_group(g))(s);
        })
        .build();
    let round = rune::row()
        .key("time-report-round")
        .label(ROUND)
        .items_center()
        .gap(sp(2.))
        .on_press(on::<S>(|t| t.time.toggle_round()))
        .child(
            Switch::new("time-report-round-switch", r.round)
                .size(SwitchSize::Default)
                .label(ROUND)
                .on_change(|s: &mut S, _| on::<S>(|t| t.time.toggle_round())(s))
                .build(),
        )
        .child(sm(ROUND, Token::MutedForeground));
    let toolbar = hairline_under(
        rune::row()
            .key("time-report-toolbar")
            .w_full()
            .wrap()
            .items_center()
            .gap(sp(2.))
            .px(sp(4.))
            .py(sp(3.))
            .pb(sp(3.) + 1.0) // design-literal: the border sits under the padding (border-box)
            .child(rune::el().w(sp(40.)).child(period.build(ov)))
            .child(group)
            .child(round),
    );

    let mut body = rune::col().w_full().gap(sp(4.));
    if r.failed {
        body = body.child(failed_line("time-report-failed", FAILED));
    } else if report.sections.is_empty() {
        body = body.child(
            rune::el()
                .key("time-report-empty")
                .label(NO_TIME)
                .child(sm(NO_TIME, Token::MutedForeground)),
        );
    }
    for s in &report.sections {
        let mut sec = rune::col()
            .key(format!("time-report-section-{}", s.key))
            .label(s.label.clone())
            .w_full()
            .child(hairline_under(
                rune::row()
                    .w_full()
                    .items_end()
                    .justify_between()
                    .gap(sp(3.))
                    .pb(sp(1.) + 1.0) // design-literal: the border sits under the padding
                    .child(text::styled(
                        s.label.clone(),
                        text::font(Family::Display, Token::TextSm, Token::FontWeightMedium),
                        Token::Foreground,
                    ))
                    .child(sm(format_duration(s.seconds / 60), Token::MutedForeground)),
            ));
        for l in &s.lines {
            let mut who = rune::row().child(sm(l.title.clone(), Token::Foreground));
            if let Some(p) = &l.person {
                who = who.child(sm(format!(" · {p}"), Token::MutedForeground));
            }
            let mut title = rune::col().grow(1.0).min_w(0.0).child(who);
            if !l.notes.is_empty() {
                title = title.child(text::styled(
                    l.notes.join(" · "),
                    text::body(Token::TextXs),
                    Token::MutedForeground,
                ));
            }
            sec = sec.child(
                rune::row()
                    .key(format!("time-report-line-{}", l.key))
                    .w_full()
                    .items_start()
                    .gap(sp(3.))
                    .py(sp(1.5))
                    .child(title)
                    .child(sm(format_duration(l.seconds / 60), Token::Foreground)),
            );
        }
        body = body.child(sec);
    }
    let body = rune::col()
        .key("time-report-body")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .scroll(ScrollSpec::default())
        .px(sp(4.))
        .py(sp(3.))
        .child(body)
        // The total, findable as a length (the footer says it in words).
        .child(
            rune::el()
                .key("time-report-total")
                .label(total)
                .a11y_hidden(),
        );

    let footer_total = r.footer_total();
    let footer = rune::row()
        .key("time-report-footer")
        .w_full()
        .items_center()
        .justify_between()
        .gap(sp(2.))
        .px(sp(4.))
        .py(sp(3.))
        .border_sides([1.0, 0.0, 0.0, 0.0], theme::c(Token::Hairline))
        .child(
            rune::el()
                .key("time-report-footer-total")
                .label(footer_total.clone())
                .child(sm(footer_total, Token::Foreground)),
        )
        .child(
            rune::row()
                .items_center()
                .gap(sp(1.5))
                .child(
                    Button::new("Export CSV")
                        .key("time-report-export")
                        .size(ButtonSize::Sm)
                        .variant(ButtonVariant::Ghost)
                        .leading(IconName::Download)
                        .on_press(on::<S>(|t| t.time.export_csv(&mut t.out)))
                        .build(),
                )
                .child(
                    Button::new("Export PDF")
                        .key("time-report-export-pdf")
                        .size(ButtonSize::Sm)
                        .leading(IconName::FileText)
                        .disabled(!r.has_lines())
                        .on_press(on::<S>(|t| t.time.export_pdf(&mut t.out)))
                        .build(),
                ),
        );
    rune::col()
        .key("time-report")
        .w_full()
        .h_full()
        .min_h(0.0)
        .child(header)
        .child(toolbar)
        .child(body)
        .child(footer)
}

/// The open time report as a right sheet (`time-report-sheet`, `--sheet-w-lg`), pushed into
/// `ov`; Esc, ✕ or a press outside closes it. Nothing when none is open.
pub fn time_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) {
    if t.time.report.is_none() {
        return;
    }
    let mut nested = Overlays::default();
    let body = report_view::<S>(t, &mut nested);
    Sheet::new("time-report-sheet", SheetSide::Right)
        .width(Token::SheetWLg)
        .content(body)
        .nested(nested)
        .on_close(on::<S>(|t| t.time.close_report()))
        .build(ov);
}

//! "Import tasks…" drawn (old `import_dialog.rs`, `import_preview.rs`): one `Dialog` (`task-import-
//! dialog`), its heading, then the step: the pick area and your imports, the preview with its
//! pickers and choices, the progress strip, and what was done.
//!
//! The preview's pickers share one list state (`ImportState::menu`): a press or focus inside a
//! picker names it (`menu_for`), and only that picker draws the list open.

use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_core::importers::sources::IMPORT_SOURCES;
use moduo_tasks_core::statuses::category_label;
use moduo_ui::icon::{icon_in, IconSize};
use moduo_ui::primitives::{
    Button, ButtonVariant, Checkbox, Dialog, MenuState, Overlays, Progress, Select, SelectSize,
};
use moduo_ui::rune::{self, El, PointerButton, PointerEvent, Tx};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::{style, theme, IconName, Token};

use super::preview::UNASSIGNED;
use super::{limits_line, ImportStep, PastState, PICK_LINE};
use crate::host::{on, TasksHost};
use crate::templates::fields::{footer, keyed_line, line, small};
use crate::ui::TasksUi;

fn menu_lens<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut s.tasks().import.menu
}

/// The dialog, pushed into `ov` while it is open.
pub fn import_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) {
    let im = &t.import;
    if !im.open {
        return;
    }
    let mut nested = Overlays::default();
    let body = match &im.step {
        ImportStep::Pick { .. } => import_pick_view::<S>(t),
        ImportStep::Preview(_) => preview_view::<S>(t, &mut nested),
        ImportStep::Running { .. } => import_running_view::<S>(t),
        ImportStep::Done { .. } => import_done_view::<S>(t),
    };
    Dialog::new("task-import-dialog")
        .title("Import tasks")
        .description(im.description())
        .on_close(on::<S>(|t| t.import.close()))
        .content(body)
        .nested(nested)
        .build(ov);
}

fn button<S: TasksHost>(key: &str, label: &str, ghost: bool, f: fn(&mut TasksUi)) -> El {
    Button::new(label)
        .key(key)
        .variant(if ghost {
            ButtonVariant::Ghost
        } else {
            ButtonVariant::Default
        })
        .on_press(on::<S>(f))
        .build()
}

/// Step 1: the pick area, an error, the sources, your imports.
pub fn import_pick_view<S: TasksHost>(t: &TasksUi) -> El {
    let im = &t.import;
    let area = rune::col()
        .key("import-pick")
        .role("button")
        .label("Export file")
        .focusable(true)
        .press_on_return()
        .items_center()
        .gap(sp(2.))
        // `px-4 py-8` inside the 1 px dashed edge (border-box).
        .px(sp(4.) + 1.0) // design-literal: the border's width
        .py(sp(8.) + 1.0) // design-literal: the border's width
        .border(1.0, theme::c(Token::Border))
        .border_dash(sp(1.), sp(1.))
        .radius(theme::px(Token::RadiusLg))
        .fill(theme::c_alpha(Token::Muted, 40.0))
        .hover_fill(theme::c_alpha(Token::Muted, 70.0))
        .on_press(on::<S>(|t| t.import.pick_file(&mut t.out)))
        .child(icon_in(
            IconName::FileUp,
            IconSize::Lg,
            Token::MutedForeground,
        ))
        .child(line(PICK_LINE, Token::Foreground))
        .child(small(limits_line(), Token::MutedForeground));
    let mut col = rune::col().gap(sp(3.)).child(style::ring(area));
    if let ImportStep::Pick { error: Some(e) } = &im.step {
        col = col.child(keyed_line("import-error", e.clone(), Token::Destructive));
    }
    let xs = text::font(Family::Sans, Token::TextXs, Token::FontWeightRegular);
    col = col.child(rune::col().key("import-sources").gap(sp(1.)).children(
        IMPORT_SOURCES.iter().map(|s| {
            rune::row()
                .child(text::styled(s.label, xs, Token::Foreground))
                .child(text::styled(
                    format!(" · {}", s.file),
                    xs,
                    Token::MutedForeground,
                ))
        }),
    ));
    let past = im.past_rows();
    if !past.is_empty() {
        col = col.child(line("Your imports", Token::MutedForeground));
        for (i, r) in past.into_iter().enumerate() {
            let mut row = rune::row().items_center().gap(sp(2.)).child(
                keyed_line(format!("import-past-{i}"), r.line, Token::Foreground)
                    .grow(1.0)
                    .min_w(0.0),
            );
            row = match r.state {
                PastState::Undone => row.child(line("Undone", Token::MutedForeground)),
                PastState::Undoing => row.child(line("Undoing…", Token::MutedForeground)),
                PastState::Waiting => row,
                PastState::Undo => {
                    let id = r.id.clone();
                    row.child(
                        Button::new("Undo this import")
                            .key(format!("import-past-undo-{i}"))
                            .variant(ButtonVariant::Ghost)
                            .on_press(on::<S>(move |t| t.import.undo_past(&id, &mut t.out)))
                            .build(),
                    )
                }
            };
            col = col.child(row);
        }
    }
    col
}

/// A picker of the preview, sharing the one list state: a press or focus inside it names it.
fn picker<S: TasksHost>(t: &TasksUi, id: String, select: impl FnOnce(&MenuState) -> El) -> El {
    let im = &t.import;
    let closed = MenuState::default();
    let state = if im.menu_for.as_deref() == Some(id.as_str()) {
        &im.menu
    } else {
        &closed
    };
    let (a, b) = (id.clone(), id);
    rune::el()
        .on_any_press(
            move |s: &mut S, _: PointerButton, p: PointerEvent, _: &mut Tx| {
                if p.x >= 0.0 && p.y >= 0.0 && p.x <= p.w && p.y <= p.h {
                    s.tasks().import.menu_for = Some(a.clone());
                }
            },
        )
        .on_focus_within_change(move |s: &mut S, within: bool, _: &mut Tx| {
            let im = &mut s.tasks().import;
            if within && !im.menu.is_open() {
                im.menu_for = Some(b.clone());
            }
        })
        .child(select(state))
}

/// Step 2: what comes in, the pickers, the choices, what changes on the way in.
fn preview_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    let Some(f) = &t.import.preview else {
        return rune::el();
    };
    let mut col = rune::col().gap(sp(3.)).child(keyed_line(
        "import-preview-line",
        f.line.clone(),
        Token::Foreground,
    ));
    for (i, p) in f.projects.iter().enumerate() {
        col = col.child(
            rune::row()
                .key(format!("import-project-{i}"))
                .gap(sp(2.))
                .child(line(p.name.clone(), Token::Foreground))
                .child(line(p.words.clone(), Token::MutedForeground)),
        );
    }
    if let Some(u) = &f.updated {
        col = col.child(keyed_line(
            "import-updated",
            u.clone(),
            Token::MutedForeground,
        ));
    }
    if let Some(head) = f.status_head {
        col = col.child(line(head, Token::MutedForeground));
        for (i, s) in f.statuses.iter().enumerate() {
            let id = format!("import-category-{i}");
            let (project, status) = (s.project.clone(), s.status.clone());
            let value = s.value;
            let sel = picker::<S>(t, id.clone(), |state| {
                let mut sel = Select::new(id.clone(), value.as_str(), state, menu_lens::<S>)
                    .size(SelectSize::Sm);
                for c in TaskStatusCategory::ALL {
                    sel = sel.option(c.as_str(), category_label(*c));
                }
                sel.on_change(move |s: &mut S, v: &str| {
                    if let Some(c) = TaskStatusCategory::parse(v) {
                        let (p, st) = (project.clone(), status.clone());
                        on::<S>(move |t| t.import.set_category(&p, &st, c, &t.ctx))(s);
                    }
                })
                .build(ov)
            });
            col = col.child(
                rune::row()
                    .items_center()
                    .gap(sp(2.))
                    .child(
                        keyed_line(
                            format!("import-status-{i}"),
                            s.label.clone(),
                            Token::Foreground,
                        )
                        .grow(1.0)
                        .min_w(0.0),
                    )
                    .child(sel),
            );
        }
    }
    if !f.people.is_empty() {
        col = col.child(line(
            "People in the file. Pick who each one is here:",
            Token::MutedForeground,
        ));
        for (i, person) in f.people.iter().enumerate() {
            let id = format!("import-assignee-{i}");
            let value = person.value.clone().unwrap_or_else(|| UNASSIGNED.into());
            let key = person.key.clone();
            let sel = picker::<S>(t, id.clone(), |state| {
                let mut sel = Select::new(id.clone(), value, state, menu_lens::<S>)
                    .size(SelectSize::Sm)
                    .option(UNASSIGNED, "Unassigned");
                for (uid, name) in &f.takers {
                    sel = sel.option(uid.clone(), name.clone());
                }
                sel.on_change(move |s: &mut S, v: &str| {
                    let pick = (v != UNASSIGNED).then(|| v.to_string());
                    let key = key.clone();
                    on::<S>(move |t| t.import.pick_assignee(&key, pick.clone(), &t.ctx))(s);
                })
                .build(ov)
            });
            col = col.child(
                rune::row()
                    .items_center()
                    .gap(sp(2.))
                    .child(
                        keyed_line(
                            format!("import-person-{i}"),
                            person.words.clone(),
                            Token::Foreground,
                        )
                        .grow(1.0)
                        .min_w(0.0),
                    )
                    .child(sel),
            );
        }
    }
    let mut choices = rune::col().gap(sp(1.5));
    if let Some(label) = &f.finished_label {
        choices = choices.child(check_row::<S>(
            "import-include-finished",
            label,
            f.include_finished,
            |t, on| t.import.set_include_finished(on, &t.ctx),
        ));
    }
    if let Some(label) = &f.nobody_label {
        // "to you", never "to me" (MOD-137).
        choices = choices.child(check_row::<S>(
            "import-nobody-to-me",
            label,
            f.assign_nobody_to_me,
            |t, on| t.import.set_assign_nobody_to_me(on, &t.ctx),
        ));
    }
    col = col.child(choices);
    if f.has_way_in() {
        col = col.child(line("On the way in", Token::MutedForeground));
        if let Some(s) = &f.skipped_line {
            col = col.child(keyed_line(
                "import-skipped",
                s.clone(),
                Token::MutedForeground,
            ));
        }
        for n in &f.notes {
            col = col.child(line(n.clone(), Token::MutedForeground));
        }
    }
    let mut buttons = vec![button::<S>(
        "import-back",
        "Choose another file",
        true,
        |t| t.import.back(),
    )];
    if let Some(label) = &f.run_label {
        buttons.push(button::<S>("import-run", label, false, |t| {
            t.import.run(&mut t.out)
        }));
    }
    col.child(footer(buttons))
}

fn check_row<S: TasksHost>(key: &str, label: &str, checked: bool, f: fn(&mut TasksUi, bool)) -> El {
    rune::row()
        .items_center()
        .gap(sp(2.))
        .child(
            Checkbox::new(key, checked)
                .label(label)
                .on_change(move |s: &mut S, v: bool| on::<S>(move |t| f(t, v))(s))
                .build(),
        )
        .child(line(label.to_string(), Token::Foreground))
}

/// Step 3: the progress strip and Stop.
pub fn import_running_view<S: TasksHost>(t: &TasksUi) -> El {
    let ImportStep::Running { done, total } = t.import.step else {
        return rune::el();
    };
    rune::col()
        .gap(sp(3.))
        .child(
            Progress::new(
                done as f32,
                total.max(1) as f32,
                format!("Importing {total} tasks"),
            )
            .key("import-progress-bar")
            .build(),
        )
        .child(keyed_line(
            "import-progress",
            t.import.progress_line().unwrap_or_default(),
            Token::MutedForeground,
        ))
        .child(footer(vec![button::<S>(
            "import-stop",
            "Stop",
            true,
            |t| t.import.stop(&mut t.out),
        )]))
}

/// Step 4: what was made, what failed, Undo, Open project, Done.
pub fn import_done_view<S: TasksHost>(t: &TasksUi) -> El {
    let ImportStep::Done {
        lines,
        failed,
        project,
        undone,
        ..
    } = &t.import.step
    else {
        return rune::el();
    };
    let mut col = rune::col().gap(sp(3.)).children(
        lines
            .iter()
            .enumerate()
            .map(|(i, l)| keyed_line(format!("import-done-{i}"), l.clone(), Token::Foreground)),
    );
    if let Some(f) = failed {
        col = col.child(keyed_line("import-failed", f.clone(), Token::Destructive));
    }
    let mut buttons = Vec::new();
    match undone {
        Some(said) => {
            col = col.child(keyed_line(
                "import-undone",
                said.clone(),
                Token::MutedForeground,
            ));
        }
        None => {
            if let Some(label) = t.import.undo_label() {
                buttons.push(button::<S>("import-undo", label, true, |t| {
                    t.import.undo(&mut t.out)
                }));
            }
            if project.is_some() {
                buttons.push(button::<S>("import-open", "Open project", true, |t| {
                    t.import.open_project(&mut t.out)
                }));
            }
        }
    }
    buttons.push(button::<S>("import-close", "Done", false, |t| {
        t.import.close()
    }));
    col.child(footer(buttons))
}

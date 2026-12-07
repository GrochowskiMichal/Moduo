//! The template dialogs drawn (old `template_dialogs.rs`): Save as template, Duplicate / New
//! project from template, and New task from a template. Each is a `Dialog` in the overlay layer;
//! its primary button is `TemplatesState::submit`, Cancel / Close / Esc `close_dialog`.

use moduo_ui::primitives::{
    Button, ButtonVariant, Checkbox, DateField, DateFieldState, DateFieldVariant, Dialog, Overlays,
};
use moduo_ui::rune::{self, El, TextEdit};
use moduo_ui::space::sp;
use moduo_ui::Token;

use super::dialogs::{
    no_copy_reason, ProjectCopyDialog, SaveTemplateDialog, TaskFromTemplateDialog, TemplateDialog,
    NO_PROJECT_TEMPLATES,
};
use super::fields::{footer, keyed_line, labelled, line, EditField};
use crate::host::{on, TasksHost};
use crate::ui::TasksUi;
use moduo_contracts::vocab::TemplateKind;

/// The open template dialog, pushed into `ov` (nothing when none is open).
pub fn template_dialog_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) {
    match &t.templates.dialog {
        Some(TemplateDialog::Save(d)) => save_dialog::<S>(d, ov),
        Some(TemplateDialog::Copy(d)) => copy_dialog::<S>(t, d, ov),
        Some(TemplateDialog::Apply(d)) => apply_dialog::<S>(t, d, ov),
        None => {}
    }
}

fn close_button<S: TasksHost>(key: &str, label: &str) -> El {
    Button::new(label)
        .key(key)
        .variant(ButtonVariant::Outline)
        .on_press(on::<S>(|t| t.templates.close_dialog()))
        .build()
}

fn submit_button<S: TasksHost>(key: &str, label: &str, ready: bool) -> El {
    Button::new(label)
        .key(key)
        .disabled(!ready)
        .on_press(on::<S>(|t| t.templates.submit(&mut t.out)))
        .build()
}

fn dialog<S: TasksHost>(key: &str, title: String, description: &str) -> Dialog<S> {
    Dialog::new(key)
        .title(title)
        .description(description)
        .on_close(on::<S>(|t| t.templates.close_dialog()))
}

fn save_name<S: TasksHost>(s: &mut S) -> &mut TextEdit {
    let tp = &mut s.tasks().templates;
    match tp.dialog.as_mut() {
        Some(TemplateDialog::Save(d)) => &mut d.name,
        _ => &mut tp.spare,
    }
}

fn copy_name<S: TasksHost>(s: &mut S) -> &mut TextEdit {
    let tp = &mut s.tasks().templates;
    match tp.dialog.as_mut() {
        Some(TemplateDialog::Copy(d)) => &mut d.name,
        _ => &mut tp.spare,
    }
}

fn apply_title<S: TasksHost>(s: &mut S) -> &mut TextEdit {
    let tp = &mut s.tasks().templates;
    match tp.dialog.as_mut() {
        Some(TemplateDialog::Apply(d)) => &mut d.title,
        _ => &mut tp.spare,
    }
}

fn copy_start<S: TasksHost>(s: &mut S) -> &mut DateFieldState {
    let tp = &mut s.tasks().templates;
    match tp.dialog.as_mut() {
        Some(TemplateDialog::Copy(d)) => &mut d.start_field,
        _ => &mut tp.spare_date,
    }
}

fn apply_date<S: TasksHost>(s: &mut S) -> &mut DateFieldState {
    let tp = &mut s.tasks().templates;
    match tp.dialog.as_mut() {
        Some(TemplateDialog::Apply(d)) => &mut d.date_field,
        _ => &mut tp.spare_date,
    }
}

/// "Save as template": the hint, the name, who can use it, Cancel · Save template. Without Edit
/// on the source: why, and Close.
fn save_dialog<S: TasksHost>(d: &SaveTemplateDialog, ov: &mut Overlays) {
    let dlg = dialog::<S>("template-save-dialog", "Save as template".into(), d.hint());
    let content = if !d.access {
        rune::col()
            .gap(sp(3.))
            .child(keyed_line(
                "template-save-reason",
                no_copy_reason(d.kind),
                Token::Foreground,
            ))
            .child(footer(vec![close_button::<S>(
                "template-save-cancel",
                d.cancel_label(),
            )]))
    } else {
        let name = EditField::<S>::new("template-save-name", save_name::<S>)
            .on_submit(on::<S>(|t| t.templates.submit(&mut t.out)))
            .build(&d.name);
        rune::col()
            .gap(sp(3.))
            .child(labelled("Name", name))
            .child(line(
                "Only you can use it until you share it with the workspace.",
                Token::MutedForeground,
            ))
            .child(footer(vec![
                close_button::<S>("template-save-cancel", d.cancel_label()),
                submit_button::<S>("template-save", "Save template", d.ready()),
            ]))
    };
    dlg.content(content).build(ov);
}

/// "Duplicate “X”" or "New project from template": the template to pick, the name, "Starts on"
/// when there are dates, "Keep who's assigned" when there are people.
fn copy_dialog<S: TasksHost>(t: &TasksUi, d: &ProjectCopyDialog, ov: &mut Overlays) {
    let (head, hint) = d.heading();
    let dlg = dialog::<S>("project-copy-dialog", head, hint);
    if d.blocked() {
        let content = rune::col()
            .gap(sp(3.))
            .child(keyed_line(
                "project-copy-reason",
                no_copy_reason(TemplateKind::Project),
                Token::Foreground,
            ))
            .child(footer(vec![close_button::<S>(
                "project-copy-cancel",
                d.cancel_label(),
            )]));
        dlg.content(content).build(ov);
        return;
    }
    let mut nested = Overlays::default();
    let mut col = rune::col().gap(sp(3.));
    if d.source.is_none() {
        if d.templates.is_empty() {
            col = col.child(keyed_line(
                "project-copy-none",
                NO_PROJECT_TEMPLATES,
                Token::MutedForeground,
            ));
        } else {
            let rows = d.template_rows().into_iter().map(|(id, label)| {
                let pick = id.clone();
                Button::new(label)
                    .key(format!("project-copy-template-{id}"))
                    .variant(ButtonVariant::Outline)
                    .pressed(d.picked.as_deref() == Some(id.as_str()))
                    .on_press(on::<S>(move |t| {
                        if let Some(d) = t.templates.copy_dialog_mut() {
                            d.pick(&pick);
                        }
                    }))
                    .build()
            });
            col = col.child(
                rune::col()
                    .key("project-copy-templates")
                    .items_start()
                    .gap(sp(1.))
                    .child(line("Template", Token::MutedForeground))
                    .children(rows),
            );
        }
    }
    let name = EditField::<S>::new("project-copy-name", copy_name::<S>).build(&d.name);
    col = col.child(labelled("Name", name));
    if d.dated {
        let start = DateField::new("project-copy-start", &d.start_field, copy_start::<S>)
            .today(t.ctx.clock.now.date())
            .variant(DateFieldVariant::Outline)
            .placeholder("No dates")
            .on_change(|s: &mut S, day| {
                if let Some(d) = s.tasks().templates.copy_dialog_mut() {
                    d.set_start(day.map(|d| d.to_string()));
                }
            })
            .build(&mut nested);
        col = col.child(
            rune::col()
                .gap(sp(1.5))
                .child(line("Starts on", Token::MutedForeground))
                .child(start)
                .child(line(
                    "Every date moves with the start.",
                    Token::MutedForeground,
                )),
        );
    }
    if d.people {
        col = col.child(
            rune::row()
                .items_center()
                .gap(sp(2.))
                .child(
                    Checkbox::new("project-copy-keep-people", d.keep_people)
                        .label("Keep who's assigned")
                        .on_change(|s: &mut S, on| {
                            if let Some(d) = s.tasks().templates.copy_dialog_mut() {
                                d.set_keep_people(on);
                            }
                        })
                        .build(),
                )
                .child(line("Keep who's assigned", Token::Foreground)),
        );
    }
    col = col.child(footer(vec![
        close_button::<S>("project-copy-cancel", d.cancel_label()),
        submit_button::<S>("project-copy-create", d.create_label(), d.ready()),
    ]));
    dlg.content(col).nested(nested).build(ov);
}

/// "New task from “X”": its size, the title, the project (Inbox first), the date when it has
/// dates, Cancel · Create.
fn apply_dialog<S: TasksHost>(t: &TasksUi, d: &TaskFromTemplateDialog, ov: &mut Overlays) {
    let size = d.size();
    let dlg = dialog::<S>("template-apply-dialog", d.heading(), &size);
    let mut nested = Overlays::default();
    let title = EditField::<S>::new("template-apply-title", apply_title::<S>).build(&d.title);
    let places = d.places().into_iter().map(|(id, tail, name)| {
        let pressed = d.project == id;
        Button::new(name)
            .key(format!("template-apply-project-{tail}"))
            .variant(ButtonVariant::Outline)
            .pressed(pressed)
            .on_press(on::<S>(move |t| {
                if let Some(d) = t.templates.apply_dialog_mut() {
                    d.set_project(id.clone());
                }
            }))
            .build()
    });
    let mut col = rune::col()
        .gap(sp(3.))
        .child(labelled("Title", title))
        .child(
            rune::col()
                .key("template-apply-projects")
                .items_start()
                .gap(sp(1.))
                .child(line("Project", Token::MutedForeground))
                .children(places),
        );
    if d.template.facts.dated {
        let date = DateField::new("template-apply-date", &d.date_field, apply_date::<S>)
            .today(t.ctx.clock.now.date())
            .variant(DateFieldVariant::Outline)
            .placeholder("No dates")
            .on_change(|s: &mut S, day| {
                if let Some(d) = s.tasks().templates.apply_dialog_mut() {
                    d.set_date(day.map(|d| d.to_string()));
                }
            })
            .build(&mut nested);
        col = col.child(
            rune::col()
                .gap(sp(1.5))
                .child(line(d.date_label(), Token::MutedForeground))
                .child(date)
                .child(line(
                    "Its subtasks' dates count from this one.",
                    Token::MutedForeground,
                )),
        );
    }
    col = col.child(footer(vec![
        close_button::<S>("template-apply-cancel", "Cancel"),
        submit_button::<S>("template-apply-create", "Create", d.ready()),
    ]));
    dlg.content(col).nested(nested).build(ov);
}

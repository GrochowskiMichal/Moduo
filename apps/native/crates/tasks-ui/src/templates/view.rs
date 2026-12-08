//! The Templates place drawn (old `templates_view.rs`, `template_editor.rs`): the list (Projects,
//! then Tasks; each row's name, size, Shared, Use… and ⋯ with its actions under the row), the
//! share confirm, and the template as its own editor.

use moduo_tasks_store::templates::Template;
use moduo_ui::primitives::{
    Badge, Button, ButtonSize, ButtonVariant, CollectionHeader, EmptyState, IconButton,
    IconButtonSize, Overlays,
};
use moduo_ui::rune::{self, El, ScrollSpec, TextEdit};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::{style, theme, IconName, Token};

use super::editor::{Line, EDITOR_NOTE};
use super::fields::{keyed_line, line, small, EditField};
use super::{row_size, TEMPLATES_EMPTY, TEMPLATES_NEW_PROJECT, TEMPLATES_SAYS, TEMPLATES_TITLE};
use crate::choices::ChoiceKind;
use crate::host::{on, on_tx, TasksHost};
use crate::ui::TasksUi;

/// The place: the editor when a template is open, else the list. Its confirms draw in place;
/// `ov` takes nothing today (kept for the menus a later pass may float).
pub fn templates_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    let _ = ov;
    if t.templates.editor.is_some() {
        return template_editor_view::<S>(t);
    }
    let tp = &t.templates;
    // `templates-view.tsx`: a Toolbar row (the title, a spacer, an outline sm button), then the
    // line under it, mb-3 space-y-1.
    let mut head = rune::row().items_center().gap(sp(2.)).child(
        text::styled(
            TEMPLATES_TITLE,
            text::font(Family::Display, Token::TextLg, Token::FontWeightRegular),
            Token::Foreground,
        )
        .key("templates-title")
        .truncate()
        .min_w(0.0),
    );
    head = head.child(rune::el().grow(1.0));
    if *t.ctx.can_edit {
        head = head.child(
            Button::new(TEMPLATES_NEW_PROJECT)
                .key("templates-new-project")
                .variant(ButtonVariant::Outline)
                .size(ButtonSize::Sm)
                .on_press(on::<S>(|t| {
                    t.templates.open_new_project(None, &t.ctx, &mut t.out)
                }))
                .build(),
        );
    }
    let top = rune::col()
        .gap(sp(1.))
        .mb(sp(3.))
        .child(head)
        .child(small(TEMPLATES_SAYS, Token::MutedForeground));
    let root = rune::col()
        .key("templates")
        .w_full()
        .h_full()
        .min_h(0.0)
        // The pane's 1 px edge sits outside its padding on the web (border-box).
        .px(sp(4.) + 1.0) // design-literal: the pane's border
        .pt(sp(3.) + 1.0) // design-literal: the pane's border
        .pb(sp(4.) + 1.0) // design-literal: the pane's border
        .child(top);
    if tp.is_empty() {
        return root.child(
            rune::col().grow(1.0).min_h(0.0).child(
                EmptyState::new(TEMPLATES_EMPTY.0)
                    .key("templates-empty")
                    .icon(IconName::FileStack)
                    .description(TEMPLATES_EMPTY.1)
                    .build(),
            ),
        );
    }
    let projects = tp.projects();
    let tasks = tp.tasks();
    let mut body = rune::col()
        .key("templates-scroll")
        .grow(1.0)
        .min_h(0.0)
        .gap(sp(4.))
        .scroll(ScrollSpec::default());
    if !projects.is_empty() {
        body = body.child(templates_section_view::<S>(t, "Projects", &projects));
    }
    if !tasks.is_empty() {
        body = body.child(templates_section_view::<S>(t, "Tasks", &tasks));
    }
    root.child(body)
}

/// A section ("Projects", "Tasks") with its count and rows (`templates-projects`, `-tasks`).
pub fn templates_section_view<S: TasksHost>(t: &TasksUi, label: &str, list: &[&Template]) -> El {
    let key = format!("templates-{}", label.to_lowercase());
    rune::col()
        .key(key)
        .label(label.to_string())
        .child(
            CollectionHeader::new(label)
                .count(list.len().to_string())
                .build(),
        )
        .children(list.iter().map(|tpl| template_row_view::<S>(t, tpl)))
}

/// One row: name, size, Shared, Use…, ⋯; its actions under it while ⋯ is open, then the share
/// confirm when it asks.
pub fn template_row_view<S: TasksHost>(t: &TasksUi, template: &Template) -> El {
    let tp = &t.templates;
    let id = template.id.clone();
    let rights = tp.rights(template, &t.ctx);
    let open_id = id.clone();
    let mut open = rune::row()
        .key(format!("template-{id}"))
        .role("button")
        .label(template.name.clone())
        .focusable(true)
        .press_on_return()
        .grow(1.0)
        .min_w(0.0)
        .h(theme::px(Token::RowH))
        .items_center()
        .gap(sp(2.5))
        .radius(theme::px(Token::RadiusMd))
        .hover_fill(theme::c(Token::StateHover))
        .on_press(on::<S>(move |t| t.templates.open(&open_id, &mut t.out)))
        .child(
            text::styled(
                template.name.clone(),
                text::font(Family::Sans, Token::TextSm, Token::FontWeightMedium),
                Token::Foreground,
            )
            .truncate(),
        )
        .child(line(row_size(template), Token::MutedForeground));
    if template.shared {
        open = open.child(
            Badge::new("Shared")
                .key(format!("template-{id}-shared"))
                .build(),
        );
    }
    let mut row = rune::row()
        .items_center()
        .gap(sp(2.5))
        .px(sp(2.))
        .child(style::ring(open));
    if rights.can_use {
        let use_id = id.clone();
        row = row.child(
            Button::new("Use…")
                .key(format!("template-{id}-use"))
                .variant(ButtonVariant::Ghost)
                .size(ButtonSize::Sm)
                .on_press(on::<S>(move |t| {
                    t.templates.use_template(&use_id, &t.ctx, &mut t.out)
                }))
                .build(),
        );
    }
    if rights.has_menu() {
        let toggle = id.clone();
        row = row.child(
            IconButton::new(IconName::Ellipsis, format!("More for {}", template.name))
                .key(format!("template-{id}-more"))
                .size(IconButtonSize::Sm)
                .pressed(tp.menu_open.as_deref() == Some(id.as_str()))
                .on_press(on::<S>(move |t| t.templates.toggle_menu(&toggle)))
                .build(),
        );
    }
    let mut out = rune::col().key(format!("template-{id}-item")).child(row);
    if tp.menu_open.as_deref() == Some(id.as_str()) {
        let menu = tp.row_menu(&id, &t.ctx);
        let buttons = menu.items.into_iter().filter_map(|c| {
            if !matches!(c.kind, ChoiceKind::Action) {
                return None;
            }
            let pick = c.pick.clone()?;
            let mut b = Button::new(c.label.clone())
                .key(format!("template-{id}-{}", c.id))
                .variant(if c.destructive {
                    ButtonVariant::Destructive
                } else {
                    ButtonVariant::Ghost
                })
                .size(ButtonSize::Sm);
            if let Some(i) = c.icon {
                b = b.leading(i);
            }
            Some(b.on_press_tx(on_tx::<S>(move |t| pick.run(t))).build())
        });
        out = out.child(
            rune::col()
                .key(format!("template-{id}-menu"))
                .role("menu")
                .items_start()
                .gap(sp(1.))
                .pl(sp(4.))
                .children(buttons),
        );
    }
    if tp.confirming.as_deref() == Some(id.as_str()) {
        out = out.child(share_confirm_view::<S>(t));
    }
    out
}

/// "Share “X”?" under a row: Cancel or Share.
pub fn share_confirm_view<S: TasksHost>(t: &TasksUi) -> El {
    let Some((title, says)) = t.templates.confirm_words() else {
        return rune::el();
    };
    rune::col()
        .key("template-share-ask")
        .role("alertdialog")
        .label(title.clone())
        .gap(sp(2.))
        .padding(sp(3.))
        .child(keyed_line(
            "template-share-confirm-title",
            title,
            Token::Foreground,
        ))
        .child(line(says, Token::MutedForeground))
        .child(
            rune::row()
                .gap(sp(2.))
                .child(
                    Button::new("Cancel")
                        .key("template-share-cancel")
                        .variant(ButtonVariant::Outline)
                        .size(ButtonSize::Sm)
                        .on_press(on::<S>(|t| t.templates.cancel_share()))
                        .build(),
                )
                .child(
                    Button::new("Share")
                        .key("template-share-confirm")
                        .size(ButtonSize::Sm)
                        .on_press(on::<S>(|t| t.templates.confirm_share(&mut t.out)))
                        .build(),
                ),
        )
}

fn name_lens<S: TasksHost>(s: &mut S) -> &mut TextEdit {
    let tp = &mut s.tasks().templates;
    match tp.editor.as_mut() {
        Some(e) => &mut e.name,
        None => &mut tp.spare,
    }
}

fn line_lens<S: TasksHost>(s: &mut S, l: Line) -> &mut TextEdit {
    let tp = &mut s.tasks().templates;
    match tp.editor.as_mut().and_then(|e| e.field_mut(l)) {
        Some(f) => f,
        None => &mut tp.spare,
    }
}

/// The editor: back, "Not saved yet", Use…, Save; *Template*, what it is, the name, the note,
/// then the body.
pub fn template_editor_view<S: TasksHost>(t: &TasksUi) -> El {
    let Some(e) = &t.templates.editor else {
        return rune::el();
    };
    let dirty = e.dirty();
    let mut bar = rune::row()
        .items_center()
        .gap(sp(2.))
        .child(
            Button::new("Templates")
                .key("template-editor-back")
                .variant(ButtonVariant::Ghost)
                .leading(IconName::ChevronLeft)
                .on_press(on::<S>(|t| t.templates.close_editor()))
                .build(),
        )
        .child(rune::el().grow(1.0));
    if dirty {
        bar = bar.child(keyed_line(
            "template-dirty",
            "Not saved yet",
            Token::MutedForeground,
        ));
    }
    bar = bar.child(
        Button::new("Use…")
            .key("template-editor-use")
            .variant(ButtonVariant::Outline)
            .disabled(dirty || !*t.ctx.can_edit)
            .on_press(on::<S>(|t| t.templates.use_from_editor(&t.ctx, &mut t.out)))
            .build(),
    );
    if e.can_edit {
        bar = bar.child(
            Button::new("Save")
                .key("template-editor-save")
                .disabled(!dirty)
                .on_press(on::<S>(|t| t.templates.save_editor(&mut t.out)))
                .build(),
        );
    }
    let name = EditField::<S>::new("template-name", name_lens::<S>)
        .placeholder("Template name")
        .face(Token::TextLg, Token::FontWeightMedium)
        .disabled(!e.can_edit)
        .build(&e.name);
    rune::col()
        .key("template-editor")
        .role("region")
        .label("Template")
        .w_full()
        .h_full()
        .min_h(0.0)
        .gap(sp(2.))
        .px(sp(4.))
        .pt(sp(2.))
        .child(bar)
        .child(
            rune::col()
                .gap(sp(1.))
                .child(
                    rune::row()
                        .items_center()
                        .gap(sp(2.))
                        .child(Badge::new("Template").key("template-badge").build())
                        .child(keyed_line(
                            "template-what",
                            e.what_line(),
                            Token::MutedForeground,
                        )),
                )
                .child(name)
                .child(line(EDITOR_NOTE, Token::MutedForeground)),
        )
        .child(
            rune::col()
                .key("template-editor-scroll")
                .grow(1.0)
                .min_h(0.0)
                .scroll(ScrollSpec::default())
                .child(template_body_view::<S>(t)),
        )
}

fn line_field<S: TasksHost>(t: &TasksUi, l: Line, placeholder: &str) -> El {
    let Some(e) = &t.templates.editor else {
        return rune::el();
    };
    let Some(edit) = e.field(l) else {
        return rune::el();
    };
    EditField::<S>::new(l.key(), move |s: &mut S| line_lens(s, l))
        .placeholder(placeholder)
        .disabled(!e.can_edit)
        .on_change(move |s: &mut S| {
            if let Some(e) = s.tasks().templates.editor.as_mut() {
                e.line_edited(l);
            }
        })
        .build(edit)
}

fn add_button<S: TasksHost>(key: &str, label: &str, f: fn(&mut TasksUi)) -> El {
    IconButton::new(IconName::Plus, label)
        .key(key)
        .size(IconButtonSize::Sm)
        .on_press(on::<S>(f))
        .build()
}

/// The editor's sections (project templates) and tasks (subtasks of a task template).
pub fn template_body_view<S: TasksHost>(t: &TasksUi) -> El {
    let Some(e) = &t.templates.editor else {
        return rune::el();
    };
    let mut out = rune::col().gap(sp(4.)).pb(sp(4.));
    if e.is_project() {
        let mut head = CollectionHeader::new("Sections")
            .key("template-sections")
            .count(e.section_count().to_string());
        if e.can_edit {
            head = head.action(add_button::<S>(
                "template-add-section",
                "Add a section",
                |t| {
                    if let Some(e) = t.templates.editor.as_mut() {
                        e.add_section();
                    }
                },
            ));
        }
        let list = rune::col().gap(sp(1.)).child(head.build()).children(
            (0..e.section_count())
                .map(|i| line_field::<S>(t, Line::Section(i), "Untitled section")),
        );
        out = out.child(list);
    }
    let (label, add) = e.tasks_labels();
    let mut head = CollectionHeader::new(label)
        .key("template-tasks")
        .count(e.task_count().to_string());
    if e.can_edit {
        head = head.action(add_button::<S>("template-add-task", add, |t| {
            if let Some(e) = t.templates.editor.as_mut() {
                e.add_task();
            }
        }));
    }
    let mut list = rune::col().gap(sp(1.)).child(head.build());
    let outline = e.outline();
    if outline.is_empty() {
        list = list.child(line("No tasks.", Token::MutedForeground));
    }
    for r in outline {
        let i = r.index;
        let mut row = rune::row()
            .key(format!("template-task-{i}"))
            .items_center()
            .gap(sp(2.))
            .pl(sp(4. * r.depth as f32))
            .child(rune::el().grow(1.0).min_w(0.0).child(line_field::<S>(
                t,
                Line::Task(i),
                r.placeholder,
            )));
        if e.can_edit && r.removable {
            row = row.child(
                IconButton::new(IconName::X, "Remove")
                    .key(format!("template-task-{i}-remove"))
                    .size(IconButtonSize::Sm)
                    .on_press(on::<S>(move |t| {
                        if let Some(e) = t.templates.editor.as_mut() {
                            e.remove_task(i);
                        }
                    }))
                    .build(),
            );
        }
        list = list.child(row);
    }
    out.child(list)
}

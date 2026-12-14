//! Draws the project overview (`project-panel.tsx` `ProjectOverview`): "Project ▾ ⋯", the
//! record (dot and title, Status, Start, Target, Lead, the "+" line, the description), then each
//! section on a hairline: Progress, Waiting, Sections, People, Files, Recently and the ways out.

use moduo_contracts::vocab::TaskStatusCategory;
use moduo_ui::icon::{icon, icon_in, IconSize};
use moduo_ui::primitives::{
    nav_row_dot, AssigneeAvatar, AssigneeSize, Button, ButtonSize, ButtonVariant, CollectionHeader,
    ContextMenu, DetailTitle, DetailTitleSize, EmptyState, IconButton, IconButtonSize, MenuModel,
    MenuState, Overlays, Progress as ProgressBar, PropertyRow, StatusGlyph, StatusIcon,
};
use moduo_ui::rune::{self, El, ScrollSpec, TextEdit};
use moduo_ui::text::{ch_px, companion_leading, font, Family};
use moduo_ui::{sp, style, theme, IconName, Token};

use super::{state_word, PanelFacts, ADD_KEY, RENAME_KEY};
use crate::choices::{Choice, Choices};
use crate::detail::draw_menu::{
    choices_dropdown, detail_menu, lead_icon, menu_model, value_pill, TextBox,
};
use crate::detail::DetailMenu;
use crate::dialogs::OpenDialog;
use crate::host::{on, TasksHost};
use crate::ui::{TasksUi, UiRequest};

fn project_lens<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut s.tasks().project.menu
}

fn txt(s: impl Into<String>, size: Token, color: Token) -> El {
    rune::text(s.into())
        .font(font(Family::Sans, size, Token::FontWeightRegular))
        .color(theme::c(color))
}

fn line_h() -> f32 {
    theme::px(Token::TextBase) * companion_leading(Token::TextBase, &theme::tokens())
}

/// `Divided`: the hairline before a section.
fn hairline() -> El {
    rune::el()
        .h(sp(0.25))
        .w_full()
        .fill(theme::c(Token::Hairline))
}

/// A row of a list (`ROW_BUTTON`): the sm rung, 4 px in.
fn list_row(key: String) -> El {
    rune::row()
        .key(key)
        .w_full()
        .items_center()
        .gap(sp(2.))
        .min_h(theme::px(Token::CtrlHSm))
        .px(sp(1.))
        .radius(theme::px(Token::RadiusMd))
}

/// A row whose title wraps (`FIRST_LINE_ROW`): its marks sit on the title's first line.
fn first_line_row(key: String) -> El {
    let pad = ((theme::px(Token::CtrlHSm) - line_h()) / 2.0).max(0.0);
    list_row(key).items_start().py(pad)
}

fn first_line(child: El) -> El {
    rune::row().h(line_h()).items_center().child(child)
}

fn glyph(c: TaskStatusCategory) -> StatusGlyph {
    match c {
        TaskStatusCategory::Backlog => StatusGlyph::Backlog,
        TaskStatusCategory::InProgress => StatusGlyph::InProgress,
        TaskStatusCategory::Done => StatusGlyph::Done,
        TaskStatusCategory::WontDo => StatusGlyph::WontDo,
        _ => StatusGlyph::Todo,
    }
}

fn face(key: String, id: &str, full: &str) -> El {
    let a = AssigneeAvatar::new(key).size(AssigneeSize::Icon);
    if full.is_empty() {
        a.unknown()
    } else {
        a.person(id.to_string(), full.to_string(), None)
    }
    .build()
}

/// "Project ▾" and the view's own ⋯ (Statuses…).
fn title_row<S: TasksHost>(t: &TasksUi, f: &PanelFacts, o: &mut Overlays) -> El {
    let view = rune::row()
        .key("project-panel-view")
        .label("Panel view: Project")
        .items_center()
        .gap(sp(1.))
        .h(theme::px(Token::RowHSm))
        .px(sp(2.))
        .radius(theme::px(Token::RadiusMd))
        .child(
            rune::text("Project")
                .font(font(
                    Family::Display,
                    Token::TextBase,
                    Token::FontWeightMedium,
                ))
                .color(theme::c(Token::Foreground)),
        )
        .child(icon(
            IconName::ChevronDown,
            IconSize::Sm,
            theme::c(Token::MutedForeground),
        ));
    let view = style::state_layer(view, style::Tone::Quiet, false);
    let view = detail_menu::<S>(
        t,
        Some(DetailMenu::PanelView),
        "project-panel-view",
        view,
        o,
    );
    let p = &t.project;
    let more = t.ctx.can_edit.then(|| {
        let id = f.id.clone();
        let choices = Choices::new(vec![Choice::action("project-statuses", "Statuses…").ui(
            move |t| {
                t.out
                    .request(UiRequest::OpenDialog(OpenDialog::Statuses(id.clone())))
            },
        )]);
        let trigger = IconButton::new(IconName::Ellipsis, "Project actions")
            .key("project-more")
            .size(IconButtonSize::Sm)
            .variant(ButtonVariant::Ghost)
            .build();
        choices_dropdown::<S>(
            "project-more",
            trigger,
            choices,
            p.open_menu.as_deref() == Some("more"),
            &p.menu,
            project_lens::<S>,
            |t| t.project.open_menu = Some("more".into()),
            o,
        )
    });
    rune::row()
        .key("project-title-row")
        .items_center()
        .gap(sp(1.))
        .min_h(theme::px(Token::RowH))
        .child(view)
        .child(rune::el().grow(1.0))
        .children(more)
}

/// The record: dot and title, the properties, the "+" line and the description.
fn record<S: TasksHost>(t: &TasksUi, f: &PanelFacts, o: &mut Overlays) -> El {
    let p = &t.project;
    let state_icon = match f.state.as_str() {
        "on_hold" => IconName::PauseCircle,
        "done" => IconName::CircleCheck,
        _ => IconName::Circle,
    };
    let state = value_pill(
        "project-state",
        &f.state_label,
        Some(lead_icon("project-state-icon", "Status", state_icon)),
        state_word(f.state),
        false,
    );
    let state = choices_dropdown::<S>(
        "project-state",
        state,
        p.state_menu(&t.ctx),
        p.open_menu.as_deref() == Some("state"),
        &p.menu,
        project_lens::<S>,
        |t| t.project.open_menu = Some("state".into()),
        o,
    );
    let mut props = rune::col()
        .gap(sp(0.25))
        .child(PropertyRow::new("Status").child(state).build());
    let date = |id: &str, name: &str, day: &str| {
        let lead = lead_icon(&format!("{id}-icon"), "Date", IconName::CalendarDays);
        PropertyRow::new(name)
            .child(value_pill(
                id,
                &format!("{name}: {day}"),
                Some(lead),
                day,
                false,
            ))
            .build()
    };
    if let Some(d) = &f.start {
        props = props.child(date("project-start", "Start", d));
    }
    if let Some(d) = &f.target {
        props = props.child(date("project-target", "Target", d));
    } else if *t.ctx.can_edit {
        let lead = lead_icon("project-target-icon", "Date", IconName::CalendarDays);
        props = props.child(
            PropertyRow::new("Target")
                .child(value_pill(
                    "project-target",
                    "Target: none",
                    Some(lead),
                    "Set a target",
                    true,
                ))
                .build(),
        );
    }
    if let Some((uid, full, shown)) = &f.lead {
        let lead = rune::row()
            .w(theme::px(Token::IconSm))
            .items_center()
            .justify_center()
            .child(face("project-lead-face".into(), uid, full));
        props = props.child(
            PropertyRow::new("Lead")
                .child(value_pill(
                    "project-lead",
                    &format!("Lead: {shown}"),
                    Some(lead),
                    shown,
                    false,
                ))
                .build(),
        );
    }
    // The quiet "+" line (`AddPropertyLine`): the optional fields not set yet.
    let mut quiet = Vec::new();
    if f.start.is_none() {
        quiet.push("Start");
    }
    if f.lead.is_none() {
        quiet.push("Lead");
    }
    quiet.push("Client");
    if *t.ctx.can_edit {
        let subtle = theme::c(Token::SubtleForeground);
        let style = font(Family::Sans, Token::TextSm, Token::FontWeightRegular);
        let mut names = rune::row().items_center().min_w(0.0);
        for (i, n) in quiet.iter().enumerate() {
            if i > 0 {
                names = names.child(rune::text("·").font(style).color(subtle).px(sp(1.)));
            }
            names = names.child(rune::text(n.to_string()).font(style).color(subtle));
        }
        let line = rune::row()
            .key("project-add-property")
            .label(format!("Add {}", quiet.join(", ")))
            .self_start()
            .items_center()
            .gap(sp(2.))
            .min_h(theme::px(Token::CtrlHSm))
            .ml(-sp(1.))
            .px(sp(1.5))
            .py(sp(0.5))
            .radius(theme::px(Token::RadiusMd))
            .child(icon_in(
                IconName::Plus,
                IconSize::Sm,
                Token::SubtleForeground,
            ))
            .child(names);
        props = props.child(style::state_layer(line, style::Tone::Quiet, false));
    }
    let description = match &f.description {
        Some(d) => Some(
            txt(d.clone(), Token::TextBase, Token::Foreground)
                .wrap()
                .key("project-description"),
        ),
        None if *t.ctx.can_edit => Some(
            rune::row().ml(-sp(1.5)).self_start().child(
                Button::new("Add a description")
                    .key("project-add-description")
                    .variant(ButtonVariant::Ghost)
                    .size(ButtonSize::Sm)
                    .leading(IconName::Pencil)
                    .quiet(true)
                    .build(),
            ),
        ),
        None => None,
    };
    rune::col()
        .gap(sp(3.))
        .child(
            rune::row()
                .key("project-title")
                .label(f.name.clone())
                // The h3's line sits 2 px tighter than the task title's box.
                .my(-sp(0.5))
                .items_center()
                .gap(sp(2.))
                .child(nav_row_dot(crate::trash::hue(f.hue)))
                .child(
                    DetailTitle::new(f.name.clone())
                        .size(DetailTitleSize::Lead)
                        .build()
                        .grow(1.0)
                        .shrink()
                        .min_w(0.0),
                ),
        )
        .child(props)
        .children(description)
}

fn progress(f: &PanelFacts, done_line: &str) -> El {
    rune::col()
        .key("project-progress-section")
        .child(header("Progress", Some(f.progress_label.clone())))
        .child(
            rune::col()
                .gap(sp(1.5))
                .px(sp(1.))
                .child(
                    rune::row()
                        .key("project-progress")
                        .label(f.progress_label.clone())
                        .child(
                            ProgressBar::new(
                                f.progress.done as f32,
                                f.progress.total.max(1) as f32,
                                "Done",
                            )
                            .build()
                            .grow(1.0),
                        ),
                )
                .child(txt(
                    f.open_line.clone(),
                    Token::TextXs,
                    Token::MutedForeground,
                ))
                .child(txt(
                    done_line.to_string(),
                    Token::TextXs,
                    Token::MutedForeground,
                )),
        )
}

fn sections<S: TasksHost>(t: &TasksUi, f: &PanelFacts, o: &mut Overlays) -> El {
    let p = &t.project;
    let mut col = rune::col()
        .key("project-sections")
        .child(header("Sections", Some(f.sections.len().to_string())));
    for sec in &f.sections {
        if sec.renaming {
            if let Some((_, edit, _)) = &p.renaming {
                let field = TextBox::<S>::new(RENAME_KEY)
                    .placeholder("Section name")
                    .on_submit(|t| t.project.commit_rename(&mut t.out))
                    .on_cancel(|t| t.project.cancel())
                    .build(
                        edit,
                        |s: &mut S| {
                            &mut s
                                .tasks()
                                .project
                                .renaming
                                .get_or_insert_with(|| {
                                    (String::new(), TextEdit::new(""), String::new())
                                })
                                .1
                        },
                        false,
                    );
                col = col.child(rune::row().px(sp(1.)).child(field));
                continue;
            }
        }
        let row = list_row(format!("project-section-{}", sec.id))
            .label(sec.label.clone())
            .child(
                txt(sec.name.clone(), Token::TextBase, Token::Foreground)
                    .wrap()
                    .grow(1.0)
                    .shrink()
                    .min_w(0.0),
            )
            .child(
                rune::text(sec.count.clone())
                    .font(
                        font(Family::Sans, Token::TextXs, Token::FontWeightRegular)
                            .features("'tnum' 1"),
                    )
                    .color(theme::c(Token::MutedForeground)),
            );
        let choices = p.section_menu(&sec.id, &t.ctx);
        if choices.items.is_empty() {
            col = col.child(row);
            continue;
        }
        let open = p.open_menu.as_deref() == Some(sec.id.as_str());
        let closed = MenuState::default();
        let (state, model) = if open {
            (&p.menu, menu_model::<S>(choices))
        } else {
            (&closed, MenuModel::new(Vec::new()))
        };
        let id = sec.id.clone();
        col = col.child(
            ContextMenu::new(
                format!("project-section-{}-ctx", sec.id),
                row,
                model,
                state,
                project_lens::<S>,
            )
            .grow(false)
            .open_if(move |s: &mut S, _| {
                s.tasks().project.open_menu = Some(id.clone());
                true
            })
            .build(o),
        );
    }
    if let Some(edit) = &p.adding {
        let field = TextBox::<S>::new(ADD_KEY)
            .placeholder("Section name")
            .on_submit(|t| t.project.commit_add(&mut t.out))
            .on_cancel(|t| t.project.cancel())
            .build(
                edit,
                |s: &mut S| {
                    s.tasks()
                        .project
                        .adding
                        .get_or_insert_with(|| TextEdit::new(""))
                },
                false,
            );
        col = col.child(rune::row().px(sp(1.)).child(field));
    }
    col
}

/// A section's header (`CollectionHeader as="h4"`), 4 px over its rows.
fn header(label: &str, count: Option<String>) -> El {
    let mut h = CollectionHeader::new(label);
    if let Some(c) = count {
        h = h.count(c);
    }
    rune::row().mb(sp(1.)).child(h.build().grow(1.0))
}

fn meta(s: String) -> El {
    rune::text(s)
        .font(font(Family::Sans, Token::TextXs, Token::FontWeightRegular).features("'tnum' 1"))
        .color(theme::c(Token::MutedForeground))
}

/// One of the ways out (`ACTION_ROW`): a quiet full-width row, icon and words.
fn action(key: &str, glyph: IconName, words: &str) -> El {
    let el = rune::row()
        .key(key.to_string())
        .label(words.to_string())
        .w_full()
        .items_center()
        .gap(sp(2.))
        .h(ButtonSize::Sm.height())
        .px(sp(1.))
        .radius(theme::px(Token::RadiusMd))
        .child(icon_in(glyph, IconSize::Sm, Token::Foreground))
        .child(
            rune::text(words.to_string())
                .font(font(
                    Family::Display,
                    Token::TextBase,
                    Token::FontWeightMedium,
                ))
                .color(theme::c(Token::Foreground)),
        );
    style::state_layer(el, style::Tone::Quiet, false)
}

/// Draws the panel, or "No project here" with its hint.
pub fn project_panel_view<S: TasksHost>(t: &TasksUi, o: &mut Overlays) -> El {
    let p = &t.project;
    let (Some(f), Some(ov)) = (p.facts(&t.ctx), p.overview(&t.ctx)) else {
        return rune::col()
            .key("project-panel-empty")
            .w_full()
            .h_full()
            .child(
                EmptyState::new("No project here")
                    .hint("Open a project, or pick a task in one.")
                    .build(),
            );
    };
    let mut body = rune::col()
        .key("project-panel-content")
        .w_full()
        .gap(sp(4.))
        .px(sp(1.))
        .pt(sp(2.5))
        .pb(sp(4.))
        .child(record::<S>(t, &f, o))
        .child(hairline())
        .child(progress(&f, &ov.done_line));
    if !ov.waiting.is_empty() {
        let mut col = rune::col()
            .key("project-waiting")
            .child(header("Waiting", Some(ov.waiting.len().to_string())));
        let min_title = ch_px(Family::Sans, Token::TextBase) * 10.0; // design-literal: MOD-138's 10ch floor
        for w in &ov.waiting {
            let id = w.id.clone();
            let row = first_line_row(format!("project-waiting-{}", w.id))
                .label(w.title.clone())
                .child(first_line(StatusIcon::new(glyph(w.category)).build()))
                .child(
                    txt(w.title.clone(), Token::TextBase, Token::Foreground)
                        .wrap()
                        .grow(1.0)
                        .shrink()
                        .min_w(min_title),
                )
                .child(
                    rune::row()
                        .h(line_h())
                        .items_center()
                        .shrink()
                        .min_w(0.0)
                        .child(
                            txt(w.who.clone(), Token::TextXs, Token::MutedForeground)
                                .truncate()
                                .shrink()
                                .min_w(0.0),
                        )
                        .child(meta(w.tail.clone())),
                )
                .on_press(on::<S>(move |t| {
                    t.out.request(UiRequest::Cursor(Some(id.clone())))
                }));
            col = col.child(style::state_layer(row, style::Tone::Quiet, false));
        }
        body = body.child(hairline()).child(col);
    }
    if !f.sections.is_empty() {
        body = body.child(hairline()).child(sections::<S>(t, &f, o));
    }
    if !ov.people.is_empty() {
        let mut col = rune::col()
            .key("project-people")
            .child(header("People", Some(ov.people.len().to_string())));
        for person in &ov.people {
            col = col.child(
                list_row(format!("project-person-{}", person.id))
                    .label(person.name.clone())
                    .child(face(
                        format!("project-person-{}-face", person.id),
                        &person.id,
                        &person.full,
                    ))
                    .child(
                        txt(person.name.clone(), Token::TextBase, Token::Foreground)
                            .wrap()
                            .grow(1.0)
                            .shrink()
                            .min_w(0.0),
                    )
                    .children(person.lead.then(|| meta("Lead".into())))
                    .children((person.open > 0).then(|| meta(format!("{} open", person.open)))),
            );
        }
        body = body.child(hairline()).child(col);
    }
    // The files on the project's tasks, newest first (`useProjectFiles`), each with its task.
    let server = &t.project.server;
    let files: Vec<(String, String)> = match &server.files {
        Some(list) if server.project_id == f.id => list
            .iter()
            .filter_map(|file| {
                let task = t.ctx.task(&file.task_id)?;
                (task.bucket_id == f.id && task.deleted_at.is_none()).then(|| {
                    let title = if task.title.is_empty() {
                        "Untitled".to_string()
                    } else {
                        task.title.clone()
                    };
                    (file.file_name.clone(), title)
                })
            })
            .collect(),
        _ => Vec::new(),
    };
    if !files.is_empty() {
        let count = if server.partial {
            format!("{}+", files.len())
        } else {
            files.len().to_string()
        };
        let mut col = rune::col()
            .key("project-files")
            .child(header("Files", Some(count)));
        for (i, (name, task)) in files.iter().take(5).enumerate() {
            col = col.child(
                list_row(format!("project-file-{i}"))
                    .label(name.clone())
                    .py(sp(0.5))
                    .child(icon_in(
                        IconName::Paperclip,
                        IconSize::Sm,
                        Token::MutedForeground,
                    ))
                    .child(
                        rune::col()
                            .grow(1.0)
                            .shrink()
                            .min_w(0.0)
                            .child(txt(name.clone(), Token::TextBase, Token::Foreground).truncate())
                            .child(
                                txt(task.clone(), Token::TextXs, Token::MutedForeground).truncate(),
                            ),
                    ),
            );
        }
        if files.len() > 5 {
            col = col.child(
                txt(
                    format!("and {} more on its tasks", files.len() - 5),
                    Token::TextSm,
                    Token::MutedForeground,
                )
                .px(sp(1.))
                .pt(sp(0.5)),
            );
        }
        body = body.child(hairline()).child(col);
    }
    if !ov.recent.is_empty() {
        let mut col = rune::col()
            .key("project-recent")
            .child(header("Recently", None));
        for (i, a) in ov.recent.iter().enumerate() {
            let words = format!("{}{}", a.what, a.title);
            let span = rune::Span::new(0, a.what.len()).color(theme::c(Token::MutedForeground));
            let id = a.id.clone();
            let row = first_line_row(format!("project-recent-{i}"))
                .label(words.clone())
                .child(
                    rune::text(words)
                        .font(font(
                            Family::Sans,
                            Token::TextBase,
                            Token::FontWeightRegular,
                        ))
                        .color(theme::c(Token::Foreground))
                        .spans(vec![span])
                        .wrap()
                        .grow(1.0)
                        .shrink()
                        .min_w(0.0),
                )
                .child(first_line(meta(a.day.clone())))
                .on_press(on::<S>(move |t| {
                    t.out.request(UiRequest::Cursor(Some(id.clone())))
                }));
            col = col.child(style::state_layer(row, style::Tone::Quiet, false));
        }
        body = body.child(hairline()).child(col);
    }
    let mut actions = rune::col()
        .key("project-actions")
        .child({
            let id = f.id.clone();
            action("project-time-report", IconName::Clock, "Time report").on_press(on::<S>(
                move |t| t.out.request(UiRequest::TimeReport(id.clone())),
            ))
        })
        .child(action("project-copy", IconName::Copy, "Copy as text"));
    if *t.ctx.can_edit {
        let id = f.id.clone();
        actions = actions.child(
            action("project-archive", IconName::Archive, "Archive…").on_press(on::<S>(move |t| {
                t.out
                    .request(UiRequest::OpenDialog(OpenDialog::Archive(id.clone())))
            })),
        );
    }
    body = body.child(hairline()).child(actions);
    rune::col()
        .key("project-panel")
        .label(f.name.clone())
        .w_full()
        .h_full()
        .min_h(0.0)
        .gap(sp(2.))
        .child(title_row::<S>(t, &f, o))
        .child(
            rune::col().w_full().grow(1.0).min_h(0.0).px(sp(1.)).child(
                rune::col()
                    .w_full()
                    .grow(1.0)
                    .min_h(0.0)
                    .scroll(ScrollSpec {
                        stick_bottom: false,
                    })
                    .child(body),
            ),
        )
}

//! The project panel (NT-35; `project-panel.tsx` :122, `project-overview-parts.tsx`): the place's
//! project in the right pane when no task is open (and beside the full page, NV-20). The title,
//! Status (Active, On hold, Done), Start and Target, the description (plain text), Progress
//! ("2 of 5 done"), Sections with their own counts (add, rename, delete), and the ways into
//! "Edit statuses…" and drift triage.
//!
//! The traps this file exists for:
//!   - **It reports, the app writes** (`ProjectIntent`); its dialogs open through
//!     `UiRequest::OpenDialog`; it draws the snapshot as it is.
//!   - **Counts read the project's live tasks**: Won't do counts as neither open nor done.
//!   - **A project's description is plain text** (`model.ts` :255-258), never markdown.

use moduo_contracts::model::{Bucket, Task};
use moduo_contracts::vocab::{ProjectState, TaskStatusCategory};
use moduo_ui::primitives::{
    Button, ButtonSize, ButtonVariant, CollectionHeader, ContextMenu, DetailTitle, EmptyState,
    MenuModel, MenuState, Overlays, Progress as ProgressBar, PropertyRow,
};
use moduo_ui::rune::{self, El, ScrollSpec, TextEdit};
use moduo_ui::text::{font, Family};
use moduo_ui::{sp, theme, IconName, Token};

use crate::choices::{Choice, Choices};
use crate::detail::draw_menu::{choices_dropdown, menu_model, value_pill, TextBox};
use crate::dialogs::OpenDialog;
use crate::host::{on, on_tx, TasksHost};
use crate::intent::{ProjectIntent, TasksIntent};
use crate::ui::{Ctx, Out, Surface, TasksUi, UiRequest};

/// The element key the new-section field takes focus by.
pub const ADD_KEY: &str = "project/new-section";
/// The element key a section's rename field takes focus by.
pub const RENAME_KEY: &str = "project/section-rename";

/// The progress facts of a project's tasks.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Progress {
    pub done: usize,
    pub total: usize,
    pub open: usize,
    pub in_progress: usize,
    pub backlog: usize,
}

/// Counts over tasks: Won't do is neither open nor done.
pub fn progress<'a>(tasks: impl Iterator<Item = &'a Task>) -> Progress {
    let mut f = Progress::default();
    for t in tasks {
        match t.category() {
            TaskStatusCategory::WontDo => continue,
            TaskStatusCategory::Done => f.done += 1,
            TaskStatusCategory::InProgress => {
                f.open += 1;
                f.in_progress += 1
            }
            TaskStatusCategory::Backlog => f.backlog += 1,
            _ => f.open += 1,
        }
        f.total += 1;
    }
    f
}

/// A project state's word.
pub fn state_word(s: ProjectState) -> &'static str {
    match s.as_str() {
        "on_hold" => "On hold",
        "done" => "Done",
        _ => "Active",
    }
}

/// One section's line: "Design · 1 of 2" its label.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SectionLine {
    pub id: String,
    pub name: String,
    /// "1 of 2".
    pub count: String,
    pub label: String,
    /// It is being renamed: its field shows instead.
    pub renaming: bool,
}

/// The panel as drawn.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PanelFacts {
    pub id: String,
    pub name: String,
    pub state: ProjectState,
    /// "Status: Active".
    pub state_label: String,
    /// "Set a start" when none.
    pub start: String,
    pub target: String,
    pub description: Option<String>,
    /// "1 of 3 done".
    pub progress_label: String,
    pub progress: Progress,
    /// "2 open · 1 in progress · Backlog 1".
    pub open_line: String,
    pub sections: Vec<SectionLine>,
    /// "Triage 3 drifted…" shows with any.
    pub drifted: usize,
}

/// The panel's state (the old `ProjectPanel` entity).
#[derive(Default)]
pub struct ProjectPanelState {
    /// The place's project, when the place is one.
    pub project_id: Option<String>,
    /// "+ Add section": the new section's name while adding.
    pub adding: Option<TextEdit>,
    /// A section being renamed: its id, its draft, its name before.
    pub renaming: Option<(String, TextEdit, String)>,
    /// The panel's open menu (Status, or a section's by its id) and its state.
    pub menu: MenuState,
    pub open_menu: Option<String>,
}

impl ProjectPanelState {
    fn project<'a>(&self, ctx: &'a Ctx) -> Option<&'a Bucket> {
        let id = self.project_id.as_ref()?;
        ctx.snapshot
            .buckets
            .iter()
            .chain(ctx.snapshot.archived_buckets.iter())
            .find(|b| &b.id == id)
    }

    /// The panel's facts, or None: "No project here".
    pub fn facts(&self, ctx: &Ctx) -> Option<PanelFacts> {
        let project = self.project(ctx)?;
        let s = &ctx.snapshot;
        let live: Vec<&Task> = s
            .tasks
            .iter()
            .filter(|t| {
                t.bucket_id == project.id && t.deleted_at.is_none() && t.parent_id.is_none()
            })
            .collect();
        let f = progress(live.iter().copied());
        let now = ctx.clock.now.timestamp();
        let drifted = live
            .iter()
            .filter(|t| moduo_tasks_core::is_drifted(t, now))
            .count();
        let state = project.status.unwrap_or(ProjectState::normalize("active"));
        let day = |d: &Option<Option<String>>, none: &str| {
            d.clone().flatten().unwrap_or_else(|| none.to_string())
        };
        let mut open_line = format!("{} open", f.open);
        if f.in_progress > 0 {
            open_line.push_str(&format!(" · {} in progress", f.in_progress));
        }
        if f.backlog > 0 {
            open_line.push_str(&format!(" · Backlog {}", f.backlog));
        }
        let mut list: Vec<_> = s
            .sections
            .iter()
            .filter(|x| x.project_id == project.id)
            .collect();
        list.sort_by(|a, b| {
            a.position
                .partial_cmp(&b.position)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        let sections = list
            .into_iter()
            .map(|x| {
                let c = progress(s.tasks.iter().filter(|t| {
                    t.deleted_at.is_none()
                        && t.section_id.clone().flatten().as_deref() == Some(x.id.as_str())
                }));
                let count = format!("{} of {}", c.done, c.total);
                SectionLine {
                    id: x.id.clone(),
                    label: format!("{} · {count}", x.name),
                    name: x.name.clone(),
                    count,
                    renaming: self.renaming.as_ref().is_some_and(|(id, _, _)| *id == x.id),
                }
            })
            .collect();
        Some(PanelFacts {
            id: project.id.clone(),
            name: project.name.clone(),
            state,
            state_label: format!("Status: {}", state_word(state)),
            start: day(&project.starts_on, "Set a start"),
            target: day(&project.target_on, "Set a target"),
            description: project.description.clone().filter(|d| !d.is_empty()),
            progress_label: format!("{} of {} done", f.done, f.total),
            progress: f,
            open_line,
            sections,
            drifted,
        })
    }

    /// The Status menu: Active, On hold, Done.
    pub fn state_menu(&self, ctx: &Ctx) -> Choices {
        let (Some(p), true) = (self.project(ctx), ctx.can_edit) else {
            return Choices::default();
        };
        let current = p.status.unwrap_or(ProjectState::normalize("active"));
        Choices::new(
            ["active", "on_hold", "done"]
                .into_iter()
                .map(|w| {
                    let state = ProjectState::normalize(w);
                    Choice::radio(
                        format!("project-state-{w}"),
                        state_word(state),
                        state == current,
                    )
                    .out(TasksIntent::Project(ProjectIntent::SetState {
                        project_id: p.id.clone(),
                        state,
                    }))
                })
                .collect(),
        )
    }

    /// A section's menu: Rename, Delete.
    pub fn section_menu(&self, id: &str, ctx: &Ctx) -> Choices {
        if !ctx.can_edit {
            return Choices::default();
        }
        let sid = id.to_string();
        Choices::new(vec![
            Choice::action(format!("project-section-{id}-rename"), "Rename")
                .ui(move |t| t.project.start_rename(&sid, &t.ctx, &mut t.out)),
            Choice::action(format!("project-section-{id}-delete"), "Delete").out(
                TasksIntent::Project(ProjectIntent::DeleteSection { id: id.into() }),
            ),
        ])
    }

    /// "+ Add section" (the List's end line asks too, NV-10): the new section's name field.
    pub fn start_add(&mut self, ctx: &Ctx, out: &mut Out) {
        if self.project_id.is_none() || !ctx.can_edit {
            return;
        }
        self.renaming = None;
        self.adding = Some(TextEdit::new(""));
        out.focus(ADD_KEY);
    }

    /// ⏎ in the new section's field: added when it has a name; the field closes.
    pub fn commit_add(&mut self, out: &mut Out) {
        let Some(edit) = self.adding.take() else {
            return;
        };
        let name = edit.text.trim().to_string();
        if let (false, Some(pid)) = (name.is_empty(), self.project_id.clone()) {
            out.push(TasksIntent::Project(ProjectIntent::AddSection {
                project_id: pid,
                name,
            }));
        }
    }

    /// A section's Rename: its field, on its name.
    pub fn start_rename(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        let Some(old) = ctx
            .snapshot
            .sections
            .iter()
            .find(|s| s.id == id)
            .map(|s| s.name.clone())
        else {
            return;
        };
        self.adding = None;
        let mut edit = TextEdit::new(old.clone());
        edit.set_selection(0, old.len());
        self.renaming = Some((id.to_string(), edit, old));
        out.focus(RENAME_KEY);
    }

    /// ⏎ in a rename: saved when the name changed and isn't empty; the field closes.
    pub fn commit_rename(&mut self, out: &mut Out) {
        let Some((id, edit, old)) = self.renaming.take() else {
            return;
        };
        let name = edit.text.trim().to_string();
        if !name.is_empty() && name != old {
            out.push(TasksIntent::Project(ProjectIntent::RenameSection {
                id,
                name,
            }));
        }
    }

    /// Esc in either field.
    pub fn cancel(&mut self) {
        self.adding = None;
        self.renaming = None;
    }

    /// "Edit statuses…": the statuses dialog (`ProjectIntent::EditStatuses` in GPUI).
    pub fn edit_statuses(&self, out: &mut Out) {
        if let Some(id) = self.project_id.clone() {
            out.request(UiRequest::OpenDialog(OpenDialog::Statuses(id)));
        }
    }

    /// "Triage n drifted…": drift triage (`ProjectIntent::Triage` in GPUI).
    pub fn triage(&self, out: &mut Out) {
        if let Some(id) = self.project_id.clone() {
            out.request(UiRequest::OpenDialog(OpenDialog::Triage(id)));
        }
    }
}

impl Surface for ProjectPanelState {
    /// The place's project, when the place is one (`sync_project`); another closes the fields.
    fn sync(&mut self, ctx: &Ctx, _out: &mut Out) {
        let s = &ctx.snapshot;
        let id = s
            .buckets
            .iter()
            .chain(s.archived_buckets.iter())
            .find(|b| b.id == ctx.place)
            .map(|b| b.id.clone());
        if id != self.project_id {
            self.project_id = id;
            self.cancel();
        }
    }
}

fn project_lens<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut s.tasks().project.menu
}

fn plain(s: impl Into<String>, color: Token) -> El {
    rune::text(s.into())
        .font(font(
            Family::Sans,
            Token::TextBase,
            Token::FontWeightRegular,
        ))
        .color(theme::c(color))
}

/// A name field: the new section's or a rename's.
fn name_field<S: TasksHost>(
    key: &str,
    edit: &TextEdit,
    lens: impl for<'a> Fn(&'a mut S) -> &'a mut TextEdit + 'static,
    commit: fn(&mut TasksUi),
) -> El {
    let field = TextBox::<S>::new(key)
        .placeholder("Section name")
        .on_submit(commit)
        .on_cancel(|t| t.project.cancel())
        .build(edit, lens, false);
    rune::row().px(sp(1.)).child(field)
}

fn sections<S: TasksHost>(t: &TasksUi, f: &PanelFacts, o: &mut Overlays) -> El {
    let p = &t.project;
    let mut col = rune::col().key("project-sections").child(
        CollectionHeader::new("Sections")
            .count(f.sections.len().to_string())
            .build(),
    );
    for sec in &f.sections {
        if sec.renaming {
            if let Some((_, edit, _)) = &p.renaming {
                col = col.child(name_field::<S>(
                    RENAME_KEY,
                    edit,
                    |s: &mut S| {
                        let p = &mut s.tasks().project;
                        &mut p
                            .renaming
                            .get_or_insert_with(|| {
                                (String::new(), TextEdit::new(""), String::new())
                            })
                            .1
                    },
                    |t| t.project.commit_rename(&mut t.out),
                ));
                continue;
            }
        }
        let row = rune::row()
            .key(format!("project-section-{}", sec.id))
            .label(sec.label.clone())
            .items_center()
            .gap(sp(2.))
            .px(sp(1.))
            .min_h(theme::px(Token::RowHSm))
            .child(
                plain(sec.name.clone(), Token::Foreground)
                    .grow(1.0)
                    .shrink()
                    .truncate(),
            )
            .child(plain(sec.count.clone(), Token::MutedForeground));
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
    let add = match &p.adding {
        Some(edit) => name_field::<S>(
            ADD_KEY,
            edit,
            |s: &mut S| {
                s.tasks()
                    .project
                    .adding
                    .get_or_insert_with(|| TextEdit::new(""))
            },
            |t| t.project.commit_add(&mut t.out),
        ),
        None if t.ctx.can_edit => Button::new("Add section")
            .key("project-add-section")
            .variant(ButtonVariant::Ghost)
            .size(ButtonSize::Sm)
            .leading(IconName::Plus)
            .on_press_tx(on_tx::<S>(|t| t.project.start_add(&t.ctx, &mut t.out)))
            .build(),
        None => rune::el(),
    };
    col.child(add)
}

/// Draws the panel, or "No project here" with its hint (old `project_panel.rs`
/// `Render for ProjectPanel`), from `facts`.
pub fn project_panel_view<S: TasksHost>(t: &TasksUi, o: &mut Overlays) -> El {
    let p = &t.project;
    let Some(f) = p.facts(&t.ctx) else {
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
    let state = value_pill(
        "project-state",
        &f.state_label,
        None,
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
    let props = rune::col()
        .child(PropertyRow::new("Status").child(state).build())
        .child(
            PropertyRow::new("Start")
                .child(plain(f.start.clone(), Token::MutedForeground).key("project-start"))
                .build(),
        )
        .child(
            PropertyRow::new("Target")
                .child(plain(f.target.clone(), Token::MutedForeground).key("project-target"))
                .build(),
        );
    let progress = rune::col()
        .gap(sp(1.5))
        .child(
            CollectionHeader::new("Progress")
                .count(f.progress_label.clone())
                .build(),
        )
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
        .child(plain(f.open_line.clone(), Token::MutedForeground));
    let mut actions = rune::row().gap(sp(2.)).flex_wrap();
    if t.ctx.can_edit {
        actions = actions.child(
            Button::new("Edit statuses…")
                .key("project-edit-statuses")
                .variant(ButtonVariant::Outline)
                .size(ButtonSize::Sm)
                .on_press(on::<S>(|t| t.project.edit_statuses(&mut t.out)))
                .build(),
        );
        if f.drifted > 0 {
            actions = actions.child(
                Button::new(format!("Triage {} drifted…", f.drifted))
                    .key("project-triage")
                    .variant(ButtonVariant::Outline)
                    .size(ButtonSize::Sm)
                    .on_press(on::<S>(|t| t.project.triage(&mut t.out)))
                    .build(),
            );
        }
    }
    let body = rune::col()
        .key("project-panel-content")
        .w_full()
        .gap(sp(4.))
        .padding(sp(1.))
        .child(
            rune::row()
                .key("project-title")
                .label(f.name.clone())
                .child(DetailTitle::new(f.name.clone()).build()),
        )
        .child(props)
        .children(f.description.clone().map(|d| {
            plain(d, Token::Foreground)
                .wrap()
                .key("project-description")
        }))
        .child(progress)
        .child(sections::<S>(t, &f, o))
        .child(actions);
    rune::col()
        .key("project-panel")
        .label(f.name.clone())
        .w_full()
        .h_full()
        .min_h(0.0)
        .child(
            rune::col()
                .w_full()
                .grow(1.0)
                .min_h(0.0)
                .scroll(ScrollSpec {
                    stick_bottom: false,
                })
                .child(body),
        )
}

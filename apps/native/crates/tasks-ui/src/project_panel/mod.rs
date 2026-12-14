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

use std::sync::Arc;

use moduo_contracts::model::{Bucket, Task};
use moduo_contracts::vocab::{LabelColor, ProjectState, TaskStatusCategory};
use moduo_tasks_core::sidebar::bucket_dot_color;
use moduo_ui::primitives::MenuState;
use moduo_ui::rune::TextEdit;

use crate::choices::{Choice, Choices};
use crate::dialogs::OpenDialog;
use crate::intent::{ProjectIntent, TasksIntent};
use crate::ui::{Ctx, Out, Surface, UiRequest};

mod overview;
mod view;

pub use overview::{ActivityLine, Overview, PersonLine, WaitLine};
// `ProjectFile` and `ServerOverview` are defined below.
pub use view::project_panel_view;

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

/// Counts over tasks (`projectFacts`): Backlog stands apart, Won't do is neither open nor done.
pub fn progress<'a>(tasks: impl Iterator<Item = &'a Task>) -> Progress {
    let mut f = Progress::default();
    for t in tasks {
        match t.category() {
            TaskStatusCategory::Backlog => f.backlog += 1,
            TaskStatusCategory::WontDo => {}
            TaskStatusCategory::Done => {
                f.done += 1;
                f.total += 1
            }
            TaskStatusCategory::InProgress => {
                f.open += 1;
                f.in_progress += 1;
                f.total += 1
            }
            _ => {
                f.open += 1;
                f.total += 1
            }
        }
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
    /// The dot's colour.
    pub hue: LabelColor,
    /// "Sep 19"; none when unset.
    pub start: Option<String>,
    pub target: Option<String>,
    /// The lead: their id and name ("" when unknown); "You" for me.
    pub lead: Option<(String, String, String)>,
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

/// A file on one of the project's tasks (`useProjectFiles`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProjectFile {
    pub file_name: String,
    pub task_id: String,
}

/// What the overview read from the server for one project.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ServerOverview {
    pub project_id: String,
    /// Seconds tracked this month (None: still reading, or unreadable).
    pub seconds: Option<i64>,
    /// Newest first; None until read.
    pub files: Option<Vec<ProjectFile>>,
    pub partial: bool,
}

/// The panel's state (the old `ProjectPanel` entity).
#[derive(Default)]
pub struct ProjectPanelState {
    /// The server's reads for the panel's project (`useProjectTime`, `useProjectFiles`).
    pub server: ServerOverview,
    /// What the last read was for: the project, its tracked total (the re-read cue) and its
    /// task ids.
    read_for: Option<(String, i64, Vec<String>)>,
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
    pub(crate) fn project<'a>(&self, ctx: &'a Ctx) -> Option<&'a Bucket> {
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
        let live: Vec<&Arc<Task>> = s
            .tasks
            .iter()
            .filter(|t| t.bucket_id == project.id && t.deleted_at.is_none())
            .collect();
        let f = progress(live.iter().map(|t| &***t));
        let now = ctx.clock.now.timestamp();
        let drifted = live
            .iter()
            .filter(|t| moduo_tasks_core::is_drifted(t, now))
            .count();
        let state = project.status.unwrap_or(ProjectState::normalize("active"));
        let today = ctx.clock.today();
        let day = |d: &Option<Option<String>>| {
            let d: jiff::civil::Date = d.clone().flatten()?.get(..10)?.parse().ok()?;
            Some(moduo_ui::dates::format_date(d, today))
        };
        let lead = project.lead_id.clone().flatten().map(|uid| {
            let name = ctx.people.get(&uid).cloned().unwrap_or_default();
            let shown = if uid == s.user_id {
                "You".to_string()
            } else if name.is_empty() {
                "Former member".to_string()
            } else {
                name.clone()
            };
            (uid, name, shown)
        });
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
                let c = progress(s.tasks.iter().map(|t| &**t).filter(|t| {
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
            hue: bucket_dot_color(project.color.as_deref()),
            start: day(&project.starts_on),
            target: day(&project.target_on),
            lead,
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
        let (Some(p), true) = (self.project(ctx), *ctx.can_edit) else {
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
        if !*ctx.can_edit {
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
        if self.project_id.is_none() || !*ctx.can_edit {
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

impl ProjectPanelState {
    /// Asks for the server's reads when the project, its tasks or their tracked total moved
    /// (React's `stamp` and `taskIds` cues); a new project starts blank.
    fn read_overview(&mut self, ctx: &Ctx, out: &mut Out) {
        let Some(pid) = self.project_id.clone() else {
            self.read_for = None;
            return;
        };
        let mine = ctx
            .snapshot
            .tasks
            .iter()
            .filter(|t| t.bucket_id == pid && t.deleted_at.is_none());
        let (mut ids, mut stamp) = (Vec::new(), 0);
        for t in mine {
            ids.push(t.id.clone());
            stamp += t.time_spent_seconds;
        }
        let key = (pid.clone(), stamp, ids.clone());
        if self.read_for.as_ref() == Some(&key) {
            return;
        }
        if self.server.project_id != pid {
            self.server = ServerOverview {
                project_id: pid.clone(),
                ..ServerOverview::default()
            };
        }
        self.read_for = Some(key);
        out.push(TasksIntent::ReadProjectOverview {
            project_id: pid,
            task_ids: ids,
        });
    }

    /// The server's answer, kept when it is still the panel's project's.
    pub fn set_overview(
        &mut self,
        project_id: &str,
        seconds: Option<i64>,
        files: Vec<ProjectFile>,
        partial: bool,
    ) {
        if self.project_id.as_deref() != Some(project_id) {
            return;
        }
        self.server = ServerOverview {
            project_id: project_id.to_string(),
            seconds,
            files: Some(files),
            partial,
        };
    }
}

impl Surface for ProjectPanelState {
    /// The place's project, when the place is one (`sync_project`); another closes the fields.
    fn stale(&self, ctx: &Ctx) -> bool {
        // Only a project's place shows the panel; leaving one clears it once.
        let s = &ctx.snapshot;
        self.project_id.is_some()
            || self.read_for.is_some()
            || s.buckets
                .iter()
                .chain(s.archived_buckets.iter())
                .any(|b| b.id == *ctx.place)
    }

    fn sync(&mut self, ctx: &Ctx, out: &mut Out) {
        let s = &ctx.snapshot;
        let id = s
            .buckets
            .iter()
            .chain(s.archived_buckets.iter())
            .find(|b| b.id == *ctx.place)
            .map(|b| b.id.clone());
        if id != self.project_id {
            self.project_id = id;
            self.cancel();
        }
        self.read_overview(ctx, out);
    }
}

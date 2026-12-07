//! The confirms a project's ⋯ opens in the rail (NT-57; `delete-bucket-dialog.tsx`; old
//! `project_confirms.rs`, the app's `tasks_confirms.rs`): Delete project… names the project and
//! says where its tasks go; Archive… asks what happens to its open work ("3 open tasks — Won't do ·
//! Move · Keep"), and archives at once when there is none.
//!
//! The traps:
//!   - **Cancel writes nothing**: only an answer sends.
//!   - **Move sends the open tasks to another live project**, never the one being archived or the
//!     Inbox, and needs one picked before it can run.

use moduo_tasks_core::sidebar::{project_delete_summary, project_open_work, ProjectDeleteSummary};
use moduo_ui::rune::{self, El};

use crate::host::TasksHost;
use crate::intent::{ArchiveAnswer, RailIntent, TasksIntent};
use crate::ui::{Ctx, Out, Surface, TasksUi};

fn tasks_word(n: usize) -> String {
    if n == 1 {
        "1 task".into()
    } else {
        format!("{n} tasks")
    }
}

/// What the delete confirm says (`projectDeleteLines`): where the open work goes, that the
/// finished work goes with the project.
pub fn project_delete_lines(summary: &ProjectDeleteSummary) -> Vec<String> {
    let ProjectDeleteSummary {
        moving,
        to_you,
        finished,
    } = *summary;
    if moving == 0 && finished == 0 {
        return vec!["It has no tasks.".into()];
    }
    let mut lines = Vec::new();
    if moving > 0 {
        let open = if moving == 1 {
            "Its open task goes".to_string()
        } else {
            format!("Its {moving} open tasks go")
        };
        if to_you == moving {
            lines.push(format!("{open} to your Inbox."));
        } else if to_you == 0 {
            let whose = if moving == 1 {
                "its assignee’s"
            } else {
                "their assignees’"
            };
            lines.push(format!("{open} to {whose} Inbox."));
        } else {
            lines.push(format!(
                "{open} to their assignees’ Inboxes ({} to yours).",
                tasks_word(to_you)
            ));
        }
    }
    if finished > 0 {
        lines.push(if finished == 1 {
            "Its finished task goes with it to Recently deleted.".into()
        } else {
            format!("Its {finished} finished tasks go with it to Recently deleted.")
        });
    }
    lines
}

/// The delete confirm's words: its title and what it says, footnote last.
pub fn project_delete_text(name: &str, summary: &ProjectDeleteSummary) -> (String, String) {
    let mut said = project_delete_lines(summary).join(" ");
    said.push(' ');
    if summary.moving > summary.to_you {
        said.push_str("Each assignee gets one quiet notice. ");
    }
    said.push_str("Restore it from Recently deleted within 30 days.");
    (format!("Delete “{name}”?"), said)
}

/// The archive confirm (`ArchiveProjectDialog`), for a project with open work.
#[derive(Clone, Debug, Default)]
pub struct ArchiveState {
    /// The project asked about; None: closed.
    pub project_id: Option<String>,
    pub name: String,
    pub open_count: usize,
    /// Where Move can send them: the other live projects (id, name).
    pub others: Vec<(String, String)>,
    /// "Move…" was pressed: the project list shows.
    pub moving: bool,
    pub target: Option<String>,
}

impl ArchiveState {
    pub fn is_open(&self) -> bool {
        self.project_id.is_some()
    }

    /// Archive… on a project: a project with no open work is archived at once (Keep).
    pub fn open(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        if !ctx.can_edit {
            return;
        }
        let snap = &ctx.snapshot;
        let Some(bucket) = snap.buckets.iter().find(|b| b.id == id && !b.is_system) else {
            return;
        };
        let open = project_open_work(&snap.tasks, id).open.len();
        if open == 0 {
            out.push(TasksIntent::Archive {
                project_id: id.into(),
                answer: ArchiveAnswer::Keep,
            });
            return;
        }
        *self = Self {
            project_id: Some(id.into()),
            name: bucket.name.clone(),
            open_count: open,
            others: others_of(ctx, id),
            moving: false,
            target: None,
        };
    }

    /// The title: `Archive “Acme”?`.
    pub fn title(&self) -> String {
        format!("Archive “{}”?", self.name)
    }

    /// "3 open tasks — Won't do · Move · Keep".
    pub fn count_line(&self) -> String {
        format!(
            "{} — Won’t do · Move · Keep",
            if self.open_count == 1 {
                "1 open task".to_string()
            } else {
                format!("{} open tasks", self.open_count)
            }
        )
    }

    /// The hint under the count.
    pub fn hint(&self) -> &'static str {
        "Archived projects leave the sidebar and every list; search still finds their tasks."
    }

    /// Whether "Move…" can be pressed (another live project exists).
    pub fn can_move(&self) -> bool {
        !self.others.is_empty()
    }

    /// "Move…": the projects to move them to.
    pub fn start_move(&mut self) {
        if self.can_move() {
            self.moving = true;
        }
    }

    /// A project picked in the Move list.
    pub fn pick_target(&mut self, id: &str) {
        if self.others.iter().any(|(o, _)| o == id) {
            self.target = Some(id.into());
        }
    }

    /// An answer button (Won't do, Keep, Cancel, or "Move and archive" with its target).
    pub fn answer(&mut self, answer: ArchiveAnswer, out: &mut Out) {
        let Some(project_id) = self.project_id.clone() else {
            return;
        };
        if let ArchiveAnswer::Move(to) = &answer {
            if !self.others.iter().any(|(o, _)| o == to) {
                return;
            }
        }
        *self = Self::default();
        if answer != ArchiveAnswer::Cancel {
            out.push(TasksIntent::Archive { project_id, answer });
        }
    }

    /// "Move and archive": only with a project picked.
    pub fn confirm_move(&mut self, out: &mut Out) {
        if let Some(to) = self.target.clone() {
            self.answer(ArchiveAnswer::Move(to), out);
        }
    }
}

impl Surface for ArchiveState {
    fn sync(&mut self, ctx: &Ctx, _out: &mut Out) {
        let Some(id) = self.project_id.clone() else {
            return;
        };
        if !ctx.snapshot.buckets.iter().any(|b| b.id == id) {
            *self = Self::default();
            return;
        }
        self.others = others_of(ctx, &id);
        if self
            .target
            .as_ref()
            .is_some_and(|t| !self.others.iter().any(|(o, _)| o == t))
        {
            self.target = None;
        }
    }
}

/// The other live projects (never the Inbox), as (id, name).
fn others_of(ctx: &Ctx, id: &str) -> Vec<(String, String)> {
    ctx.snapshot
        .buckets
        .iter()
        .filter(|b| b.id != id && !b.is_system)
        .filter(|b| b.deleted_at.as_deref().is_none_or(str::is_empty))
        .map(|b| (b.id.clone(), b.name.clone()))
        .collect()
}

/// The delete confirm (an alert): Delete project… asks first and says where the tasks go.
#[derive(Clone, Debug, Default)]
pub struct DeleteState {
    /// The project asked about; None: closed.
    pub project_id: Option<String>,
    pub title: String,
    pub said: String,
}

impl DeleteState {
    pub fn is_open(&self) -> bool {
        self.project_id.is_some()
    }

    pub fn open(&mut self, id: &str, ctx: &Ctx) {
        if !ctx.can_edit {
            return;
        }
        let snap = &ctx.snapshot;
        let Some(bucket) = snap.buckets.iter().find(|b| b.id == id && !b.is_system) else {
            return;
        };
        let summary = project_delete_summary(&snap.tasks, id, ctx.user());
        let (title, said) = project_delete_text(&bucket.name, &summary);
        *self = Self {
            project_id: Some(id.into()),
            title,
            said,
        };
    }

    /// "Delete project": the write goes.
    pub fn confirm(&mut self, out: &mut Out) {
        if let Some(id) = self.project_id.take() {
            *self = Self::default();
            out.push(TasksIntent::Rail(RailIntent::DeleteProject { id }));
        }
    }

    /// Cancel or Esc: nothing is written.
    pub fn cancel(&mut self) {
        *self = Self::default();
    }
}

impl Surface for DeleteState {
    fn sync(&mut self, ctx: &Ctx, _out: &mut Out) {
        let Some(id) = self.project_id.clone() else {
            return;
        };
        let snap = &ctx.snapshot;
        match snap.buckets.iter().find(|b| b.id == id) {
            Some(b) => {
                let summary = project_delete_summary(&snap.tasks, &id, ctx.user());
                (self.title, self.said) = project_delete_text(&b.name, &summary);
            }
            None => *self = Self::default(),
        }
    }
}

/// The archive confirm.
pub fn archive_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `project_confirms.rs` `Render for ArchiveDialog`).
    rune::text("archive")
}

/// The delete confirm (an alert dialog, destructive action "Delete project").
pub fn delete_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `tasks_confirms.rs` `confirm_delete`'s `AlertDialog`).
    rune::text("delete project")
}

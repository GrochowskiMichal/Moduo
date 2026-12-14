//! The right pane (`task-detail-panel.tsx`, NT-20 on): the cursor's task, or the bulk panel for a
//! multi-selection (NT-31), or the place's project (NT-35) with nothing selected. A header with
//! the project and section crumbs, the title, the done or won't-do line and the property rows,
//! the optional properties not set yet named in one quiet "Add property" line, the description,
//! the files, subtasks, relations, the repeat editor and the feed with its composer.
//!
//! The traps this module exists for:
//!   - **It shows the cursor's task** (`ctx.cursor`): a new task resets every draft and asks for
//!     its thread once (`FeedRequest`); a change of the store's comment or file count for it asks
//!     again, never a timer.
//!   - **"Gone" only once the rest has loaded**: a Done task may simply not be read yet.
//!   - **Nothing about a task you can't open leaks**: no title, no project, never "Inbox".
//!   - **Edit rights gate every write** but your own reminders (D10-10).

use std::collections::HashSet;

use moduo_contracts::vocab::{TaskStatusCategory, TemplateKind};
use moduo_tasks_core::repeat::history::TaskCycle;
use moduo_tasks_core::statuses::StatusTarget;
use moduo_ui::primitives::MenuState;
use moduo_ui::rune::TextEdit;

use crate::edit::TaskEdit;
use crate::intent::{FeedReason, FocusIntent, HeaderIntent, TasksIntent};
use crate::templates::TemplateAsk;
use crate::ui::{Ctx, Out, Surface, UiRequest};

pub mod agent_session;
pub mod attachments;
pub mod bulk;
pub mod description;
mod draw_body;
mod draw_extras;
mod draw_feed;
pub(crate) mod draw_menu;
mod draw_props;
pub mod feed;
pub mod header;
pub mod props;
pub mod relations;
pub mod repeat;
pub mod rich_text;
pub mod subtasks;
mod views;

pub use attachments::Attachment;
pub use draw_body::*;
pub use draw_extras::*;
pub use draw_feed::*;
pub use draw_props::*;
pub use feed::{FeedData, Reaction};
pub use props::{DetailMenu, OPTIONAL_PROPERTIES};
pub use relations::RelationsState;
pub use repeat::RepeatState;
pub use views::*;

/// What the pane shows.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Shown {
    /// Two or more selected: the bulk panel.
    Bulk,
    /// No task: the place's project panel, or the "Select a task" hint.
    Nothing,
    /// The task, found.
    Task(String),
    /// Not read yet: a Done or Won't do task may still be on its way. Draws nothing.
    Loading,
    /// A task you can't open: "Private item".
    Private,
}

/// The pane's state (the old `TaskDetail` entity).
#[derive(Default)]
pub struct DetailState {
    /// The List's multi-selection, in the view's order.
    pub selection: Vec<String>,
    /// The task the pane shows (the cursor's), as last seen.
    pub task_id: Option<String>,
    /// The store's comment and file counts for it when last seen (a change reads the thread).
    seen_counts: (Option<usize>, Option<usize>),
    /// A read the pane asks for at the next chance it has an `Out` (`take_requests`).
    pending: Vec<TasksIntent>,
    /// The description shows whole (Show more).
    pub desc_expanded: bool,
    /// The description's source box while editing, and the text it opened on.
    pub desc_editing: Option<(TextEdit, String)>,
    /// "Add tag": a typed name attaches that tag or makes it (NT-21).
    pub tag_draft: TextEdit,
    /// "Add subtask" pressed: its line shows (`SubtasksSection`'s `adding`).
    pub subtask_adding: bool,
    pub subtask_draft: TextEdit,
    /// The comment box pinned under the pane.
    pub composer: TextEdit,
    /// The comment the composer edits, when it does.
    pub editing_comment: Option<String>,
    /// The feed (NT-26): the thread read for a task, which folds are open, Comments or All.
    pub feed: Option<(String, FeedData)>,
    pub feed_opened: HashSet<String>,
    /// React opens the feed on Comments (`task-feed.tsx`): the default is true once a task opens.
    pub feed_all: bool,
    /// The open task's comment reactions (NV-12).
    pub reactions: Vec<Reaction>,
    /// The open task's files (NV-12), read with its thread.
    pub attachments: Option<(String, Vec<Attachment>)>,
    /// The repeat's cycles, by task (`tasks_op_history`).
    pub history: Option<(String, Vec<TaskCycle>)>,
    /// The repeat editor, open for the task it was made for.
    pub repeat: Option<RepeatState>,
    /// Waiting, Blocked by, Blocks and Linked, for the open task.
    pub relations: RelationsState,
    /// The workspace's task key ("MOD"): the crumb line ends in the task's handle.
    pub task_key: Option<String>,
    /// The quiet "Add property" line's measured width (0 unmeasured, infinite once "+N" is
    /// pressed): the drawing sets it, `quiet_shown` reads it.
    pub add_line_w: f32,
    /// "+N" pressed for this task: every name shows. The width stays measured: it's the pane's,
    /// not the task's, and the drawing hears of it again only when the line resizes.
    pub add_line_all: bool,
    /// The pane's one open menu (a value's, a crumb's, a subtask's, a comment's, ⋯) and which
    /// it is: the drawing opens at most one at a time.
    pub menu: MenuState,
    pub open_menu: Option<DetailMenu>,
    /// A draft no field shows: where an edit lands that arrives after its field closed.
    pub(crate) spare_edit: TextEdit,
}

impl DetailState {
    /// The List's multi-selection (the bulk panel shows for two or more).
    pub fn set_selection(&mut self, ids: Vec<String>) {
        self.selection = ids;
    }

    /// What the pane shows now.
    pub fn shown(&self, ctx: &Ctx) -> Shown {
        if self.selection.len() >= 2 {
            return Shown::Bulk;
        }
        match self.task_id.as_deref() {
            None => Shown::Nothing,
            Some(id) if ctx.task(id).is_some() => Shown::Task(id.to_string()),
            Some(_) if !ctx.snapshot.rest_loaded => Shown::Loading,
            Some(_) => Shown::Private,
        }
    }

    /// The hint with nothing selected (`EmptyState`).
    pub fn empty_hint(ctx: &Ctx) -> String {
        let mut hint = String::from("↑ ↓ to move · ⏎ to open");
        if *ctx.can_edit {
            hint.push_str(" · C to capture a new one");
        }
        hint
    }

    fn counts(id: &str, ctx: &Ctx) -> (Option<usize>, Option<usize>) {
        (
            ctx.snapshot.comment_counts.get(id).copied(),
            ctx.snapshot.attachment_counts.get(id).copied(),
        )
    }

    /// The pane follows the cursor: a new task resets the drafts and reads its thread.
    fn set_task(&mut self, id: Option<String>, ctx: &Ctx) {
        if id == self.task_id {
            return;
        }
        self.task_id = id;
        self.desc_expanded = false;
        self.add_line_all = false;
        self.desc_editing = None;
        self.feed_opened.clear();
        self.feed_all = false;
        self.editing_comment = None;
        self.reactions.clear();
        self.attachments = None;
        self.subtask_adding = false;
        self.repeat = None;
        self.relations = RelationsState::default();
        self.menu.close();
        self.open_menu = None;
        if let Some(id) = self.task_id.clone() {
            self.seen_counts = Self::counts(&id, ctx);
            self.relations.task_id = id.clone();
            self.pending.push(TasksIntent::FeedRequest {
                id,
                reason: FeedReason::Opened,
            });
        }
    }

    /// Hands what the pane asked for while it had no `Out` (a cursor change) to the frame.
    pub fn take_requests(&mut self, out: &mut Out) {
        for i in self.pending.drain(..) {
            out.push(i);
        }
    }

    // ── answers from the app (`Reply`) ──

    /// A task's thread, as read.
    pub fn set_feed(&mut self, task_id: &str, data: FeedData) {
        self.feed = Some((task_id.to_string(), data));
    }

    /// The reactions on the open task's comments, as read.
    pub fn set_reactions(&mut self, task_id: &str, reactions: Vec<Reaction>) {
        if self.task_id.as_deref() == Some(task_id) {
            self.reactions = reactions;
        }
    }

    /// A task's files, oldest first; kept only for the open task.
    pub fn set_attachments(&mut self, task_id: &str, files: Vec<Attachment>) {
        if self.task_id.as_deref() == Some(task_id) {
            self.attachments = Some((task_id.to_string(), files));
        }
    }

    /// The task's cycles, for its repeat editor.
    pub fn set_history(&mut self, task_id: &str, history: Vec<TaskCycle>) {
        if let Some(r) = self.repeat.as_mut().filter(|r| r.task_id == task_id) {
            r.history = history.clone();
        }
        self.history = Some((task_id.to_string(), history));
    }

    /// The workspace's task key ("MOD"), for the handle at the crumb line's end.
    pub fn set_task_key(&mut self, key: Option<String>) {
        self.task_key = key;
    }

    /// The open task's thread and the workspace's people have been read (or no task is open):
    /// what a parity capture waits for.
    pub fn thread_ready(&self, ctx: &Ctx) -> bool {
        self.feed_ready() && (self.task_id.is_none() || !ctx.people.is_empty())
    }

    /// The open task's thread has been read (or no task is open).
    pub fn feed_ready(&self) -> bool {
        match self.task_id.as_deref() {
            None => true,
            Some(id) => self.feed.as_ref().is_some_and(|(f, _)| f == id),
        }
    }

    // ── the title block ──

    /// The title's complete toggle: done goes back to To do, anything else to Done.
    pub fn toggle_done(&mut self, ctx: &Ctx, out: &mut Out) {
        let Some(t) = self.task_id.as_deref().and_then(|id| ctx.task(id)) else {
            return;
        };
        if !*ctx.can_edit {
            return;
        }
        let target = if t.category() == TaskStatusCategory::Done {
            TaskStatusCategory::Todo
        } else {
            TaskStatusCategory::Done
        };
        out.push(TasksIntent::Edit(TaskEdit::Status {
            id: t.id.clone(),
            target: StatusTarget::Category(target),
        }));
    }

    /// The title row's asks (Add to Focus, ↗/⤡, ⋯): the page opens and closes, Focus goes to the
    /// stores' thread, Track time opens the timer's entries, Save as template… its dialog.
    pub fn header(&self, intent: HeaderIntent, ctx: &Ctx, out: &mut Out) {
        match intent {
            HeaderIntent::OpenPage { id } => out.request(UiRequest::OpenPage(id)),
            HeaderIntent::ClosePage => out.request(UiRequest::ClosePage),
            HeaderIntent::ToggleFocus { id, queued } => {
                if !*ctx.can_edit {
                    return;
                }
                out.push(TasksIntent::Focus(if queued {
                    FocusIntent::Remove { id }
                } else {
                    FocusIntent::LineUp { ids: vec![id] }
                }));
            }
            HeaderIntent::TrackTime { id } => {
                if *ctx.can_edit {
                    out.request(UiRequest::TrackTime(id));
                }
            }
            HeaderIntent::SaveAsTemplate { id } => {
                let Some(t) = ctx.task(&id).filter(|_| *ctx.can_edit) else {
                    return;
                };
                out.request(UiRequest::OpenTemplateDialog(TemplateAsk::SaveAs {
                    kind: TemplateKind::Task,
                    source_id: id,
                    name: t.title.clone(),
                }));
            }
        }
    }

    // ── the quiet "Add property" line ──

    /// The drawing measured the line's width.
    pub fn set_add_line_width(&mut self, w: f32) {
        self.add_line_w = w;
    }

    /// "+N" pressed: every name shows.
    pub fn show_every_property(&mut self) {
        self.add_line_all = true;
    }

    // ── a task dropped on the pane, an occurrence moved (the List's and Timeline's drops) ──

    /// A task dropped on the pane: linked to the open task once.
    pub fn drop_task(&mut self, other_id: String, ctx: &Ctx, out: &mut Out) {
        if self.task_id.is_some() {
            self.relations.drop_task(other_id, ctx, out);
        }
    }

    /// An occurrence of the open task was dropped on `day`: ask "this one or the series".
    pub fn ask_move(&mut self, day: String, ctx: &Ctx) {
        self.open_repeat(ctx);
        if let Some(r) = self.repeat.as_mut() {
            r.ask_move(day);
        }
    }

    /// The Repeat row's value: open the editor for the open task.
    pub fn open_repeat(&mut self, ctx: &Ctx) {
        let Some(t) = self.task_id.as_deref().and_then(|id| ctx.task(id)) else {
            return;
        };
        if self.repeat.as_ref().is_some_and(|r| r.task_id == t.id) {
            return;
        }
        let mut editor = RepeatState::new(t, &ctx.clock);
        if let Some((_, h)) = self.history.as_ref().filter(|(id, _)| *id == t.id) {
            editor.history = h.clone();
        }
        self.repeat = Some(editor);
    }
}

impl Surface for DetailState {
    fn stale(&self, ctx: &Ctx) -> bool {
        !self.pending.is_empty()
            || self
                .task_id
                .as_deref()
                .is_some_and(|id| Self::counts(id, ctx) != self.seen_counts)
    }

    fn sync(&mut self, ctx: &Ctx, out: &mut Out) {
        // A comment or file of this task changed (a post, an edit, a delete, live): read again.
        if let Some(id) = self.task_id.clone() {
            let now = Self::counts(&id, ctx);
            if now != self.seen_counts {
                self.seen_counts = now;
                out.push(TasksIntent::FeedRequest {
                    id,
                    reason: FeedReason::Changed,
                });
            }
        }
        self.take_requests(out);
    }

    fn cursor_changed(&mut self, ctx: &Ctx) {
        self.set_task((*ctx.cursor).clone(), ctx);
    }
}

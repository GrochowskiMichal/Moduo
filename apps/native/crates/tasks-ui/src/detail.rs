//! The right pane (`task-detail-panel.tsx`, NT-20): the selected task, read-only. A header with the
//! project and section crumbs, the title, the done or won't-do line and the property rows
//! (`task-detail-properties.tsx`), with the optional properties not set yet named in one quiet
//! "Add property" line (`detail-properties.ts`). No selection, the hint; a task you can't see,
//! "Private item".
//!
//! The traps this file exists for:
//!   - **Its own entity, reading one task by id**: a List redraw doesn't redraw it, and the other
//!     way round. It takes the snapshot and the id; nothing else.
//!   - **"Gone" only once the rest has loaded**: a Done task may simply not be read yet.
//!   - **Nothing about a task you can't open leaks**: no title, no project, never "Inbox".
//!   - Four pixels of side padding so focus rings aren't clipped.

use std::rc::Rc;
use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_contracts::vocab::{EnergyLevel, PriorityLevel, TaskStatusCategory};
use moduo_tasks_core::estimate_of;
use moduo_tasks_core::statuses::StatusTarget;
use moduo_tasks_store::store::Snapshot;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{
    div, prelude::*, AnyElement, App, Context, Entity, SharedString, Subscription, Window,
};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::primitives::{
    CompleteToggle, DetailTitle, DetailTitleSize, DropdownMenu, EmptyState, MenuModel, TextField,
};
use moduo_ui::space::sp;
use moduo_ui::theme;

use crate::edit::{OnEdit, TaskEdit};
use crate::words::{format_short_date, Clock};

/// The optional rows, in panel order, and their names.
pub const OPTIONAL_PROPERTIES: [(&str, &str); 6] = [
    ("energy", "Energy"),
    ("scheduled", "Scheduled"),
    ("reminder", "Reminder"),
    ("estimate", "Estimate"),
    ("repeat", "Repeat"),
    ("waiting", "Waiting on"),
];

/// Where the pane asks for a task's thread.
pub type OnFeedRequest = Rc<dyn Fn(String, crate::feed::FeedReason, &mut App)>;

#[path = "detail_extras.rs"]
mod extras;
#[path = "detail_fields.rs"]
mod fields;
#[path = "detail_props.rs"]
mod props;
pub use props::TimeSlot;

pub struct TaskDetail {
    snapshot: Arc<Snapshot>,
    clock: Clock,
    task_id: Option<String>,
    can_edit: bool,
    on_edit: Option<OnEdit>,
    /// "Add tag": a typed name attaches that tag or makes it (NT-21).
    tag_field: Option<(Entity<TextField>, Subscription)>,
    /// "Add subtask" (NT-24).
    subtask_field: Option<(Entity<TextField>, Subscription)>,
    /// The description's source box while editing, its subscriptions, and the text it opened on.
    desc_editing: Option<(Entity<TextField>, Vec<Subscription>, String)>,
    /// The description shows whole (Show more).
    desc_expanded: bool,
    /// Drawn as the full page (`layout="page"`): no title row, the description never folds.
    page: bool,
    /// The pane's own focus: a press outside a field takes it, so the field's blur ends its edit.
    focus: Option<moduo_ui::gpui::FocusHandle>,
    /// The feed (NT-26): the thread read for a task, how it shows, its composer.
    feed: Option<(String, crate::feed::FeedData)>,
    feed_opened: std::collections::HashSet<String>,
    feed_comments_only: bool,
    /// The open task's comment reactions (NV-12).
    reactions: Vec<crate::feed::Reaction>,
    /// The open task's files (NV-12), read with its thread.
    attachments: Option<(String, Vec<crate::detail_attachments::Attachment>)>,
    /// "Add subtask" pressed: its line shows (`SubtasksSection`'s `adding`).
    subtask_adding: bool,
    /// The workspace's people (id → name): comment authors and subtask faces.
    people: std::collections::HashMap<String, String>,
    composer: Option<(Entity<TextField>, Subscription)>,
    /// The comment the composer edits, when it does.
    editing_comment: Option<String>,
    on_feed_request: Option<OnFeedRequest>,
    /// Two or more selected (NT-31): the pane is the bulk panel.
    selection: Vec<String>,
    /// With no task open: the project panel (NT-35).
    project_view: Option<moduo_ui::gpui::AnyView>,
    extras: extras::Extras,
    /// NV-11: the title row's asks, the workspace's task key, the host's Tracked row and the
    /// quiet line's measured width (0 unmeasured, infinite once "+N" is pressed).
    on_header: Option<crate::detail_header::OnHeader>,
    task_key: Option<String>,
    time_slot: Option<props::TimeSlot>,
    add_line_w: Rc<std::cell::Cell<f32>>,
}

impl TaskDetail {
    pub fn new(snapshot: Arc<Snapshot>, clock: Clock) -> Self {
        Self {
            snapshot,
            clock,
            task_id: None,
            can_edit: true,
            on_edit: None,
            tag_field: None,
            subtask_field: None,
            desc_editing: None,
            desc_expanded: false,
            page: false,
            focus: None,
            feed: None,
            feed_opened: Default::default(),
            // React opens the feed on Comments (`task-feed.tsx`).
            feed_comments_only: true,
            reactions: Vec::new(),
            attachments: None,
            subtask_adding: false,
            people: Default::default(),
            composer: None,
            editing_comment: None,
            on_feed_request: None,
            selection: Vec::new(),
            project_view: None,
            extras: Default::default(),
            on_header: None,
            task_key: None,
            time_slot: None,
            add_line_w: Rc::default(),
        }
    }

    pub fn set_snapshot(&mut self, snapshot: Arc<Snapshot>, cx: &mut Context<Self>) {
        if Arc::ptr_eq(&snapshot, &self.snapshot) {
            return;
        }
        // A comment of this task changed (a post, an edit, a delete, live): read its thread again.
        if let Some(id) = self.task_id.clone() {
            if self.snapshot.comment_counts.get(&id) != snapshot.comment_counts.get(&id)
                || self.snapshot.attachment_counts.get(&id) != snapshot.attachment_counts.get(&id)
            {
                self.request_feed(id, crate::feed::FeedReason::Changed, cx);
            }
        }
        // Only a change to this task (or to whether it can be found) redraws the pane.
        let before = self.task().cloned();
        let rest = self.snapshot.rest_loaded;
        self.snapshot = snapshot;
        self.extras_snapshot(cx);
        if self.task().cloned() != before
            || rest != self.snapshot.rest_loaded
            || self.selection.len() >= 2
        {
            cx.notify();
        }
    }

    /// The task the pane shows (the cursor's), or none.
    pub fn set_task(&mut self, id: Option<String>, cx: &mut Context<Self>) {
        if id != self.task_id {
            self.task_id = id;
            self.desc_expanded = false;
            self.add_line_w.set(0.0);
            self.desc_editing = None;
            self.feed_opened.clear();
            self.editing_comment = None;
            self.reactions.clear();
            self.attachments = None;
            self.subtask_adding = false;
            if let Some(id) = self.task_id.clone() {
                self.request_feed(id, crate::feed::FeedReason::Opened, cx);
            }
            cx.notify();
        }
    }

    /// A task's files (`attachments`), oldest first; kept only for the open task.
    pub fn set_attachments(
        &mut self,
        task_id: &str,
        files: Vec<crate::detail_attachments::Attachment>,
        cx: &mut Context<Self>,
    ) {
        if self.task_id.as_deref() != Some(task_id) {
            return;
        }
        let next = Some((task_id.to_string(), files));
        if next != self.attachments {
            self.attachments = next;
            cx.notify();
        }
    }

    /// The workspace's people (id, name): comment authors and subtask faces.
    pub fn set_people(&mut self, people: Vec<(String, String)>, cx: &mut Context<Self>) {
        let next: std::collections::HashMap<String, String> = people.into_iter().collect();
        if next != self.people {
            self.people = next;
            cx.notify();
        }
    }

    /// The multi-selection, in the view's order: two or more show the bulk panel.
    pub fn set_selection(&mut self, ids: Vec<String>, cx: &mut Context<Self>) {
        if ids != self.selection {
            self.selection = ids;
            cx.notify();
        }
    }

    /// What shows with no task open (the project panel).
    pub fn set_project_view(
        &mut self,
        view: Option<moduo_ui::gpui::AnyView>,
        cx: &mut Context<Self>,
    ) {
        self.project_view = view;
        cx.notify();
    }

    /// Where property edits are reported (the owner runs the commands).
    pub fn on_edit(&mut self, f: impl Fn(TaskEdit, &mut Window, &mut App) + 'static) {
        self.on_edit = Some(Rc::new(f));
    }

    /// Reports through whatever `on_edit` holds when an item is picked.
    fn edits(&self, cx: &mut Context<Self>) -> OnEdit {
        let me = cx.entity().downgrade();
        Rc::new(move |e, w, cx| {
            if let Some(f) = me.upgrade().and_then(|d| d.read(cx).on_edit.clone()) {
                f(e, w, cx);
            }
        })
    }

    /// The place's project panel, shown when no task is (and beside the full page, NV-20).
    pub fn project_view(&self) -> Option<moduo_ui::gpui::AnyView> {
        self.project_view.clone()
    }

    /// Draw as the full page (NV-18) or as the right pane.
    pub fn set_page(&mut self, page: bool, cx: &mut Context<Self>) {
        if page != self.page {
            self.page = page;
            cx.notify();
        }
    }

    /// The full page's header end: the open task's actions (Focus, ⤡, ⋯), or nothing.
    pub fn page_actions(&self, _cx: &App) -> AnyElement {
        let Some(t) = self.task() else {
            return div().into_any_element();
        };
        let queued = self
            .snapshot
            .queue
            .iter()
            .any(|q| q.task_id == t.id && q.user_id == self.snapshot.user_id);
        let editable = self.can_edit;
        crate::detail_header::task_actions(&t.id, queued, editable, true, &self.on_header)
            .into_any_element()
    }

    pub fn set_can_edit(&mut self, can_edit: bool, cx: &mut Context<Self>) {
        if can_edit != self.can_edit {
            self.can_edit = can_edit;
            cx.notify();
        }
    }

    /// The clock the view reads dates on.
    pub fn clock(&self) -> &Clock {
        &self.clock
    }

    pub fn set_clock(&mut self, clock: Clock, cx: &mut Context<Self>) {
        if clock != self.clock {
            self.clock = clock;
            cx.notify();
        }
    }

    fn task(&self) -> Option<&Task> {
        let id = self.task_id.as_deref()?;
        self.snapshot
            .tasks
            .iter()
            .chain(self.snapshot.archived_tasks.iter())
            .find(|t| t.id == id)
    }
}

fn labelled(
    id: impl Into<SharedString>,
    label: impl Into<SharedString>,
) -> impl IntoElement + ParentElement + Styled {
    findable(div().id(id.into()).aria_label(label.into()))
}

fn level_word(p: Option<PriorityLevel>) -> &'static str {
    match p {
        Some(PriorityLevel::High) => "High",
        Some(PriorityLevel::Medium) => "Medium",
        Some(PriorityLevel::Low) => "Low",
        None => "none",
    }
}

fn energy_word(e: EnergyLevel) -> &'static str {
    match e {
        EnergyLevel::High => "High",
        EnergyLevel::Medium => "Medium",
        EnergyLevel::Low => "Low",
    }
}

/// A property's value (`PropertyValue`): a quiet control pulled out by its own padding, so its
/// text sits on the value column; its icon in the 14 px slot, muted; a missing value muted too.
fn value_text(
    id: &str,
    label: String,
    lead: Option<AnyElement>,
    shown: String,
    cx: &App,
) -> AnyElement {
    let empty = matches!(
        shown.as_str(),
        "Add time"
            | "No date"
            | "Set date"
            | "None"
            | "Set priority"
            | "Set energy"
            | "Add reminder"
            | "Team"
            | "Unassigned"
    );
    let hover = theme::color(cx, Token::StateHover);
    moduo_ui::text::font(
        findable(
            div()
                .id(SharedString::from(id.to_string()))
                .aria_label(SharedString::from(label)),
        ),
        moduo_ui::text::Family::Sans,
        Token::TextBase,
        Token::FontWeightRegular,
        cx,
    )
    .flex()
    .items_center()
    .gap(sp(2.))
    .min_h(theme::px(cx, Token::CtrlHSm))
    .ml(-sp(1.5))
    .px(sp(1.5))
    .py(sp(0.5))
    .rounded(theme::px(cx, Token::RadiusMd))
    .hover(move |s| s.bg(hover))
    .text_color(theme::color(
        cx,
        if empty {
            Token::MutedForeground
        } else {
            Token::Foreground
        },
    ))
    .children(lead)
    // Exact advances (GPUI's own text rounds the width up a pixel, pushing "Add time" along).
    .child(moduo_ui::text::TrackedText::new(shown, 0.))
    .into_any_element()
}

/// A value that opens its menu when the person may edit, a plain value otherwise.
fn picker(
    id: &str,
    label: String,
    shown: String,
    editable: bool,
    model: impl Fn() -> MenuModel + 'static,
    cx: &App,
) -> AnyElement {
    let value = value_text(id, label, None, shown, cx);
    if !editable {
        return value;
    }
    DropdownMenu::new(format!("{id}-menu"), value, move |_, _| model()).into_any_element()
}

/// The optional properties a task has a value for (`isPropertySet`).
pub fn set_properties(task: &Task, s: &Snapshot) -> Vec<&'static str> {
    let me = s.user_id.as_str();
    let sessions = s.sessions.iter().any(|x| x.task_id == task.id);
    let reminders = s
        .reminders
        .iter()
        .any(|r| r.task_id == task.id && r.user_id == me);
    let waiting = s.waiting.iter().any(|w| w.task_id == task.id);
    OPTIONAL_PROPERTIES
        .iter()
        .map(|(k, _)| *k)
        .filter(|k| match *k {
            "energy" => task.energy_level.is_some(),
            "scheduled" => sessions || task.scheduled_at.is_some(),
            "reminder" => reminders,
            "estimate" => estimate_of(task).is_some() || task.time_spent_seconds > 0,
            "repeat" => task.recurrence.is_some(),
            "waiting" => waiting,
            _ => false,
        })
        .collect()
}

impl TaskDetail {
    fn empty(&self) -> AnyElement {
        let mut hint = String::from("↑ ↓ to move · ⏎ to open");
        if self.can_edit {
            hint.push_str(" · C to capture a new one");
        }
        labelled("detail-empty", "Select a task")
            .size_full()
            .flex()
            .items_center()
            .justify_center()
            .child(EmptyState::new("Select a task").hint(hint))
            .into_any_element()
    }

    fn private(&self, cx: &App) -> AnyElement {
        let muted = theme::color(cx, Token::MutedForeground);
        labelled("detail-private", "Private item")
            .size_full()
            .flex()
            .flex_col()
            .items_center()
            .justify_center()
            .gap(sp(2.))
            .px(sp(2.))
            .child(Icon::new(IconName::Lock).size(IconSize::Md).color(muted))
            .child(
                div()
                    .text_color(theme::color(cx, Token::Foreground))
                    .child(moduo_ui::text::Text::new("Private item")),
            )
            .child(div().text_color(muted).child(moduo_ui::text::Text::new(
                "Ask someone in its project to share it with you.",
            )))
            .into_any_element()
    }

    fn state_line(&self, id: &str, label: String, icon: IconName, cx: &App) -> AnyElement {
        let muted = theme::color(cx, Token::MutedForeground);
        labelled(id.to_string(), label.clone())
            .flex()
            .items_center()
            .gap(sp(2.))
            .rounded(theme::px(cx, Token::RadiusMd))
            .bg(theme::color(cx, Token::Muted))
            .px(sp(2.))
            .py(sp(1.5))
            .text_color(muted)
            .child(Icon::new(icon).size(IconSize::Sm).color(muted))
            .child(div().min_w_0().flex_1().child(label))
            .into_any_element()
    }

    fn panel(&mut self, t: &Task, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let on = self.edits(cx);
        let editable = self.can_edit;
        let (repeat, relations) = (
            Some(self.repeat_value(t, editable, cx)),
            self.relations_section(t, cx),
        );
        if editable {
            self.ensure_tag_field(window, cx);
            self.ensure_subtask_field(window, cx);
        }
        let subtask_field = self.subtask_field.as_ref().map(|(f, _)| f.clone());
        self.ensure_composer(window, cx);
        let composer = self.composer_box(cx);
        let add_subtask: Option<crate::detail_subtasks::OnAdd> = editable.then(|| {
            let me = cx.entity().downgrade();
            Box::new(move |w: &mut Window, cx: &mut App| {
                me.update(cx, |d, cx| {
                    d.subtask_adding = true;
                    if let Some((f, _)) = d.subtask_field.as_ref() {
                        let h = f.read(cx).focus_handle(cx);
                        h.focus(w, cx);
                    }
                    cx.notify();
                })
                .ok();
            }) as crate::detail_subtasks::OnAdd
        });
        let feed_on: crate::feed::OnFeedPress = {
            let me = cx.entity().downgrade();
            Rc::new(move |p, w, cx| {
                me.update(cx, |d, cx| d.feed_press(p, w, cx)).ok();
            })
        };
        let tag_field = self.tag_field.as_ref().map(|(f, _)| f.clone());
        let (crumbs, props) = self.top_parts(t, &on, editable, repeat, tag_field, window, cx);
        let s = &self.snapshot;
        let category = t.category();
        let done_line = (category == TaskStatusCategory::Done).then(|| {
            let when = t
                .completed_at
                .as_deref()
                .map(|at| format_short_date(at, &self.clock));
            let by = t
                .completed_by
                .as_deref()
                .map(|b| if b == s.user_id { "you" } else { "a member" });
            let mut label = String::from("Done");
            if let Some(w) = when {
                label.push_str(&format!(" {w}"));
            }
            if let Some(b) = by {
                label.push_str(&format!(" by {b}"));
            }
            self.state_line("detail-done", label, IconName::Check, cx)
        });
        let wontdo_line = (category == TaskStatusCategory::WontDo)
            .then(|| self.state_line("detail-wontdo", "Won’t do".into(), IconName::Ban, cx));
        let title = if t.title.is_empty() {
            "Untitled".to_string()
        } else {
            t.title.clone()
        };
        let queued = self
            .snapshot
            .queue
            .iter()
            .any(|q| q.task_id == t.id && q.user_id == self.snapshot.user_id);
        let header = crate::detail_header::title_row(&t.id, queued, editable, &self.on_header, cx);
        let done = category == TaskStatusCategory::Done;
        let toggle = {
            let (on, id) = (on.clone(), t.id.clone());
            let target = if done {
                TaskStatusCategory::Todo
            } else {
                TaskStatusCategory::Done
            };
            div().flex_none().mt(sp(2.5)).ml(sp(1.)).child(
                CompleteToggle::new("detail-complete", done)
                    .disabled(!editable)
                    .on_toggle(move |w, cx| {
                        on(
                            TaskEdit::Status {
                                id: id.clone(),
                                target: StatusTarget::Category(target),
                            },
                            w,
                            cx,
                        )
                    }),
            )
        };
        let title_el = div().flex().items_start().gap(sp(3.)).child(toggle).child(
            labelled("detail-title", title.clone())
                .flex_1()
                .min_w_0()
                .child(DetailTitle::new(title).size(if self.page {
                    DetailTitleSize::Page
                } else {
                    DetailTitleSize::Lead
                })),
        );
        let desc_el = div()
            .pl(sp(4.))
            // The title block's 6 px (`gap-1.5`) under the body's 16 (the page's own gap).
            .when(!self.page, |el| el.mt(-sp(3.)))
            .child(match self.desc_editing.as_ref() {
                Some((field, _, _)) => div()
                    .w_full()
                    // A press in the box stays the box's (the pane's own press would blur it).
                    .on_mouse_down(moduo_ui::gpui::MouseButton::Left, |_, _, cx| {
                        cx.stop_propagation()
                    })
                    .child(field.clone())
                    .into_any_element(),
                None => {
                    let me = cx.entity().downgrade();
                    let me2 = me.clone();
                    crate::detail_description::description_view(
                        t,
                        &self.snapshot,
                        // The page never folds it (`layout="page"`).
                        self.desc_expanded || self.page,
                        !self.page,
                        move |_, cx| {
                            me.update(cx, |d, cx| {
                                d.desc_expanded = !d.desc_expanded;
                                cx.notify();
                            })
                            .ok();
                        },
                        editable.then(|| -> crate::detail_description::OnPress {
                            Box::new(move |w, cx| {
                                me2.update(cx, |d, cx| d.start_description(w, cx)).ok();
                            })
                        }),
                        cx,
                    )
                }
            });
        let files_el = self.attachments.as_ref().and_then(|(id, files)| {
            (id == &t.id)
                .then(|| crate::detail_attachments::strip(files, editable, cx))
                .flatten()
        });
        let collections_el = div()
            .flex()
            .flex_col()
            .gap(sp(3.))
            .children(crate::detail_subtasks::subtasks_section(
                t,
                &self.snapshot,
                &on,
                editable,
                subtask_field.filter(|_| self.subtask_adding),
                add_subtask,
                &self.clock,
                &self.people,
                cx,
            ))
            .child(relations);
        let feed_el = crate::feed::feed_view(
            t,
            self.feed
                .as_ref()
                .filter(|(id, _)| *id == t.id)
                .map(|(_, d)| d),
            self.feed_comments_only,
            &self.feed_opened,
            &crate::feed::FeedContext {
                me: &self.snapshot.user_id,
                clock: &self.clock,
                snapshot: &self.snapshot,
                reactions: &self.reactions,
                people: &self.people,
            },
            feed_on,
            cx,
        );
        if self.page {
            // `task-detail-panel.tsx` layout="page", one column: the crumb line, then a scroller
            // (`px-1 pt-3 pb-6`, `gap-5`) with the title block, files, properties, collections and
            // the feed, its comment box at the end.
            let body = findable(div().id("detail-panel"))
                .flex_1()
                .min_h_0()
                .flex()
                .flex_col()
                .gap(sp(5.))
                .px(sp(1.))
                .pt(sp(3.))
                .pb(sp(6.))
                .overflow_y_scroll()
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .gap(sp(1.5))
                        .child(title_el)
                        .child(desc_el),
                )
                .children(files_el)
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .gap(sp(3.))
                        .children(done_line)
                        .children(wontdo_line)
                        .child(props),
                )
                .child(collections_el)
                .child(moduo_ui::primitives::Separator::horizontal())
                .child(feed_el)
                .children(composer);
            return div()
                .size_full()
                .flex()
                .flex_col()
                .child(div().flex_none().child(crumbs))
                .child(body)
                .into_any_element();
        }
        let body = findable(div().id("detail-panel"))
            .flex_1()
            .min_h_0()
            .flex()
            .flex_col()
            .gap(sp(4.))
            .px(sp(1.))
            // The scroller's own top (`pt-2.5`): the crumbs sit above it, pinned.
            .pt(sp(1.875))
            .pb(sp(4.))
            .overflow_y_scroll()
            .child(title_el)
            .children(done_line)
            .children(wontdo_line)
            // The text starts under the title's (`task-detail-panel.tsx` :300): past the toggle,
            // less the description's own inset, and close under the title.
            .child(desc_el)
            // The files, 16 px under the description (`attachments`, `task-detail-panel.tsx`).
            .children(files_el)
            .child(props)
            // Subtasks, then Waiting, Blocked by, Blocks and Linked (`task-detail-panel.tsx`).
            .child(collections_el)
            .child(moduo_ui::primitives::Separator::horizontal())
            .child(feed_el);
        div()
            .size_full()
            .flex()
            .flex_col()
            .gap(sp(2.))
            .child(header)
            // The panel body's 4 px (`right-panel.tsx`), then the view's own 4.
            .child(
                div()
                    .flex_1()
                    .min_h_0()
                    .flex()
                    .flex_col()
                    .px(sp(1.))
                    // The crumb line, pinned above the scroller (`TaskDetailHeader`).
                    .child(div().flex_none().child(crumbs))
                    .child(body),
            )
            // The comment box, pinned under the scrolling body (MOD-129), the same inset.
            // The root's 8 px gap stands in for the slot's own 4 px top, so pull back the rest.
            .children(composer.map(|c| div().flex_none().px(sp(2.)).mt(-sp(1.)).child(c)))
            .into_any_element()
    }
}

impl Render for TaskDetail {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let found = self.task().cloned();
        let body = match (&self.task_id, found) {
            _ if self.selection.len() >= 2 => {
                crate::detail_bulk::bulk_panel(&self.selection, &self.snapshot, &self.clock, cx)
            }
            (None, _) => match &self.project_view {
                Some(v) => v.clone().into_any_element(),
                None => self.empty(),
            },
            (Some(_), Some(t)) => self.panel(&t, window, cx),
            // Not read yet: a Done or Won't do task may still be on its way.
            (Some(_), None) if !self.snapshot.rest_loaded => div().into_any_element(),
            (Some(_), None) => self.private(cx),
        };
        let focus = self.focus.get_or_insert_with(|| cx.focus_handle()).clone();
        let take = focus.clone();
        div()
            .size_full()
            .track_focus(&focus)
            .on_mouse_down(moduo_ui::gpui::MouseButton::Left, move |_, w, cx| {
                take.focus(w, cx)
            })
            .child(body)
    }
}

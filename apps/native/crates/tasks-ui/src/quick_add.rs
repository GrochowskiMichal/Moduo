//! Quick add (`capture/task-capture.tsx` in the capture shell, `capture-shell.tsx`): the dialog
//! the List's C, ⌘N, "New" and the bottom bar's + open. The type and where it goes, a title, a
//! description, subtasks, the pills (assignee, due, tags, priority, more) and Create / Create
//! more. The pills are the detail pane's own pickers, run against a draft task that only becomes
//! real on Create (`TaskEdit::CreateFull`).

use std::collections::HashMap;
use std::rc::Rc;
use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_contracts::vocab::PriorityLevel;
use moduo_tasks_core::capture_parser::{parse_capture, remove_span, CaptureParseOptions};
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_store::store::Snapshot;
use moduo_tokens::Token;
use moduo_ui::gpui::{
    div, prelude::*, px, AnyElement, App, Context, Entity, FocusHandle, KeyDownEvent, SharedString,
    Subscription, WeakEntity, Window,
};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::primitives::{
    open_dialog, AssigneeAvatar, AssigneeSize, Button, ButtonSize, ButtonVariant, Dialog,
    DropdownMenu, FieldVariant, MenuItem, MenuModel, ModalHandle, PickerPill, PriorityIcon,
    TextField, TextFieldEvent,
};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::{findable, theme};

use crate::date_pickers::{due_panel, estimate_menu, schedule_menu};
use crate::edit::{OnEdit, TaskEdit};
use crate::pickers::{energy_menu, priority_menu, project_menu};
use crate::words::{due_label, Clock};

/// The id the draft carries while it is only a draft.
const DRAFT: &str = "quick-add-draft";

/// What the dialog is opened with.
pub struct QuickAddSetup {
    pub snapshot: Arc<Snapshot>,
    /// The place being looked at: its project when it is one, else my Inbox.
    pub place: String,
    pub clock: Clock,
    /// The workspace's people by user id (the assignee's face and name).
    pub people: HashMap<String, String>,
    pub on_edit: OnEdit,
}

pub struct QuickAdd {
    snapshot: Arc<Snapshot>,
    clock: Clock,
    people: HashMap<String, String>,
    draft: Task,
    tags: Vec<String>,
    title: Entity<TextField>,
    description: Entity<TextField>,
    subtasks: Vec<Entity<TextField>>,
    on_edit: OnEdit,
    handle: Option<ModalHandle>,
    focus: FocusHandle,
    subs: Vec<Subscription>,
}

/// Where a capture into `place` lands: that project, else my Inbox, else any Inbox.
fn bucket_for(s: &Snapshot, place: &str) -> String {
    s.buckets
        .iter()
        .find(|b| b.id == place && b.deleted_at.is_none())
        .or_else(|| {
            s.buckets
                .iter()
                .find(|b| b.is_system && b.owner_id == s.user_id)
        })
        .or_else(|| s.buckets.iter().find(|b| b.is_system))
        .map(|b| b.id.clone())
        .unwrap_or_default()
}

fn priority_label(p: Option<PriorityLevel>) -> Option<&'static str> {
    match p? {
        PriorityLevel::Low => Some("Low"),
        PriorityLevel::Medium => Some("Medium"),
        PriorityLevel::High => Some("High"),
    }
}

fn priority_bars(p: Option<PriorityLevel>) -> u8 {
    match p {
        Some(PriorityLevel::Low) => 1,
        Some(PriorityLevel::Medium) => 2,
        Some(_) => 3,
        None => 0,
    }
}

fn focus_field(f: &Entity<TextField>, window: &mut Window, cx: &mut App) {
    let h = f.read(cx).focus_handle(cx);
    h.focus(window, cx);
}

/// Opens Quick add as a dialog over the window; the title takes the keyboard.
pub fn open_quick_add(setup: QuickAddSetup, window: &mut Window, cx: &mut App) -> Entity<QuickAdd> {
    let view = cx.new(|cx| QuickAdd::new(setup, window, cx));
    let shown = view.clone();
    let handle = open_dialog(
        window,
        cx,
        // `top-[12%] sm:max-w-xl p-0 gap-0`: the shell's surface; the body draws everything.
        Dialog::new("quick-add")
            .title("Capture")
            .bare(px(576.), Some(0.12)) // design-literal: sm:max-w-xl
            .content(move |_, _, _| shown.clone().into_any_element()),
    );
    view.update(cx, |q, _| q.handle = Some(handle));
    // The modal layer focuses its own surface on the next tick; the title takes it after that.
    let title = view.read(cx).title.clone();
    window.defer(cx, move |w, cx| focus_field(&title, w, cx));
    view
}

impl QuickAdd {
    pub fn new(setup: QuickAddSetup, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let draft = Task {
            id: DRAFT.into(),
            bucket_id: bucket_for(&setup.snapshot, &setup.place),
            // Yours unless you pick someone else (`assigneeId` undefined: me).
            assignee_id: Some(setup.snapshot.user_id.clone()),
            ..Task::default()
        };
        let title = cx.new(|cx| {
            TextField::single_line("quick-add-title", window, cx)
                .variant(FieldVariant::Bare)
                .focus_ring(false)
                .face(Family::Display, Token::FontWeightRegular)
                .text_size(Token::TextXl)
                .placeholder("Task title")
        });
        let description = cx.new(|cx| {
            TextField::multi_line("quick-add-description", 1, 6, window, cx)
                .variant(FieldVariant::Bare)
                .focus_ring(false)
                .flush(true)
                .text_size(Token::TextBase)
                .placeholder("Add a description…")
        });
        let subs = vec![
            cx.subscribe_in(&title, window, Self::on_field),
            cx.subscribe_in(&description, window, Self::on_field),
        ];
        Self {
            snapshot: setup.snapshot,
            clock: setup.clock,
            people: setup.people,
            draft,
            tags: Vec::new(),
            title,
            description,
            subtasks: Vec::new(),
            on_edit: setup.on_edit,
            handle: None,
            focus: cx.focus_handle(),
            subs,
        }
    }

    fn on_field(
        &mut self,
        _: &Entity<TextField>,
        e: &TextFieldEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        match e {
            TextFieldEvent::Cancel => self.close(window, cx),
            // Enter is read by the dialog (a blur with a change commits too, and must not create).
            TextFieldEvent::Change(_) | TextFieldEvent::Commit(_) => cx.notify(),
        }
    }

    /// The title's words, trimmed.
    pub fn title_text(&self, cx: &App) -> String {
        self.title.read(cx).value(cx).trim().to_string()
    }

    /// The draft the pills edit.
    pub fn draft(&self) -> &Task {
        &self.draft
    }

    fn close(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(h) = self.handle.take() {
            h.close(window, cx);
        }
    }

    /// A pill's pick, on the draft.
    fn apply(&mut self, edit: TaskEdit, cx: &mut Context<Self>) {
        match edit {
            TaskEdit::Patch { change, .. } => self.draft = change.apply_to(&self.draft),
            TaskEdit::ToggleTag { tag_id, .. } => {
                if let Some(i) = self.tags.iter().position(|t| *t == tag_id) {
                    self.tags.remove(i);
                } else {
                    self.tags.push(tag_id);
                }
            }
            _ => {}
        }
        cx.notify();
    }

    fn draft_on(cx: &mut Context<Self>) -> OnEdit {
        let me = cx.entity().downgrade();
        Rc::new(move |edit, _, cx| {
            me.update(cx, |q, cx| q.apply(edit, cx)).ok();
        })
    }

    /// The create, built from the draft: the title, then everything the pills and fields set.
    pub fn create_edit(&self, cx: &App) -> Option<TaskEdit> {
        let title = self.title_text(cx);
        if title.is_empty() {
            return None;
        }
        let d = &self.draft;
        let description = self.description.read(cx).value(cx).trim().to_string();
        let mut change = TaskChange {
            description: (!description.is_empty()).then_some(description),
            assignee_id: Some(d.assignee_id.clone()),
            due_date: d.due_on.is_some().then(|| d.due_date.clone()),
            due_on: d.due_on.clone().map(Some),
            due_time: d.due_time.clone().map(Some),
            scheduled_at: d.scheduled_at.clone().map(Some),
            estimate_minutes: d.estimate_minutes.flatten().map(Some),
            energy_level: d.energy_level.map(Some),
            priority: d.priority.map(Some),
            section_id: d.section_id.clone().flatten().map(Some),
            ..TaskChange::default()
        };
        let title = crate::capture::words_into(&title, &mut change, &self.clock.now);
        let subtasks = self
            .subtasks
            .iter()
            .map(|f| f.read(cx).value(cx).trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        Some(TaskEdit::CreateFull {
            title,
            place: d.bucket_id.clone(),
            change,
            tag_ids: self.tags.clone(),
            subtasks,
        })
    }

    /// Create (and close), or Create more (keep the destination, empty the rest).
    pub fn submit(&mut self, more: bool, window: &mut Window, cx: &mut Context<Self>) {
        let Some(edit) = self.create_edit(cx) else {
            return;
        };
        let on = self.on_edit.clone();
        window.defer(cx, move |w, cx| on(edit, w, cx));
        if !more {
            self.close(window, cx);
            return;
        }
        let keep = self.draft.bucket_id.clone();
        self.draft = Task {
            id: DRAFT.into(),
            bucket_id: keep,
            assignee_id: Some(self.snapshot.user_id.clone()),
            ..Task::default()
        };
        self.tags.clear();
        self.subtasks.clear();
        self.title.update(cx, |f, cx| f.set_value("", window, cx));
        self.description
            .update(cx, |f, cx| f.set_value("", window, cx));
        focus_field(&self.title, window, cx);
        cx.notify();
    }

    /// A pill per date or repeat the title's words name (NT-28); its × gives the words back.
    fn word_pills(&self, cx: &mut Context<Self>) -> Option<AnyElement> {
        let text = self.title_text(cx);
        let parsed = parse_capture(&text, &self.clock.now, &CaptureParseOptions::default());
        let pills: Vec<AnyElement> = parsed
            .parts
            .iter()
            .enumerate()
            .filter_map(|(i, p)| {
                let words = text.get(p.span.0..p.span.1)?.to_string();
                let (me, span) = (cx.entity().downgrade(), p.span);
                let remove = move |w: &mut Window, cx: &mut App| {
                    me.update(cx, |q, cx| q.remove_words(span, w, cx)).ok();
                };
                Some(crate::capture::pill(i, &words, remove, cx))
            })
            .collect();
        (!pills.is_empty()).then(|| {
            text::font(
                div(),
                Family::Sans,
                Token::TextXs,
                Token::FontWeightRegular,
                cx,
            )
            .flex()
            .flex_wrap()
            .gap(sp(1.5))
            .children(pills)
            .into_any_element()
        })
    }

    fn remove_words(&mut self, span: (usize, usize), window: &mut Window, cx: &mut Context<Self>) {
        let next = remove_span(&self.title_text(cx), span);
        self.title.update(cx, |f, cx| f.set_value(next, window, cx));
        focus_field(&self.title, window, cx);
        cx.notify();
    }

    fn add_subtask(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let n = self.subtasks.len();
        let field = cx.new(|cx| {
            TextField::single_line(
                SharedString::from(format!("quick-add-subtask-{n}")),
                window,
                cx,
            )
            .variant(FieldVariant::Bare)
            .focus_ring(false)
            .text_size(Token::TextSm)
            .placeholder("Subtask")
        });
        self.subs
            .push(cx.subscribe_in(&field, window, Self::on_field));
        focus_field(&field, window, cx);
        self.subtasks.push(field);
        cx.notify();
    }

    /// Which of the dialog's text fields has the keyboard.
    fn typing(&self, window: &Window, cx: &App) -> Option<usize> {
        if self.title.read(cx).focus_handle(cx).is_focused(window)
            || self
                .description
                .read(cx)
                .focus_handle(cx)
                .is_focused(window)
        {
            return Some(usize::MAX);
        }
        self.subtasks
            .iter()
            .position(|f| f.read(cx).focus_handle(cx).is_focused(window))
    }

    /// ⏎ creates, ⌘⏎ creates more, ⇧⏎ is a new line; ⏎ on a subtask starts the next one.
    fn on_key(&mut self, e: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        let k = &e.keystroke;
        if k.key != "enter" || k.modifiers.shift || k.modifiers.alt || k.modifiers.control {
            return;
        }
        let Some(at) = self.typing(window, cx) else {
            return;
        };
        cx.stop_propagation();
        if k.modifiers.platform {
            self.submit(true, window, cx);
            return;
        }
        if at != usize::MAX {
            let empty = self.subtasks[at].read(cx).value(cx).trim().is_empty();
            if empty {
                focus_field(&self.title, window, cx);
            } else if at + 1 == self.subtasks.len() {
                self.add_subtask(window, cx);
            } else {
                focus_field(&self.subtasks[at + 1], window, cx);
            }
            return;
        }
        self.submit(false, window, cx);
    }

    fn header(&self, cx: &mut Context<Self>) -> AnyElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let snap = self.snapshot.clone();
        let inbox = snap
            .buckets
            .iter()
            .find(|b| b.id == self.draft.bucket_id)
            .is_none_or(|b| b.is_system);
        let place_name = if inbox {
            "Inbox".to_string()
        } else {
            snap.buckets
                .iter()
                .find(|b| b.id == self.draft.bucket_id)
                .map(|b| b.name.clone())
                .unwrap_or_default()
        };
        let kind = DropdownMenu::new(
            "quick-add-type",
            Button::new("quick-add-type-trigger", "Task")
                .variant(ButtonVariant::Ghost)
                .size(ButtonSize::Sm)
                .leading(IconName::CheckSquare)
                .trailing(IconName::ChevronDown)
                .name("Capture type: Task"),
            |_, _| {
                MenuModel::new(vec![
                    MenuItem::radio("capture-type-task", "Task", true).icon(IconName::CheckSquare)
                ])
            },
        );
        let me = cx.entity().downgrade();
        let on = Self::draft_on(cx);
        let mut dest = Button::new("quick-add-destination-trigger", place_name.clone())
            .variant(ButtonVariant::Ghost)
            .size(ButtonSize::Sm)
            .trailing(IconName::ChevronDown)
            .name(format!("Destination: {place_name}"));
        if inbox {
            dest = dest.leading(IconName::Inbox);
        }
        let destination = DropdownMenu::new("quick-add-destination", dest, move |_, cx| {
            let draft = me
                .upgrade()
                .map(|q| q.read(cx).draft.clone())
                .unwrap_or_default();
            project_menu(&draft, &snap, &on).width(px(224.)) // design-literal: min-w-56
        });
        div()
            .flex()
            .min_w_0()
            .items_center()
            .gap(sp(1.))
            .px(sp(2.))
            .pt(sp(2.))
            .child(kind)
            .child(div().text_color(muted).child(text::Label::new("·")))
            .child(destination)
            .into_any_element()
    }

    fn pills(&self, cx: &mut Context<Self>) -> AnyElement {
        let d = &self.draft;
        let me_id = self.snapshot.user_id.clone();
        let on = Self::draft_on(cx);
        let weak: WeakEntity<Self> = cx.entity().downgrade();
        let read = move |cx: &App| {
            weak.upgrade()
                .map(|q| q.read(cx).draft.clone())
                .unwrap_or_default()
        };
        let snap = self.snapshot.clone();
        let clock = self.clock.clone();

        // Assign: you by default, on the active fill with your face.
        let who = d.assignee_id.clone();
        let assign_value = who.as_deref().map(|uid| {
            if uid == me_id {
                "You".to_string()
            } else {
                self.people
                    .get(uid)
                    .cloned()
                    .unwrap_or_else(|| "Someone".into())
            }
        });
        let mut assign = PickerPill::menu(
            "quick-add-assign",
            "Assign",
            assign_value.map(SharedString::from),
            {
                let (read, snap, on) = (read.clone(), snap.clone(), on.clone());
                move |_, cx| {
                    let t = read(cx);
                    let w = px(224.); // design-literal: min-w-56
                    crate::pickers::assignee_menu(&t, &snap, &on).width(w)
                }
            },
        );
        match who.as_deref() {
            Some(uid) => {
                let name = self.people.get(uid).cloned().unwrap_or_default();
                assign = assign.lead(
                    AssigneeAvatar::new("quick-add-assign-face")
                        .size(AssigneeSize::Icon)
                        .person(uid.to_string(), name, None),
                );
            }
            None => assign = assign.icon(IconName::User),
        }

        let due = PickerPill::popover(
            "quick-add-due",
            "Due",
            due_label(d, &self.clock).map(SharedString::from),
            {
                let (read, clock, on) = (read.clone(), clock.clone(), on.clone());
                move |_, cx| {
                    let t = read(cx);
                    due_panel(&t, &clock, &on, cx)
                }
            },
        )
        .icon(IconName::CalendarDays);

        let names: Vec<String> = self
            .tags
            .iter()
            .filter_map(|id| {
                snap.tags
                    .iter()
                    .find(|t| t.id == *id)
                    .map(|t| t.name.clone())
            })
            .collect();
        let tag_value = (!names.is_empty()).then(|| {
            let mut v = names.iter().take(2).cloned().collect::<Vec<_>>().join(", ");
            if names.len() > 2 {
                v.push_str(&format!(" +{}", names.len() - 2));
            }
            SharedString::from(v)
        });
        let tags = PickerPill::menu("quick-add-tags", "Tags", tag_value, {
            let (snap, on, weak) = (snap.clone(), on.clone(), cx.entity().downgrade());
            move |_, cx| {
                let chosen = weak
                    .upgrade()
                    .map(|q| q.read(cx).tags.clone())
                    .unwrap_or_default();
                let items: Vec<MenuItem> = snap
                    .tags
                    .iter()
                    .filter(|t| t.deleted_at.is_none())
                    .map(|t| {
                        let (on, id) = (on.clone(), t.id.clone());
                        MenuItem::checkbox(
                            format!("tag-{}", t.id),
                            t.name.clone(),
                            chosen.contains(&t.id),
                        )
                        .keep_open()
                        .on_select(move |w, cx| {
                            on(
                                TaskEdit::ToggleTag {
                                    id: DRAFT.into(),
                                    tag_id: id.clone(),
                                },
                                w,
                                cx,
                            )
                        })
                    })
                    .collect();
                if items.is_empty() {
                    MenuModel::new(vec![MenuItem::action(
                        "tags-none",
                        "Type # in the title to make a tag.",
                    )
                    .disabled(true)])
                } else {
                    MenuModel::new(items).width(px(192.)) // design-literal: min-w-48
                }
            }
        })
        .icon(IconName::Hash);

        let priority = PickerPill::menu(
            "quick-add-priority",
            "Priority",
            priority_label(d.priority).map(SharedString::from),
            {
                let (read, on) = (read.clone(), on.clone());
                move |_, cx| priority_menu(&read(cx), &on)
            },
        )
        .lead(PriorityIcon::new(priority_bars(d.priority)));

        // More: the rest of the task's fields, each the detail pane's picker.
        let more = PickerPill::menu("quick-add-more", "More", None, {
            let (read, clock, on) = (read.clone(), clock.clone(), on.clone());
            move |_, cx| {
                let t = read(cx);
                MenuModel::new(vec![
                    MenuItem::submenu(
                        "more-scheduled",
                        "Scheduled",
                        schedule_menu(&t, &clock, &on).into_items(),
                    )
                    .icon(IconName::CalendarDays),
                    MenuItem::submenu(
                        "more-estimate",
                        "Estimate",
                        estimate_menu(&t, &clock, &on).into_items(),
                    ),
                    MenuItem::submenu("more-energy", "Energy", energy_menu(&t, &on).into_items()),
                ])
            }
        })
        .icon(IconName::Ellipsis);

        div()
            .flex()
            .flex_wrap()
            .items_center()
            .gap(sp(1.5))
            .child(assign)
            .child(due)
            .child(tags)
            .child(priority)
            .child(more)
            .into_any_element()
    }

    fn subtask_rows(&self, cx: &mut Context<Self>) -> AnyElement {
        let muted = theme::color(cx, Token::MutedForeground);
        if self.subtasks.is_empty() {
            let me = cx.entity().downgrade();
            return div()
                .flex()
                .ml(-sp(2.5))
                .child(
                    Button::new("quick-add-subtasks", "Add subtasks")
                        .variant(ButtonVariant::Ghost)
                        .size(ButtonSize::Sm)
                        .leading(IconName::Plus)
                        .quiet(true)
                        .on_click(move |w, cx| {
                            me.update(cx, |q, cx| q.add_subtask(w, cx)).ok();
                        }),
                )
                .into_any_element();
        }
        div()
            .flex()
            .flex_col()
            .children(self.subtasks.iter().map(|f| {
                div()
                    .flex()
                    .items_center()
                    .gap(sp(2.))
                    .h(theme::px(cx, Token::CtrlHSm))
                    .child(Icon::new(IconName::Circle).size(IconSize::Sm).color(muted))
                    .child(div().flex_1().min_w_0().child(f.clone()))
            }))
            .into_any_element()
    }

    fn footer(&self, cx: &mut Context<Self>) -> AnyElement {
        let can = !self.title_text(cx).is_empty();
        let (more, create) = (cx.entity().downgrade(), cx.entity().downgrade());
        text::font(
            div(),
            Family::Sans,
            Token::TextXs,
            Token::FontWeightRegular,
            cx,
        )
        .flex()
        .items_center()
        .gap(sp(3.))
        .border_t_1()
        .border_color(theme::color(cx, Token::Border))
        .px(sp(4.))
        .py(sp(2.))
        .text_color(theme::color(cx, Token::MutedForeground))
        .child(div().flex_1().min_w_0())
        .child(
            Button::new("quick-add-create-more", "Create more")
                .variant(ButtonVariant::Ghost)
                .size(ButtonSize::Sm)
                .kbd("⌘⏎")
                .disabled(!can)
                .on_click(move |w, cx| {
                    more.update(cx, |q, cx| q.submit(true, w, cx)).ok();
                }),
        )
        .child(
            Button::new("quick-add-create", "Create")
                .size(ButtonSize::Sm)
                .kbd("⏎")
                .disabled(!can)
                .on_click(move |w, cx| {
                    create.update(cx, |q, cx| q.submit(false, w, cx)).ok();
                }),
        )
        .into_any_element()
    }
}

impl Render for QuickAdd {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let header = self.header(cx);
        let pills = self.pills(cx);
        let subtasks = self.subtask_rows(cx);
        let footer = self.footer(cx);
        let words = self.word_pills(cx);
        findable(div().id("quick-add-body"))
            .track_focus(&self.focus)
            .flex()
            .flex_col()
            .capture_key_down(cx.listener(Self::on_key))
            .child(header)
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(sp(1.))
                    .px(sp(4.))
                    .pt(sp(1.))
                    .child(
                        div()
                            .min_h(theme::px(cx, Token::CtrlHLg))
                            .py(sp(2.))
                            .child(self.title.clone()),
                    )
                    .children(words)
                    .child(div().py(sp(1.)).child(self.description.clone()))
                    .child(subtasks)
                    .child(div().pt(sp(1.)).pb(sp(3.)).child(pills)),
            )
            .child(footer)
    }
}

//! What the List knows beyond the snapshot (NV-10): the workspace's people (avatars, initials and
//! the Inbox's "from Ana"), Display's completed tasks shown or not, and the Inbox's note. Apart
//! from the host in `list.rs` to keep it under 32 KB.

use std::collections::HashMap;
use std::rc::Rc;

use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Context, SharedString, Window};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

use super::TaskList;

/// The Inbox's note under the header (`inbox-view.tsx`).
pub const INBOX_NOTE: &str =
    "Only you see your Inbox. File a task into a project or assign it, and it moves.";

/// Where "+ Add section" asks for a new section's name.
pub type OnAddSection = Rc<dyn Fn(&mut Window, &mut App)>;

/// A name's first word ("Ana Kowalska" → "Ana").
pub(super) fn first_name(name: &str) -> Option<String> {
    name.split_whitespace().next().map(str::to_string)
}

/// A date field as seconds (a timestamp, or a bare day at its start).
fn seconds(s: Option<&str>) -> Option<i64> {
    let s = s?;
    if let Ok(t) = s.parse::<jiff::Timestamp>() {
        return Some(t.as_second());
    }
    let d: jiff::civil::Date = s.get(..10)?.parse().ok()?;
    d.at(0, 0, 0, 0)
        .to_zoned_datetime(jiff::tz::TimeZone::UTC)
        .ok()
        .map(|z| z.timestamp().as_second())
}

/// My tasks' own order (`orderMyTasks`): by the row's date (earliest first, none last), then
/// priority (high to none); a task waiting on someone sinks to the end. Stable.
pub(super) fn order_my_tasks(
    tasks: &mut [moduo_contracts::model::Task],
    waiting: &dyn Fn(&str) -> bool,
) {
    use moduo_contracts::vocab::PriorityLevel;
    let at = |t: &moduo_contracts::model::Task| {
        let s = seconds(t.scheduled_at.as_deref());
        let d = seconds(t.due_date.as_deref());
        match (s, d) {
            (Some(s), Some(d)) => Some(if d / 86_400 < s / 86_400 { d } else { s }),
            (s, d) => s.or(d),
        }
        .unwrap_or(i64::MAX)
    };
    let rank = |t: &moduo_contracts::model::Task| match t.priority {
        Some(PriorityLevel::High) => 0,
        Some(PriorityLevel::Medium) => 1,
        Some(PriorityLevel::Low) => 2,
        None => 3,
    };
    tasks.sort_by_key(|t| (waiting(&t.id), at(t), rank(t)));
}

impl TaskList {
    /// The workspace's people: user id and display name (`listMembers`' `profiles(display_name)`).
    /// The workspace's people the list was given (user id, name), for the Board's cards.
    pub fn people(&self) -> Vec<(String, String)> {
        self.people
            .iter()
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect()
    }

    pub fn set_people(&mut self, people: Vec<(String, String)>, cx: &mut Context<Self>) {
        let next: HashMap<String, String> = people.into_iter().collect();
        if next == self.people {
            return;
        }
        self.people = next;
        self.rebuild();
        cx.notify();
    }

    /// Where "+ Add section" goes (the project's section field).
    pub fn on_add_section(&mut self, f: impl Fn(&mut Window, &mut App) + 'static) {
        self.on_add_section = Some(Rc::new(f));
    }

    pub(super) fn add_section(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(f) = self.on_add_section.clone() {
            window.defer(cx, move |w, cx| f(w, cx));
        }
    }

    /// "N completed · Show" / "Hide": lists what Display hides, until the place changes.
    pub(super) fn toggle_done_shown(&mut self, cx: &mut Context<Self>) {
        self.done_shown = !self.done_shown;
        self.rebuild();
        cx.notify();
    }

    /// The pointer entered or left a row: its Focus mark shows while it is there.
    pub(super) fn hover_row(&mut self, id: String, over: bool, cx: &mut Context<Self>) {
        let next = if over {
            Some(id)
        } else if self.hovered.as_deref() == Some(id.as_str()) {
            None
        } else {
            return;
        };
        if next != self.hovered {
            self.hovered = next;
            cx.notify();
        }
    }

    /// A row's chevron: its subtasks in or out.
    pub(super) fn toggle_expand(&mut self, id: String, cx: &mut Context<Self>) {
        if !self.expanded.remove(&id) {
            self.expanded.insert(id);
        }
        self.relayout();
        cx.notify();
    }

    pub(super) fn lines_ctx(&self, cx: &mut Context<Self>) -> super::lines::LinesCtx {
        let hues = self
            .snapshot
            .buckets
            .iter()
            .map(|b| {
                let c = moduo_tasks_core::sidebar::bucket_dot_color(b.color.as_deref());
                (b.id.clone(), crate::rail::label_hue(c))
            })
            .collect();
        super::lines::LinesCtx {
            this: cx.entity().downgrade(),
            rects: self.rects.clone(),
            by: self.effective_group_by(),
            statuses: self.statuses.clone(),
            hues: Rc::new(hues),
            can_edit: self.can_edit,
            subs: Rc::new(self.group_subs.clone()),
            upcoming: self.place == "upcoming",
        }
    }

    pub(super) fn row_ctx(
        &self,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> crate::row::RowCtx {
        let ch = text::ch_px(window, Family::Sans, Token::TextXs, cx);
        let (expander, queuer) = (cx.entity().downgrade(), self.on_toggle_queue.clone());
        crate::row::RowCtx {
            expand_slot: !self.children.values().all(|k| k.is_empty()),
            // The widest label plus the clock's room (`CELL_EXTRA_CH`), and the cell's px-1 twice.
            date_px: if self.date_chars > 0 {
                ((self.date_chars + 3) as f32 * ch).max(0.)
            } else {
                0.
            },
            can_edit: self.can_edit,
            on_expand: Some(Rc::new(move |id, _, cx| {
                expander.update(cx, |l, cx| l.toggle_expand(id, cx)).ok();
            })),
            on_queue: queuer.map(|q| q as crate::row::OnRowPress),
            selected: Rc::new(
                self.selected()
                    .into_iter()
                    .chain(self.cursor.clone())
                    .map(SharedString::from)
                    .collect(),
            ),
            hovered: self.hovered.clone().map(SharedString::from),
            on_status_menu: self.can_edit.then(|| {
                let me = cx.entity().downgrade();
                Rc::new(move |id: String, _: &mut Window, cx: &mut App| {
                    me.update(cx, |l, cx| l.open_picker_on(super::Picker::Status, id, cx))
                        .ok();
                }) as crate::row::OnRowPress
            }),
            on_date: self.can_edit.then(|| {
                let me = cx.entity().downgrade();
                Rc::new(move |id: String, _: &mut Window, cx: &mut App| {
                    me.update(cx, |l, cx| l.open_picker_on(super::Picker::Due, id, cx))
                        .ok();
                }) as crate::row::OnRowPress
            }),
            anchor: self.picker_anchor(cx),
        }
    }

    /// The quiet note under the header (the Inbox's).
    pub(super) fn note(&self, cx: &App) -> Option<AnyElement> {
        (self.place == "inbox").then(|| {
            text::font(
                findable(
                    div()
                        .id("list-note")
                        .aria_label(SharedString::from(INBOX_NOTE)),
                )
                .flex_none()
                .px(sp(2.5))
                .pb(sp(1.5)),
                Family::Sans,
                Token::TextXs,
                Token::FontWeightRegular,
                cx,
            )
            .text_color(theme::color(cx, Token::MutedForeground))
            .child(INBOX_NOTE)
            .into_any_element()
        })
    }
}

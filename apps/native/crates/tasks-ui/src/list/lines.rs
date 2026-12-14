//! The List's lines that aren't task rows (`task-list-parts.tsx` :78-260, `task-meta.tsx`
//! `CompletedLine`; old `list_lines.rs`): a group's header with its mark and "+", the gap that
//! ends a group, the "Backlog · n" line, a project's "+ Add section" and the one
//! "N completed · Show" at the end. What each says and does is read here; the drawing draws it.
//!
//! The trap: Upcoming's "+" adds only in its days; Earlier offers "Move all…" instead, Later
//! nothing.

use std::collections::HashMap;
use std::rc::Rc;

use moduo_tasks_core::statuses::status_group_of;
use moduo_tasks_core::GroupBy;
use moduo_tokens::Token;
use moduo_ui::icon::{icon_in, IconSize};
use moduo_ui::primitives::{
    nav_row_dot, Button, ButtonSize, ButtonVariant, GroupHeader, IconButton, IconButtonSize,
    StatusIcon,
};
use moduo_ui::rune::{self, El};
use moduo_ui::{sp, theme, IconName};

use super::draw::{lo, named, status_glyph, xs};
use super::{ListState, MOVE_ALL_ANCHOR};
use crate::facts::Glyph;
use crate::host::TasksHost;
use crate::layout::Item;
use crate::ui::{Ctx, TasksUi};

/// The mark before a group's name.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HeaderMark {
    /// Grouped by status: the status's glyph.
    Status(Glyph),
    /// Grouped by project: the project's dot (the drawing reads its hue from the bucket).
    Dot(String),
}

/// What a group header offers at its end.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HeaderAction {
    None,
    /// "+": a new task in this group (`label` is the button's accessible name).
    Add {
        label: String,
    },
    /// Upcoming's Earlier: "Move all…" over `count` tasks.
    MoveAll {
        count: usize,
    },
}

impl ListState {
    pub fn header_mark(&self, key: &str) -> Option<HeaderMark> {
        match self.effective_group_by() {
            GroupBy::Status => {
                let cat = status_group_of(key, &self.statuses)?.category;
                Some(HeaderMark::Status(Glyph::of(cat)))
            }
            GroupBy::Bucket => Some(HeaderMark::Dot(key.to_string())),
            _ => None,
        }
    }

    /// A group's quiet line after its name (Upcoming's days, All's areas).
    pub fn header_sub(&self, key: &str) -> Option<&str> {
        self.group_subs.get(key).map(String::as_str)
    }

    /// Upcoming's day line carries its own count; elsewhere the header shows it.
    pub fn header_shows_count(&self, key: &str) -> bool {
        !(self.place == "upcoming" && self.group_subs.contains_key(key))
    }

    pub fn header_action(&self, key: &str, count: usize, label: &str, ctx: &Ctx) -> HeaderAction {
        let upcoming = self.place == "upcoming";
        if !*ctx.can_edit {
            return HeaderAction::None;
        }
        if upcoming && key == "earlier" {
            return HeaderAction::MoveAll { count };
        }
        if upcoming && key == "later" {
            return HeaderAction::None;
        }
        HeaderAction::Add {
            label: format!("Add a task to {label}"),
        }
    }
}

/// "N completed · Show" (or "· Hide"), and its accessible name ("N completed, show").
pub fn completed_words(count: usize, shown: bool) -> (String, String) {
    let words = format!("{count} completed");
    let (verb, word) = if shown {
        ("hide", "Hide")
    } else {
        ("show", "Show")
    };
    (format!("{words} · {word}"), format!("{words}, {verb}"))
}

/// What a group header shows beyond its item: its mark, quiet line, whether it counts, its action.
#[derive(Clone, Debug)]
pub struct HeaderLook {
    pub mark: Option<HeaderMark>,
    pub sub: Option<String>,
    pub count: bool,
    pub action: HeaderAction,
}

/// What the List's non-task lines read, worked out with the rows (`ListState::index_rows`).
#[derive(Clone, Default)]
pub struct LinesCx {
    pub headers: Rc<HashMap<String, HeaderLook>>,
    /// A project's dot hue, by bucket id.
    pub hues: Rc<HashMap<String, moduo_ui::primitives::AvatarHue>>,
}

impl LinesCx {
    /// The lines' context the List keeps with its rows.
    pub fn of(t: &TasksUi) -> Self {
        t.list.lines.clone()
    }

    /// Worked out from the rows just laid out (headers) and the projects (hues).
    pub(super) fn build(l: &ListState, ctx: &Ctx) -> Self {
        let headers = l
            .items()
            .iter()
            .filter_map(|i| match i {
                Item::Header {
                    key, label, count, ..
                } => Some((
                    key.clone(),
                    HeaderLook {
                        mark: l.header_mark(key),
                        sub: l.header_sub(key).map(str::to_string),
                        count: l.header_shows_count(key),
                        action: l.header_action(key, *count, label, ctx),
                    },
                )),
                _ => None,
            })
            .collect();
        let hues = ctx
            .snapshot
            .buckets
            .iter()
            .map(|b| {
                let c = moduo_tasks_core::sidebar::bucket_dot_color(b.color.as_deref());
                (b.id.clone(), crate::rail::model::label_hue(c))
            })
            .collect();
        LinesCx {
            headers: Rc::new(headers),
            hues: Rc::new(hues),
        }
    }
}

/// A quiet line (`row-h-sm`, `text-xs`, muted), keyed `<id>-line`.
fn quiet_line(id: &str) -> El {
    rune::row()
        .key(format!("{id}-line"))
        .items_center()
        .gap(sp(2.))
        .min_h(theme::px(Token::RowHSm))
        .px(sp(2.5))
}

/// The line for an item that isn't a task row (`None` for a task row).
pub fn line_view<S: TasksHost>(t: &TasksUi, item: &Item) -> El {
    line::<S>(item, &LinesCx::of(t)).unwrap_or_else(rune::el)
}

/// [`line_view`] from the context the List worked out.
pub fn line<S: TasksHost>(item: &Item, cx: &LinesCx) -> Option<El> {
    match item {
        Item::Task { .. } => None,
        Item::Header {
            key,
            label,
            count,
            folded,
        } => {
            let look = cx.headers.get(key);
            let k = key.clone();
            let mut header = GroupHeader::<S>::new(format!("group-{key}"), label.clone())
                .collapsed(*folded)
                .on_toggle(lo::<S>(move |t| t.list.toggle_fold(&k, &t.ctx, &mut t.out)));
            let shows_count = look.is_none_or(|l| l.count);
            if let Some(sub) = look.and_then(|l| l.sub.clone()) {
                header = header.subtitle(sub);
            }
            if shows_count {
                header = header.count(count.to_string());
            }
            match look.and_then(|l| l.mark.clone()) {
                Some(HeaderMark::Status(g)) => {
                    header = header.leading(
                        rune::row().key(format!("group-{key}-mark")).child(
                            StatusIcon::new(status_glyph(g))
                                .color(theme::c(Token::MutedForeground))
                                .build(),
                        ),
                    );
                }
                Some(HeaderMark::Dot(b)) => {
                    if let Some(h) = cx.hues.get(&b) {
                        header = header.leading(nav_row_dot(*h));
                    }
                }
                None => {}
            }
            match look.map(|l| l.action.clone()) {
                Some(HeaderAction::Add { label }) => {
                    header = header.persistent_actions(
                        IconButton::new(IconName::Plus, label)
                            .key(format!("group-{key}-add"))
                            .size(IconButtonSize::Sm)
                            .on_press(lo::<S>(|t| t.list.open_capture(&t.ctx, &mut t.out)))
                            .build(),
                    );
                }
                Some(HeaderAction::MoveAll { count }) => {
                    header = header.persistent_actions(
                        rune::row().key(MOVE_ALL_ANCHOR).child(
                            Button::new("Move all…")
                                .key("group-earlier-move-all")
                                .name(super::move_all_name(count))
                                .variant(ButtonVariant::Ghost)
                                .size(ButtonSize::Sm)
                                .quiet(true)
                                .trailing(IconName::ChevronDown)
                                .on_press(|s: &mut S| s.tasks().list.menus.move_all.toggle())
                                .build(),
                        ),
                    );
                }
                _ => {}
            }
            Some(header.build())
        }
        Item::Backlog { key, count, shown } => {
            Some(crate::states::backlog_line::<S>(key, *count, *shown))
        }
        Item::End { key } => Some(rune::el().key(format!("e:{key}")).h(sp(1.))),
        Item::AddSection => Some(
            quiet_line("list-add-section").child(
                named("list-add-section", "Add section")
                    .gap(sp(1.5))
                    .on_press(lo::<S>(|t| t.list.add_section(&t.ctx, &mut t.out)))
                    .child(icon_in(
                        IconName::Plus,
                        IconSize::Xs,
                        Token::MutedForeground,
                    ))
                    .child(xs("Add section", Token::MutedForeground)),
            ),
        ),
        Item::Completed { count, shown } => {
            let (words, label) = completed_words(*count, *shown);
            Some(
                quiet_line("list-completed")
                    .child(icon_in(
                        IconName::ListChecks,
                        IconSize::Xs,
                        Token::MutedForeground,
                    ))
                    .child(
                        named("list-completed", label)
                            .on_press(lo::<S>(|t| t.list.toggle_done_shown(&t.ctx)))
                            .child(xs(words, Token::MutedForeground)),
                    ),
            )
        }
    }
}

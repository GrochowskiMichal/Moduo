//! The pane's feed (`task-feed.tsx`, NT-26): the trail and the comments in one list with All ·
//! Comments, runs of changes folded between comments, and a composer that posts, edits and deletes
//! the person's own comments. No @mention menu, no reactions (shown neither), on purpose.
//!
//! The trap: deleted comments and other people's edits arrive live, so the thread is read again
//! when the store's comment count for this task changes, never on a timer.

use std::collections::HashSet;

use jiff::tz::TimeZone;
use moduo_contracts::model::Task;
use moduo_tasks_core::activity::{activity_actor_name, activity_line};
use moduo_tasks_core::feed::{
    build_task_feed, fold_label, merged_line, shape_feed, ActivityEntry, Comment, FeedItem, FeedRow,
};
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, SharedString, Window};
use moduo_ui::primitives::{DropdownMenu, MenuItem, MenuModel};
use moduo_ui::space::sp;
use moduo_ui::theme;

/// A task's trail and comments, as read.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct FeedData {
    pub activity: Vec<ActivityEntry>,
    pub comments: Vec<Comment>,
}

/// Why the pane asks for its thread.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FeedReason {
    /// The pane opened on the task.
    Opened,
    /// The store saw a comment of this task change.
    Changed,
}

/// What a press in the feed asks the pane for.
pub enum FeedPress {
    Open(String),
    Filter(bool),
    Edit(String),
    Delete(String),
}

pub type OnFeedPress = std::rc::Rc<dyn Fn(FeedPress, &mut Window, &mut App)>;

fn labelled(
    id: String,
    label: String,
) -> impl IntoElement + ParentElement + Styled + StatefulInteractiveElement {
    findable(
        div()
            .id(SharedString::from(id))
            .aria_label(SharedString::from(label)),
    )
}

#[allow(clippy::too_many_arguments)]
pub fn feed_view(
    t: &Task,
    me: &str,
    data: Option<&FeedData>,
    comments_only: bool,
    opened: &HashSet<String>,
    tz: &TimeZone,
    on: OnFeedPress,
    cx: &App,
) -> AnyElement {
    let muted = theme::color(cx, Token::MutedForeground);
    let (activity, comments) =
        data.map_or((&[][..], &[][..]), |d| (&d.activity[..], &d.comments[..]));
    let creator = (!t.creator_unknown && !t.creator_id.is_empty()).then_some(t.creator_id.as_str());
    let items = build_task_feed(&t.id, &t.created_at, creator, activity, comments);
    let rows = shape_feed(&items, comments_only, opened);
    let filter = |id: &str, label: &str, value: bool| {
        let on = on.clone();
        labelled(id.into(), label.into())
            .text_color(if value == comments_only {
                theme::color(cx, Token::Foreground)
            } else {
                muted
            })
            .child(label.to_string())
            .on_click(move |_, w, cx| on(FeedPress::Filter(value), w, cx))
    };
    let header = div()
        .flex()
        .items_center()
        .gap(sp(2.))
        .child(filter("feed-filter-all", "All", false))
        .child(filter("feed-filter-comments", "Comments", true));
    let mut list = div().flex().flex_col().gap(sp(1.));
    let mut first_fold = true;
    for row in rows {
        list = match row {
            FeedRow::Line(item) => {
                let (id, text) = match &item {
                    FeedItem::Created { id, actor_id, .. } => {
                        let who = if actor_id.as_deref() == Some(me) {
                            "You"
                        } else {
                            "Someone"
                        };
                        (id.clone(), format!("{who} created this"))
                    }
                    FeedItem::Activity(e) => (
                        e.id.clone(),
                        format!(
                            "{} {}",
                            activity_actor_name(
                                e.actor_type,
                                e.actor_id.as_deref(),
                                e.actor_label.as_deref(),
                                Some(me)
                            ),
                            activity_line(&e.op, &e.payload, tz)
                        ),
                    ),
                    FeedItem::Comment(c) => (c.id.clone(), c.body.clone()),
                };
                list.child(
                    labelled(format!("feed-line-{id}"), text.clone())
                        .text_color(muted)
                        .child(text),
                )
            }
            FeedRow::Merged { id, entries } => {
                let who = entries.first().map_or("Someone".to_string(), |e| {
                    activity_actor_name(
                        e.actor_type,
                        e.actor_id.as_deref(),
                        e.actor_label.as_deref(),
                        Some(me),
                    )
                });
                let text = format!("{who} {}", merged_line(&entries));
                list.child(
                    labelled(format!("feed-line-{id}"), text.clone())
                        .text_color(muted)
                        .child(text),
                )
            }
            FeedRow::Fold { id, count } => {
                let el_id = if first_fold {
                    "feed-fold".to_string()
                } else {
                    format!("feed-{id}")
                };
                first_fold = false;
                let on = on.clone();
                let label = fold_label(count);
                list.child(
                    labelled(el_id, label.clone())
                        .text_color(muted)
                        .child(label)
                        .on_click(move |_, w, cx| on(FeedPress::Open(id.clone()), w, cx)),
                )
            }
            FeedRow::Comment(c) => {
                let mine = c.author_id.as_deref() == Some(me);
                let who = if mine {
                    "You".to_string()
                } else {
                    c.author_label.clone().unwrap_or_else(|| "Someone".into())
                };
                let mut row = div()
                    .flex()
                    .flex_col()
                    .gap(sp(0.5))
                    .child(div().text_color(muted).child(who))
                    .child(
                        labelled(format!("comment-{}", c.id), c.body.clone()).child(c.body.clone()),
                    );
                if mine {
                    let (id, on) = (c.id.clone(), on.clone());
                    row = row.child(DropdownMenu::new(
                        format!("comment-{}-dropdown", c.id),
                        labelled(format!("comment-{}-menu", c.id), "Comment actions".into())
                            .text_color(muted)
                            .child("…"),
                        move |_, _| {
                            let (e, d, on1, on2) = (id.clone(), id.clone(), on.clone(), on.clone());
                            MenuModel::new(vec![
                                MenuItem::action(format!("comment-{id}-edit"), "Edit")
                                    .on_select(move |w, cx| on1(FeedPress::Edit(e.clone()), w, cx)),
                                MenuItem::action(format!("comment-{id}-delete"), "Delete")
                                    .destructive()
                                    .on_select(move |w, cx| {
                                        on2(FeedPress::Delete(d.clone()), w, cx)
                                    }),
                            ])
                        },
                    ));
                }
                list.child(row)
            }
        };
    }
    div()
        .flex()
        .flex_col()
        .gap(sp(2.))
        .child(header)
        .child(list)
        .into_any_element()
}

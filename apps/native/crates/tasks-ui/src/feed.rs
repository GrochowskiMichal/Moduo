//! The pane's feed (`task-feed.tsx`, NT-26): the trail and the comments in one list with All ·
//! Comments (Comments first, as React opens it), runs of changes folded between comments, comment
//! cards with their reactions (read, not yet given: NV-12 is looks only), and a composer pinned
//! under the pane that posts, edits and deletes the person's own comments. No @mention search.
//!
//! The trap: deleted comments and other people's edits arrive live, so the thread is read again
//! when the store's comment count for this task changes, never on a timer.

use std::collections::HashSet;

use jiff::tz::TimeZone;
use moduo_contracts::model::Task;
use moduo_tasks_core::activity::{activity_actor_name, activity_line};
use moduo_tasks_core::feed::{
    build_task_feed, fold_label, merged_line, shape_feed, ActivityEntry, Comment,
    FeedItem as FeedItem2, FeedRow,
};
use moduo_tasks_store::store::Snapshot;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, SharedString, Window};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::primitives::{
    chip_surface, AssigneeAvatar, AssigneeSize, ChipShape, ChipSize, DropdownMenu, FeedCard,
    FeedItem, MenuItem, MenuModel, SegmentedControl, SegmentedSize,
};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

use crate::rich_text::{self, CommentPiece};
use crate::words::{format_feed_time, Clock};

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

/// One reaction as read (`comment_reactions`): the comment, the emoji, who.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Reaction {
    pub comment_id: String,
    pub emoji: String,
    pub user_id: String,
}

/// What the feed reads beyond its thread.
pub struct FeedContext<'a> {
    pub me: &'a str,
    pub clock: &'a Clock,
    pub snapshot: &'a Snapshot,
    pub reactions: &'a [Reaction],
    /// The workspace's people (id → name), for the authors.
    pub people: &'a std::collections::HashMap<String, String>,
}

/// A comment's text (`CommentBody`): as written, references as chips (a task you can see by its
/// title, anything else "Private item").
fn comment_body(id: &str, body: &str, s: &Snapshot, cx: &App) -> AnyElement {
    let pieces = rich_text::comment_pieces(body);
    // Words alone wrap as one text, exactly where the web wraps them.
    if pieces.iter().all(|p| matches!(p, CommentPiece::Text(_))) {
        return labelled(format!("comment-{id}"), body.to_string())
            .child(body.to_string())
            .into_any_element();
    }
    let mut row = rich_text::flow();
    for p in pieces {
        row = match p {
            CommentPiece::Text(t) => {
                // Line breaks as written (`whitespace-pre-wrap`).
                let mut first = true;
                let mut r = row;
                for line in t.split('\n') {
                    if !first {
                        r = r.child(div().w_full());
                    }
                    first = false;
                    r = rich_text::words(r, line, |d| d);
                }
                r
            }
            CommentPiece::Ref { kind, id } => {
                let title = (kind == "task")
                    .then(|| s.tasks.iter().find(|t| t.id == id))
                    .flatten()
                    .map(|t| t.title.clone());
                match title {
                    Some(title) => row.child(rich_text::reference_chip(
                        Icon::new(IconName::Circle)
                            .size(IconSize::Xs)
                            .color(theme::color(cx, Token::MutedForeground))
                            .into_any_element(),
                        title,
                        cx,
                    )),
                    None => row.child(rich_text::private_chip(cx)),
                }
            }
        };
    }
    labelled(format!("comment-{id}"), body.to_string())
        .child(row)
        .into_any_element()
}

/// The chips under a comment: each emoji, its count, yours on the active fill.
fn reactions_row(comment_id: &str, ctx: &FeedContext, cx: &App) -> Option<AnyElement> {
    let mut keys: Vec<(String, usize, bool)> = Vec::new();
    for r in ctx.reactions.iter().filter(|r| r.comment_id == comment_id) {
        match keys.iter_mut().find(|k| k.0 == r.emoji) {
            Some(k) => {
                k.1 += 1;
                k.2 |= r.user_id == ctx.me;
            }
            None => keys.push((r.emoji.clone(), 1, r.user_id == ctx.me)),
        }
    }
    if keys.is_empty() {
        return None;
    }
    Some(
        div()
            .flex()
            .flex_wrap()
            .items_center()
            .gap(sp(1.))
            .mt(sp(1.))
            .children(keys.into_iter().enumerate().map(|(i, (emoji, n, mine))| {
                // `Reactions`: the emoji at the text's size, its count; yours medium on the
                // active fill, others' muted.
                let chip = chip_surface(
                    labelled(
                        format!("comment-{comment_id}-reaction-{i}"),
                        format!("{emoji} {n}"),
                    ),
                    ChipSize::Xs,
                    ChipShape::Full,
                    mine,
                    cx,
                )
                .when(!mine, |el| {
                    el.text_color(theme::color(cx, Token::MutedForeground))
                })
                .when(mine, |el| {
                    el.font_weight(moduo_ui::gpui::FontWeight::MEDIUM)
                });
                text::tabular(chip)
                    .child(
                        text::font(
                            div().line_height(theme::px(cx, Token::TextBase)),
                            Family::Sans,
                            Token::TextBase,
                            Token::FontWeightRegular,
                            cx,
                        )
                        .child(emoji),
                    )
                    .child(n.to_string())
            }))
            .into_any_element(),
    )
}

pub fn feed_view(
    t: &Task,
    data: Option<&FeedData>,
    comments_only: bool,
    opened: &HashSet<String>,
    ctx: &FeedContext,
    on: OnFeedPress,
    cx: &App,
) -> AnyElement {
    let me = ctx.me;
    let tz: &TimeZone = ctx.clock.now.time_zone();
    let muted = theme::color(cx, Token::MutedForeground);
    let (activity, comments) =
        data.map_or((&[][..], &[][..]), |d| (&d.activity[..], &d.comments[..]));
    let creator = (!t.creator_unknown && !t.creator_id.is_empty()).then_some(t.creator_id.as_str());
    let items = build_task_feed(&t.id, &t.created_at, creator, activity, comments);
    let rows = shape_feed(&items, comments_only, opened);
    let header = text::font(
        div()
            .flex()
            .items_center()
            .justify_between()
            .gap(sp(2.))
            .min_h(theme::px(cx, Token::CtrlHSm))
            .text_color(theme::color(cx, Token::Foreground)),
        Family::Sans,
        Token::TextSm,
        Token::FontWeightMedium,
        cx,
    )
    .child("Activity")
    .child({
        let on = on.clone();
        SegmentedControl::new(
            "feed-filter",
            if comments_only { "comments" } else { "all" },
        )
        .size(SegmentedSize::Xs)
        .item("all", "All")
        .item("comments", "Comments")
        .on_change(move |v, w, cx| on(FeedPress::Filter(v == "comments"), w, cx))
    });
    let line = |id: String, who: String, text: String| {
        labelled(format!("feed-line-{id}"), format!("{who} {text}")).child(FeedItem::new(who, text))
    };
    let empty = rows.is_empty();
    let mut list = div().flex().flex_col().gap(sp(2.5)).child(header);
    let mut first_fold = true;
    for row in rows {
        list = match row {
            FeedRow::Line(item) => {
                let (id, who, text) = match &item {
                    FeedItem2::Created { id, actor_id, .. } => {
                        let who = if actor_id.as_deref() == Some(me) {
                            "You"
                        } else {
                            "Someone"
                        };
                        (id.clone(), who.to_string(), "created this".to_string())
                    }
                    FeedItem2::Activity(e) => (
                        e.id.clone(),
                        activity_actor_name(
                            e.actor_type,
                            e.actor_id.as_deref(),
                            e.actor_label.as_deref(),
                            Some(me),
                        ),
                        activity_line(&e.op, &e.payload, tz),
                    ),
                    FeedItem2::Comment(c) => (c.id.clone(), String::new(), c.body.clone()),
                };
                list.child(line(id, who, text))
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
                list.child(line(id, who, merged_line(&entries)))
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
                    text::font(
                        labelled(el_id, label.clone()),
                        Family::Sans,
                        Token::TextXs,
                        Token::FontWeightRegular,
                        cx,
                    )
                    .text_color(muted)
                    .child(label)
                    .on_click(move |_, w, cx| on(FeedPress::Open(id.clone()), w, cx)),
                )
            }
            FeedRow::Comment(c) => {
                let mine = c.author_id.as_deref() == Some(me);
                let name = c
                    .author_id
                    .as_ref()
                    .and_then(|a| ctx.people.get(a))
                    .filter(|n| !n.is_empty())
                    .cloned()
                    .or_else(|| c.author_label.clone())
                    .unwrap_or_default();
                let who = if mine {
                    "You".to_string()
                } else if name.is_empty() {
                    "Someone".to_string()
                } else {
                    name.clone()
                };
                let mut avatar =
                    AssigneeAvatar::new(format!("comment-{}-face", c.id)).size(AssigneeSize::Icon);
                avatar = match c.author_id.clone() {
                    Some(uid) if !name.is_empty() => avatar.person(uid, name, None),
                    _ => avatar.unknown(),
                };
                let mut card = FeedCard::new(who, comment_body(&c.id, &c.body, ctx.snapshot, cx))
                    .avatar(avatar)
                    .time(format_feed_time(&c.created_at, ctx.clock));
                if let Some(r) = reactions_row(&c.id, ctx, cx) {
                    card = card.footer(r);
                }
                let mut row = div().group("comment-card").relative().child(card);
                if mine {
                    let (id, on) = (c.id.clone(), on.clone());
                    row = row.child(
                        div()
                            .absolute()
                            .top(sp(2.))
                            .right(sp(2.))
                            .child(DropdownMenu::new(
                                format!("comment-{}-dropdown", c.id),
                                // Faded until the card is hovered, so the line never jumps.
                                labelled(
                                    format!("comment-{}-menu", c.id),
                                    "Comment actions".into(),
                                )
                                .size(theme::px(cx, Token::CtrlHSm))
                                .flex()
                                .items_center()
                                .justify_center()
                                .opacity(0.)
                                .group_hover("comment-card", |s| s.opacity(1.))
                                .child(
                                    Icon::new(IconName::Ellipsis)
                                        .size(IconSize::Sm)
                                        .color(muted),
                                ),
                                move |_, _| {
                                    let (e, d, on1, on2) =
                                        (id.clone(), id.clone(), on.clone(), on.clone());
                                    MenuModel::new(vec![
                                        MenuItem::action(format!("comment-{id}-edit"), "Edit")
                                            .on_select(move |w, cx| {
                                                on1(FeedPress::Edit(e.clone()), w, cx)
                                            }),
                                        MenuItem::action(format!("comment-{id}-delete"), "Delete")
                                            .destructive()
                                            .on_select(move |w, cx| {
                                                on2(FeedPress::Delete(d.clone()), w, cx)
                                            }),
                                    ])
                                },
                            )),
                    );
                }
                list.child(row)
            }
        };
    }
    if comments_only && empty {
        list = list.child(
            text::font(
                div().text_color(muted),
                Family::Sans,
                Token::TextXs,
                Token::FontWeightRegular,
                cx,
            )
            .child("No comments yet."),
        );
    }
    list.into_any_element()
}

//! The pane's feed (`task-feed.tsx`, NT-26): the trail and the comments in one list with All ·
//! Comments (Comments first, as React opens it), runs of changes folded between comments, comment
//! cards with their reactions (read, not yet given: NV-12 is looks only), and a composer pinned
//! under the pane that posts, edits and deletes the person's own comments. No @mention search.
//!
//! The trap: deleted comments and other people's edits arrive live, so the thread is read again
//! when the store's comment count for this task changes, never on a timer (old `feed.rs`).

use moduo_contracts::model::Task;
use moduo_tasks_core::activity::{activity_actor_name, activity_line};
use moduo_tasks_core::feed::{
    build_task_feed, fold_label, merged_line, shape_feed, ActivityEntry, Comment, FeedItem, FeedRow,
};
use moduo_tasks_store::store::Snapshot;
use moduo_ui::rune::TextEdit;

use super::rich_text::{comment_pieces, CommentPiece};
use super::DetailState;
use crate::choices::{Choice, Choices};
use crate::edit::TaskEdit;
use crate::intent::TasksIntent;
use crate::ui::{Ctx, Out};
use crate::words::format_feed_time;

/// The element key the composer takes focus by.
pub const COMPOSER_KEY: &str = "detail/composer";

/// A task's trail and comments, as read.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct FeedData {
    pub activity: Vec<ActivityEntry>,
    pub comments: Vec<Comment>,
}

/// One reaction as read (`comment_reactions`): the comment, the emoji, who.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Reaction {
    pub comment_id: String,
    pub emoji: String,
    pub user_id: String,
}

/// A piece of a comment's text: words as written, or a reference as a chip.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum BodyPiece {
    Text(String),
    /// A task you can see, by its title.
    Chip(String),
    /// Anything else: "Private item".
    Private,
}

/// A reaction chip under a comment: the emoji, its count, whether one is yours.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ReactionChip {
    pub id: String,
    pub label: String,
    pub emoji: String,
    pub count: usize,
    pub mine: bool,
}

/// One row of the feed as drawn.
#[derive(Clone, Debug, PartialEq)]
pub enum FeedLine {
    /// A change or a merged run: "Ola changed the title". Its id is `feed-line-<id>`.
    Line {
        id: String,
        who: String,
        text: String,
    },
    /// "Show 4 earlier changes": the first fold is `feed-fold`, others `feed-<id>`.
    Fold {
        el_id: String,
        id: String,
        label: String,
    },
    Comment(CommentCard),
}

/// A comment card.
#[derive(Clone, Debug, PartialEq)]
pub struct CommentCard {
    pub id: String,
    /// "You", their name, or "Someone".
    pub who: String,
    /// The author for the face: id and name, None for an unknown face.
    pub face: Option<(String, String)>,
    pub time: String,
    pub body: String,
    pub pieces: Vec<BodyPiece>,
    pub reactions: Vec<ReactionChip>,
    /// Mine: its ⋯ offers Edit and Delete.
    pub mine: bool,
}

/// A comment's text in pieces (`CommentBody`).
pub fn body_pieces(body: &str, s: &Snapshot) -> Vec<BodyPiece> {
    comment_pieces(body)
        .into_iter()
        .map(|p| match p {
            CommentPiece::Text(t) => BodyPiece::Text(t),
            CommentPiece::Ref { kind, id } => (kind == "task")
                .then(|| s.tasks.iter().find(|t| t.id == id))
                .flatten()
                .map_or(BodyPiece::Private, |t| BodyPiece::Chip(t.title.clone())),
        })
        .collect()
}

/// The chips under a comment: each emoji once, its count, yours marked.
pub fn reaction_chips(comment_id: &str, reactions: &[Reaction], me: &str) -> Vec<ReactionChip> {
    let mut keys: Vec<(String, usize, bool)> = Vec::new();
    for r in reactions.iter().filter(|r| r.comment_id == comment_id) {
        match keys.iter_mut().find(|k| k.0 == r.emoji) {
            Some(k) => {
                k.1 += 1;
                k.2 |= r.user_id == me;
            }
            None => keys.push((r.emoji.clone(), 1, r.user_id == me)),
        }
    }
    keys.into_iter()
        .enumerate()
        .map(|(i, (emoji, count, mine))| ReactionChip {
            id: format!("comment-{comment_id}-reaction-{i}"),
            label: format!("{emoji} {count}"),
            emoji,
            count,
            mine,
        })
        .collect()
}

/// The feed's rows for a task: `comments_only` (the Comments tab), `opened` folds.
pub fn feed_lines(
    t: &Task,
    data: Option<&FeedData>,
    comments_only: bool,
    opened: &std::collections::HashSet<String>,
    reactions: &[Reaction],
    ctx: &Ctx,
) -> Vec<FeedLine> {
    let me = ctx.snapshot.user_id.as_str();
    let tz = ctx.clock.now.time_zone();
    let (activity, comments) =
        data.map_or((&[][..], &[][..]), |d| (&d.activity[..], &d.comments[..]));
    let creator = (!t.creator_unknown && !t.creator_id.is_empty()).then_some(t.creator_id.as_str());
    let items = build_task_feed(&t.id, &t.created_at, creator, activity, comments);
    let mut first_fold = true;
    let actor = |e: &ActivityEntry| {
        activity_actor_name(
            e.actor_type,
            e.actor_id.as_deref(),
            e.actor_label.as_deref(),
            Some(me),
        )
    };
    shape_feed(&items, comments_only, opened)
        .into_iter()
        .map(|row| match row {
            FeedRow::Line(item) => {
                let (id, who, text) = match &item {
                    FeedItem::Created { id, actor_id, .. } => (
                        id.clone(),
                        if actor_id.as_deref() == Some(me) {
                            "You"
                        } else {
                            "Someone"
                        }
                        .to_string(),
                        "created this".to_string(),
                    ),
                    FeedItem::Activity(e) => {
                        (e.id.clone(), actor(e), activity_line(&e.op, &e.payload, tz))
                    }
                    FeedItem::Comment(c) => (c.id.clone(), String::new(), c.body.clone()),
                };
                FeedLine::Line { id, who, text }
            }
            FeedRow::Merged { id, entries } => FeedLine::Line {
                id,
                who: entries.first().map_or("Someone".to_string(), actor),
                text: merged_line(&entries),
            },
            FeedRow::Fold { id, count } => {
                let el_id = if first_fold {
                    "feed-fold".to_string()
                } else {
                    format!("feed-{id}")
                };
                first_fold = false;
                FeedLine::Fold {
                    el_id,
                    id,
                    label: fold_label(count),
                }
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
                let face = c
                    .author_id
                    .clone()
                    .filter(|_| !name.is_empty())
                    .map(|uid| (uid, name.clone()));
                FeedLine::Comment(CommentCard {
                    who,
                    face,
                    time: format_feed_time(&c.created_at, &ctx.clock),
                    pieces: body_pieces(&c.body, &ctx.snapshot),
                    reactions: reaction_chips(&c.id, reactions, me),
                    body: c.body,
                    mine,
                    id: c.id,
                })
            }
        })
        .collect()
}

/// My comment's ⋯: Edit, Delete.
pub fn comment_menu(id: &str) -> Choices {
    let (e, d) = (id.to_string(), id.to_string());
    Choices::new(vec![
        Choice::action(format!("comment-{id}-edit"), "Edit")
            .ui(move |t| t.detail.edit_comment(&e, &t.ctx, &mut t.out)),
        Choice::action(format!("comment-{id}-delete"), "Delete")
            .destructive()
            .out(TasksIntent::Edit(TaskEdit::DeleteComment { comment_id: d })),
    ])
}

impl DetailState {
    /// The feed's rows for the open task.
    pub fn feed_lines(&self, ctx: &Ctx) -> Vec<FeedLine> {
        let Some(t) = self.task_id.as_deref().and_then(|id| ctx.task(id)) else {
            return Vec::new();
        };
        let data = self
            .feed
            .as_ref()
            .filter(|(id, _)| *id == t.id)
            .map(|(_, d)| d);
        feed_lines(
            t,
            data,
            !self.feed_all,
            &self.feed_opened,
            &self.reactions,
            ctx,
        )
    }

    /// "No comments yet." under an empty Comments tab.
    pub fn feed_empty_words(&self, ctx: &Ctx) -> Option<&'static str> {
        (!self.feed_all && self.feed_lines(ctx).is_empty()).then_some("No comments yet.")
    }

    /// All · Comments.
    pub fn set_feed_all(&mut self, all: bool) {
        self.feed_all = all;
    }

    /// A fold pressed: its run shows.
    pub fn open_fold(&mut self, id: &str) {
        self.feed_opened.insert(id.to_string());
    }

    /// The composer's text, posted (or saved over the comment it edits); the box empties.
    pub fn post_comment(&mut self, ctx: &Ctx, out: &mut Out) {
        let body = self.composer.text.trim().to_string();
        self.composer = TextEdit::new("");
        let editing = self.editing_comment.take();
        let Some(id) = self.task_id.clone() else {
            return;
        };
        if body.is_empty() || !*ctx.can_edit {
            return;
        }
        out.push(TasksIntent::Edit(match editing {
            Some(comment_id) => TaskEdit::EditComment { comment_id, body },
            None => TaskEdit::PostComment { id, body },
        }));
    }

    /// `canPost`: send waits, dimmed, for something to send.
    pub fn can_post(&self) -> bool {
        !self.composer.text.trim().is_empty()
    }

    /// The composer's @: an "@" after a space, the box focused.
    pub fn mention(&mut self, out: &mut Out) {
        let v = self.composer.text.clone();
        let at = if v.is_empty() || v.ends_with(' ') {
            "@"
        } else {
            " @"
        };
        self.composer = TextEdit::new(format!("{v}{at}"));
        self.composer.set_caret(self.composer.text.len());
        out.focus(COMPOSER_KEY);
    }

    /// Edit on my comment: its words in the composer, which now saves over it.
    pub fn edit_comment(&mut self, comment_id: &str, _ctx: &Ctx, out: &mut Out) {
        let body = self.feed.as_ref().and_then(|(_, d)| {
            d.comments
                .iter()
                .find(|c| c.id == comment_id)
                .map(|c| c.body.clone())
        });
        if let Some(body) = body {
            self.composer = TextEdit::new(body);
            self.composer.set_caret(self.composer.text.len());
            self.editing_comment = Some(comment_id.to_string());
            out.focus(COMPOSER_KEY);
        }
    }
}

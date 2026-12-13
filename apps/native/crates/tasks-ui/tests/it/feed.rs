//! The detail pane's feed and composer (old `tests/feed.rs`).

use crate::detail_support;

use detail_support::*;
use moduo_tasks_core::feed::Comment;
use moduo_tasks_ui::detail::feed::FeedLine;
use moduo_tasks_ui::detail::{FeedData, Reaction};
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::Reply;
use moduo_ui::rune::TextEdit;

fn comment(id: &str, author: &str, body: &str) -> Comment {
    Comment {
        id: id.into(),
        body: body.into(),
        author_id: Some(author.into()),
        author_label: None,
        created_at: utc(2026, 10, 8, 9),
        edited_at: None,
        deleted_at: None,
    }
}

fn mounted() -> moduo_tasks_ui::TasksUi {
    let mut t = mount(snapshot(vec![task(1), task(2)]));
    open(&mut t, "t1");
    t.take_intents();
    t
}

#[test]
fn an_empty_comments_tab_says_so() {
    let mut t = mounted();
    t.reply(Reply::Feed {
        task_id: "t1".into(),
        data: FeedData::default(),
    });
    assert_eq!(t.detail.feed_empty_words(&t.ctx), Some("No comments yet."));
}

#[test]
fn comments_show_as_cards_with_reactions() {
    let mut t = mounted();
    t.reply(Reply::Feed {
        task_id: "t1".into(),
        data: FeedData {
            activity: vec![],
            comments: vec![comment("c1", "u1", "Looks good")],
        },
    });
    t.reply(Reply::Reactions {
        task_id: "t1".into(),
        reactions: vec![
            Reaction {
                comment_id: "c1".into(),
                emoji: "👍".into(),
                user_id: "u1".into(),
            },
            Reaction {
                comment_id: "c1".into(),
                emoji: "👍".into(),
                user_id: "u2".into(),
            },
        ],
    });
    let lines = t.detail.feed_lines(&t.ctx);
    let card = lines
        .iter()
        .find_map(|l| match l {
            FeedLine::Comment(c) => Some(c),
            _ => None,
        })
        .expect("a card");
    assert!(card.mine);
    assert_eq!(card.body, "Looks good");
    assert_eq!(card.reactions.len(), 1);
    assert_eq!(card.reactions[0].count, 2);
    assert!(card.reactions[0].mine);
}

#[test]
fn another_tasks_feed_is_ignored() {
    let mut t = mounted();
    t.reply(Reply::Feed {
        task_id: "t2".into(),
        data: FeedData {
            activity: vec![],
            comments: vec![comment("c1", "u1", "Elsewhere")],
        },
    });
    assert!(t.detail.feed_lines(&t.ctx).is_empty());
}

#[test]
fn posting_sends_the_comment_and_empties_the_box() {
    let mut t = mounted();
    assert!(!t.detail.can_post());
    t.detail.composer = TextEdit::new("  Ship it  ");
    assert!(t.detail.can_post());
    t.act(|t| t.detail.post_comment(&t.ctx, &mut t.out));
    let e = edits(&mut t);
    assert!(
        matches!(e.as_slice(), [TaskEdit::PostComment { id, body }] if id == "t1" && body == "Ship it"),
        "{e:?}"
    );
    assert!(!t.detail.can_post());
}

#[test]
fn editing_a_comment_saves_over_it() {
    let mut t = mounted();
    t.reply(Reply::Feed {
        task_id: "t1".into(),
        data: FeedData {
            activity: vec![],
            comments: vec![comment("c1", "u1", "Draft")],
        },
    });
    t.act(|t| t.detail.edit_comment("c1", &t.ctx, &mut t.out));
    assert_eq!(t.detail.composer.text, "Draft");
    t.detail.composer = TextEdit::new("Final");
    t.act(|t| t.detail.post_comment(&t.ctx, &mut t.out));
    let e = edits(&mut t);
    assert!(
        matches!(e.as_slice(), [TaskEdit::EditComment { comment_id, body }] if comment_id == "c1" && body == "Final"),
        "{e:?}"
    );
}

#[test]
fn mention_adds_an_at() {
    let mut t = mounted();
    t.detail.composer = TextEdit::new("hi");
    t.act(|t| t.detail.mention(&mut t.out));
    assert_eq!(t.detail.composer.text, "hi @");
}

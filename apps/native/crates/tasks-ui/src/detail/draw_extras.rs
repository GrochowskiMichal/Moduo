//! Waiting, Blocked by, Blocks and Linked (old `relations.rs` `Render for RelationsPanel`), and
//! the Repeat row's value with its editor (old `repeat_editor.rs` `Render`, `detail_extras.rs`
//! `repeat_value`).

use moduo_ui::primitives::{Button, ButtonSize, ButtonVariant, CollectionHeader, IconButton};
use moduo_ui::rune::{self, El};
use moduo_ui::text::{font, Family};
use moduo_ui::{sp, theme, IconName, Token};

use super::draw_menu::TextBox;
use super::relations::{RelationLine, WAITING_KEY};
use super::repeat::{presets, FREQUENCIES, MOVE_QUESTION};
use crate::host::{on, on_tx, TasksHost};
use crate::intent::MoveScope;
use crate::ui::TasksUi;
use moduo_tasks_core::repeat::RepeatFrequency;

fn words(s: impl Into<String>, color: Token) -> El {
    rune::text(s.into())
        .font(font(
            Family::Sans,
            Token::TextBase,
            Token::FontWeightRegular,
        ))
        .color(theme::c(color))
}

fn button<S: TasksHost>(
    key: &str,
    label: impl Into<String>,
    f: impl Fn(&mut TasksUi) + 'static,
) -> El {
    Button::new(label)
        .key(key)
        .variant(ButtonVariant::Outline)
        .size(ButtonSize::Sm)
        .on_press_tx(on_tx::<S>(f))
        .build()
}

/// A heading's add button: its key, its label and what it does.
type AddButton<'a> = (&'a str, &'a str, Box<dyn Fn(&mut TasksUi)>);

fn heading<S: TasksHost>(text: &str, count: usize, add: Option<AddButton<'_>>) -> El {
    let mut h = CollectionHeader::new(text);
    if count > 0 {
        h = h.count(count.to_string());
    }
    if let Some((key, label, f)) = add {
        h = h.action(
            IconButton::new(IconName::Plus, label)
                .key(key)
                .on_press_tx(on_tx::<S>(f))
                .build(),
        );
    }
    let mut el = rune::row().child(h.build().grow(1.0));
    if count > 0 {
        el = el.mb(sp(1.));
    }
    el
}

fn line<S: TasksHost>(l: &RelationLine, editable: bool) -> El {
    let mut row = rune::row()
        .items_center()
        .gap(sp(2.))
        .min_h(theme::px(Token::RowH))
        .px(sp(1.))
        .child(
            rune::row()
                .key(l.id.clone())
                .label(l.text.clone())
                .grow(1.0)
                .shrink()
                .min_w(0.0)
                .child(words(l.text.clone(), Token::Foreground).truncate()),
        );
    if let (Some(intent), true) = (l.remove.clone(), editable) {
        row = row.child(
            IconButton::new(IconName::X, format!("Remove {}", l.text))
                .key(format!("{}-remove", l.id))
                .on_press(on::<S>(move |t| {
                    t.detail
                        .relations
                        .remove(intent.clone(), &t.ctx, &mut t.out)
                }))
                .build(),
        );
    }
    row
}

/// Draws `RelationsFacts` (old `relations.rs` `Render for RelationsPanel`).
pub fn relations_view<S: TasksHost>(t: &TasksUi) -> El {
    let r = &t.detail.relations;
    if r.task_id.is_empty() {
        return rune::el();
    }
    let f = r.facts(&t.ctx);
    let editable = *t.ctx.can_edit;
    let plus = |key: &'static str, label: &'static str, g: fn(&mut TasksUi)| {
        editable.then(|| (key, label, Box::new(g) as Box<dyn Fn(&mut TasksUi)>))
    };
    let mut root = rune::col().key("detail-relations").gap(sp(3.));
    if f.waiting_shown {
        let mut w = rune::col().child(heading::<S>(
            "Waiting on",
            f.waiting.len(),
            plus("relations-waiting-add", "Add waiting", |t| {
                t.detail.relations.start_waiting(&mut t.out)
            }),
        ));
        for l in &f.waiting {
            w = w.child(line::<S>(l, editable));
        }
        if let Some(edit) = &r.adding {
            w = w.child(
                TextBox::<S>::new(WAITING_KEY)
                    .placeholder("Waiting on…")
                    .on_submit(|t| t.detail.relations.commit_waiting(&t.ctx, &mut t.out))
                    .on_cancel(|t| t.detail.relations.cancel_waiting())
                    .build(
                        edit,
                        |s: &mut S| {
                            s.tasks()
                                .detail
                                .relations
                                .adding
                                .get_or_insert_with(Default::default)
                        },
                        false,
                    ),
            );
        }
        root = root.child(w);
    }
    let mut blocked = rune::col().child(heading::<S>(
        "Blocked by",
        f.blocked_by.len(),
        plus("relations-blocker-add", "Add blocker", |t| {
            t.detail.relations.toggle_picking()
        }),
    ));
    for l in &f.blocked_by {
        blocked = blocked.child(line::<S>(l, editable));
    }
    for (id, title) in &f.blocker_picks {
        let pick = id.clone();
        blocked = blocked.child(button::<S>(
            &format!("relations-blocker-pick-{id}"),
            title.clone(),
            move |t| {
                t.detail
                    .relations
                    .pick_blocker(pick.clone(), &t.ctx, &mut t.out)
            },
        ));
    }
    if let Some(err) = &r.error {
        blocked = blocked.child(
            words(err.clone(), Token::Destructive)
                .wrap()
                .key("relations-error")
                .label(err.clone()),
        );
    }
    root = root.child(blocked);
    if !f.blocks.is_empty() {
        let mut b = rune::col().child(heading::<S>("Blocks", f.blocks.len(), None));
        for l in &f.blocks {
            b = b.child(line::<S>(l, editable));
        }
        root = root.child(b);
    }
    let mut linked = rune::col().child(heading::<S>(
        "Linked",
        f.linked.len(),
        plus("relations-link-add", "Link a task", |t| {
            t.detail.relations.toggle_link_picking()
        }),
    ));
    for l in &f.linked {
        linked = linked.child(line::<S>(l, editable));
    }
    for (id, title) in &f.link_picks {
        let pick = id.clone();
        linked = linked.child(button::<S>(
            &format!("relations-link-pick-{id}"),
            title.clone(),
            move |t| {
                t.detail
                    .relations
                    .drop_task(pick.clone(), &t.ctx, &mut t.out)
            },
        ));
    }
    root.child(linked)
}

/// Draws the Repeat row's value and `RepeatState` under it (old `repeat_editor.rs` `Render`, `detail_extras.rs` `repeat_value`).
pub fn repeat_editor_view<S: TasksHost>(t: &TasksUi) -> El {
    let Some(shown) = t.detail.top(&t.ctx).and_then(|f| f.repeat) else {
        return rune::el();
    };
    let editable = *t.ctx.can_edit;
    let mut col = rune::col().w_full();
    if !editable {
        return col.child(words(shown, Token::Foreground));
    }
    col = col.child(
        Button::new(format!("Repeat: {shown}"))
            .key("detail-repeat")
            .variant(ButtonVariant::Ghost)
            .size(ButtonSize::Sm)
            .on_press(on::<S>(|t| t.detail.open_repeat(&t.ctx)))
            .build(),
    );
    let Some(r) = t
        .detail
        .repeat
        .as_ref()
        .filter(|r| Some(&r.task_id) == t.detail.task_id.as_ref())
    else {
        return col;
    };
    let mut row_presets = rune::row().key("repeat-presets").flex_wrap().gap(sp(1.));
    for (id, label, preset) in presets() {
        row_presets = row_presets.child(button::<S>(&id, label, move |t| {
            if let Some(r) = t.detail.repeat.as_mut() {
                r.preset(preset, &t.ctx, &mut t.out);
            }
        }));
    }
    row_presets = row_presets.child(button::<S>("repeat-none", "Don’t repeat", |t| {
        if let Some(r) = t.detail.repeat.as_mut() {
            r.none(&t.ctx, &mut t.out);
        }
    }));
    let mut freqs = rune::row().gap(sp(1.));
    for (f, id, word) in FREQUENCIES {
        freqs = freqs.child(button::<S>(
            &format!("repeat-custom-{id}"),
            word,
            move |t| {
                if let Some(r) = t.detail.repeat.as_mut() {
                    r.frequency(f, &t.ctx);
                }
            },
        ));
    }
    let interval = TextBox::<S>::new("repeat-interval")
        .on_submit(|t| {
            if let Some(r) = t.detail.repeat.as_mut() {
                r.interval_changed();
            }
        })
        .on_blur(|t| {
            if let Some(r) = t.detail.repeat.as_mut() {
                r.interval_changed();
            }
        })
        .build(
            &r.interval,
            |s: &mut S| {
                let d = &mut s.tasks().detail;
                match &mut d.repeat {
                    Some(r) => &mut r.interval,
                    None => &mut d.spare_edit,
                }
            },
            false,
        );
    let mut custom = rune::col()
        .key("repeat-custom")
        .gap(sp(1.))
        .child(freqs)
        .child(
            rune::row()
                .items_center()
                .gap(sp(1.))
                .child(words("Every", Token::Foreground))
                .child(rune::row().w(sp(12.)).child(interval)),
        );
    if r.spec.frequency == RepeatFrequency::Weekly {
        let mut days = rune::row().gap(sp(1.));
        for (id, word, d) in r.days() {
            days = days.child(button::<S>(&id, word, move |t| {
                if let Some(r) = t.detail.repeat.as_mut() {
                    r.toggle_day(d);
                }
            }));
        }
        custom = custom.child(days);
    }
    custom = custom.child(button::<S>("repeat-custom-save", "Save", |t| {
        if let Some(r) = t.detail.repeat.as_mut() {
            r.save(&t.ctx, &mut t.out);
        }
    }));
    let history = rune::col().key("repeat-history").gap(sp(0.5)).children(
        r.history_lines(&t.ctx)
            .into_iter()
            .enumerate()
            .map(|(i, l)| {
                words(l.clone(), Token::MutedForeground)
                    .key(format!("repeat-history-{i}"))
                    .label(l)
            }),
    );
    let mut editor = rune::col()
        .key("repeat-editor")
        .gap(sp(3.))
        .pt(sp(2.))
        .child(row_presets)
        .child(custom)
        .child(history);
    if r.moving.is_some() {
        let answer = |scope: MoveScope| {
            move |t: &mut TasksUi| {
                if let Some(r) = t.detail.repeat.as_mut() {
                    r.answer_move(scope, &t.ctx, &mut t.out);
                }
            }
        };
        editor = editor.child(
            rune::col()
                .key("repeat-move")
                .gap(sp(1.))
                .child(words(MOVE_QUESTION, Token::Foreground).wrap())
                .child(button::<S>(
                    "repeat-move-this",
                    "This one",
                    answer(MoveScope::ThisOne),
                ))
                .child(button::<S>(
                    "repeat-move-series",
                    "All occurrences",
                    answer(MoveScope::Series),
                )),
        );
    }
    col.child(editor)
}

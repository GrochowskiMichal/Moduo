//! The Focus screen's drawing (old `focus_view.rs` `impl Render`, `header`, `offer`, `empty`;
//! `focus_up_next.rs`): the header over a `max-w-2xl` column holding the Now card (or the offer)
//! and Up next, or the empty state. The screen holds the keyboard: its keys arrive through
//! `on_key(FOCUS_SCOPES)`, plus ⌥⇧↑/↓, which moves the selected Up next row.

use std::cell::Cell;
use std::rc::Rc;

use moduo_contracts::model::Task;
use moduo_tokens::Token;
use moduo_ui::primitives::{
    Button, ButtonVariant, DropdownMenu, EmptyState, IconButton, IconButtonSize, MenuState,
    MetaCount, Overlays,
};
use moduo_ui::rune::{self, El, Key, KeyEvent, ScrollSpec, Tx};
use moduo_ui::text::{self, Family};
use moduo_ui::{sp, style, theme, IconName};

use super::card::{project_name, title_of};
use super::hand_off_dialog;
use super::now_view::{dot, now_card_view, xs};
use super::up_next::{up_next_label, up_next_rows, UpNextRow, LAST_ONE};
use super::{options_menu, NOTHING_LINED_UP, PLAN_YOUR_DAY, SCREEN_KEY, START_FROM_TODAY};
use crate::capture::menu_of::menu_of;
use crate::host::{on, on_key, on_tx, TasksHost};
use crate::keys::FOCUS_SCOPES;
use crate::ui::TasksUi;
use crate::words::format_duration;

fn sm(words: impl Into<String>, ink: Token) -> El {
    text::styled(words, text::body(Token::TextSm), ink)
}

fn options_lens<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut s.tasks().focus.options_menu
}

/// The screen's keys: ⌥⇧↑ / ⌥⇧↓ move the selected Up next row (React's row keys), the rest go
/// through the Focus scope.
fn screen_keys<S: TasksHost>() -> impl Fn(&mut S, &KeyEvent, &mut Tx) -> bool + 'static {
    let scoped = on_key::<S>(FOCUS_SCOPES);
    let (up, moved) = (Rc::new(Cell::new(false)), Rc::new(Cell::new(false)));
    let (u, m) = (up.clone(), moved.clone());
    let mv = on::<S>(move |t| m.set(t.focus.move_selected(u.get(), &t.ctx, &mut t.out)));
    move |s: &mut S, ev: &KeyEvent, tx: &mut Tx| {
        let arrow = matches!(ev.key, Key::Up | Key::Down);
        if arrow && ev.mods.alt && ev.mods.shift && !ev.mods.cmd && !ev.mods.ctrl {
            up.set(ev.key == Key::Up);
            moved.set(false);
            mv(s);
            return moved.get();
        }
        scoped(s, ev, tx)
    }
}

/// The Focus screen (`focus/screen`): the header, then the Now card (or the offer) over Up next,
/// or the empty state, in a centred `max-w-2xl` column. The hand-off dialog, when open, goes into
/// `ov`.
pub fn focus_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    let f = &t.focus;
    let body = match f.now() {
        None => empty_view::<S>(t),
        Some(now) => {
            let card = match f.between.as_ref() {
                Some(offer) => offer_view::<S>(t, offer),
                None => now_card_view::<S>(t, now),
            };
            rune::col()
                .w_full()
                .gap(sp(5.))
                .child(card)
                .child(up_next_view::<S>(t))
        }
    };
    hand_off_dialog::<S>(t, ov);
    let column = rune::col()
        .key("focus-column")
        .w_full()
        .max_w(sp(168.)) // design-literal: max-w-2xl
        .gap(sp(5.))
        .pb(sp(6.))
        .child(body);
    let scroll = rune::col()
        .key("focus-scroll")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .scroll(ScrollSpec::default())
        .child(rune::col().w_full().items_center().child(column));
    rune::col()
        .key(SCREEN_KEY)
        .label("Focus")
        .w_full()
        .h_full()
        .min_h(0.0)
        .focusable(true)
        .no_focus_ring()
        .on_key(screen_keys::<S>())
        .on_press_tx(on_tx::<S>(|t| t.focus.take_keys(&mut t.out)))
        .child(header_view::<S>(t, ov))
        .child(scroll)
}

/// The header: "Focus" (display, text-lg) and its ⋯ (`options_menu`).
pub fn header_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    let trigger = IconButton::new(IconName::Ellipsis, "Focus options")
        .key("focus-options")
        .size(IconButtonSize::Sm)
        .build();
    let options = DropdownMenu::new(
        "focus-options-menu",
        trigger,
        menu_of::<S>(options_menu()),
        &t.focus.options_menu,
        options_lens::<S>,
    )
    .build(ov);
    rune::row()
        .key("focus-header")
        .w_full()
        .items_center()
        .gap(sp(2.))
        .h(sp(7.))
        .mb(sp(3.))
        .child(
            rune::el()
                .key("focus-title")
                .label("Focus")
                .grow(1.0)
                .min_w(0.0)
                .child(
                    text::styled(
                        "Focus",
                        text::font(Family::Display, Token::TextLg, Token::FontWeightRegular),
                        Token::Foreground,
                    )
                    .truncate(),
                ),
        )
        .child(options)
}

/// The along-the-way offer (`AlongTheWayOffer`): "Before you leave <project>", the task, Take it ⏎ ·
/// Not now Esc.
pub fn offer_view<S: TasksHost>(t: &TasksUi, offer: &Task) -> El {
    let mut line = title_of(offer);
    if let Some(est) = moduo_tasks_core::estimate_of(offer).filter(|e| *e > 0) {
        line.push_str(&format!(" · {}", format_duration(est)));
    }
    let mut card = rune::col()
        .key("focus-offer")
        .label("Along the way")
        .w_full()
        .gap(sp(2.))
        .padding(sp(4.))
        .radius(theme::px(Token::RadiusLg))
        .border(1.0, theme::c(Token::Hairline))
        .fill(theme::c(Token::Card))
        .child(
            rune::row()
                .gap(sp(1.5))
                .child(sm("Before you leave", Token::MutedForeground))
                .child(sm(
                    project_name(&t.ctx.snapshot, &offer.bucket_id),
                    Token::Foreground,
                )),
        )
        .child(
            rune::el()
                .key("focus-offer-task")
                .label(title_of(offer))
                .child(sm(line, Token::Foreground)),
        );
    if *t.ctx.can_edit {
        card = card.child(
            rune::row()
                .gap(sp(2.))
                .child(
                    Button::new("Take it")
                        .key("focus-offer-take")
                        .on_press(on::<S>(|t| t.focus.take_offer(&t.ctx, &mut t.out)))
                        .build(),
                )
                .child(
                    Button::new("Not now")
                        .key("focus-offer-not-now")
                        .variant(ButtonVariant::Ghost)
                        .on_press(on::<S>(|t| {
                            t.focus.decline_offer();
                        }))
                        .build(),
                ),
        );
    }
    card
}

/// Up next (`UpNext`): "Up next · 4 · ~1h", then numbered `--row-h` rows with a project line where
/// the project changes; a row's ▶ and ✕ show on hover. "Last one." with nothing after Now.
pub fn up_next_view<S: TasksHost>(t: &TasksUi) -> El {
    let rest = t.focus.up_next();
    if rest.is_empty() {
        return rune::el()
            .key("focus-last-one")
            .px(sp(1.))
            .child(sm(LAST_ONE, Token::MutedForeground));
    }
    let label = up_next_label(rest);
    let summary = label.trim_start_matches("Up next ").to_string();
    let head = rune::row()
        .key("focus-up-next")
        .label(label)
        .items_center()
        .gap(sp(1.))
        .min_h(theme::px(Token::CtrlHSm))
        .px(sp(1.))
        .child(sm("Up next", Token::Foreground))
        .child(sm(summary, Token::MutedForeground));
    let rows = up_next_rows(rest, &t.ctx.snapshot)
        .into_iter()
        .map(|r| match r {
            UpNextRow::Divider {
                key, name, color, ..
            } => rune::row()
                .key(key)
                .label(name.clone())
                .items_center()
                .gap(sp(2.))
                .px(sp(1.5))
                .pt(sp(2.))
                .pb(sp(0.5))
                .child(dot(color.as_deref()))
                .child(xs(name, Token::MutedForeground))
                .child(
                    rune::el()
                        .grow(1.0)
                        .h(1.0) // design-literal: h-px, the hairline rule
                        .fill(theme::c(Token::Hairline)),
                ),
            UpNextRow::Task {
                id,
                number,
                title,
                files,
                estimate,
            } => up_next_row::<S>(t, &id, number, title, files, estimate),
        });
    rune::col()
        .w_full()
        .gap(sp(1.))
        .child(head)
        .child(rune::col().w_full().children(rows))
}

fn up_next_row<S: TasksHost>(
    t: &TasksUi,
    id: &str,
    number: usize,
    title: String,
    files: usize,
    estimate: Option<String>,
) -> El {
    let selected = t.focus.selected.as_deref() == Some(id);
    let sel = id.to_string();
    let mut row = rune::row()
        .key(format!("focus-next-{id}"))
        .label(title.clone())
        .w_full()
        .hover_group()
        .items_center()
        .gap(sp(2.))
        .min_h(theme::px(Token::RowH))
        .px(sp(1.5))
        .radius(theme::px(Token::RadiusMd))
        .a11y_selected(selected)
        .on_press_tx(on_tx::<S>(move |t| t.focus.select(&sel, &mut t.out)))
        .child(
            rune::row()
                .key(format!("focus-next-{id}-number"))
                .label(number.to_string())
                .w(sp(5.))
                .justify_end()
                .child(xs(number.to_string(), Token::SubtleForeground)),
        )
        .child(
            rune::el()
                .grow(1.0)
                .min_w(0.0)
                .child(sm(title, Token::Foreground).truncate()),
        );
    row = if selected {
        style::selected_row(row)
    } else {
        row.hover_fill(theme::c(Token::StateHover))
    };
    if files > 0 {
        row = row.child(
            MetaCount::new(
                IconName::Paperclip,
                i64::try_from(files).unwrap_or(0),
                super::card::files_word(files),
            )
            .key(format!("focus-next-{id}-files"))
            .build(),
        );
    }
    if let Some(e) = estimate {
        row = row.child(xs(e, Token::MutedForeground));
    }
    if *t.ctx.can_edit {
        let (p, r) = (id.to_string(), id.to_string());
        row = row.child(
            rune::row()
                .items_center()
                .group_opacity(0.0, 1.0)
                .child(
                    IconButton::new(IconName::Play, "Focus on this")
                        .key(format!("focus-next-{id}-promote"))
                        .size(IconButtonSize::Sm)
                        .on_press(on::<S>(move |t| t.focus.promote(&p, &t.ctx, &mut t.out)))
                        .build(),
                )
                .child(
                    IconButton::new(IconName::X, "Remove from Focus")
                        .key(format!("focus-next-{id}-remove"))
                        .size(IconButtonSize::Sm)
                        .on_press(on::<S>(move |t| t.focus.remove(&r, &t.ctx, &mut t.out)))
                        .build(),
                ),
        );
    }
    row
}

/// Nothing lined up, and what's scheduled today with "Add to Focus".
pub fn empty_view<S: TasksHost>(t: &TasksUi) -> El {
    let mut col = rune::col().w_full().gap(sp(3.)).child(
        rune::el()
            .key("focus-empty")
            .label(NOTHING_LINED_UP)
            .w_full()
            .child(EmptyState::new(NOTHING_LINED_UP).build()),
    );
    if t.focus.today.is_empty() {
        return col.child(sm(PLAN_YOUR_DAY, Token::MutedForeground).wrap());
    }
    col = col.child(sm(START_FROM_TODAY, Token::MutedForeground));
    for task in &t.focus.today {
        let id = task.id.clone();
        let mut row = rune::row()
            .key(format!("focus-today-{}", task.id))
            .w_full()
            .items_center()
            .gap(sp(2.))
            .child(
                rune::el()
                    .grow(1.0)
                    .min_w(0.0)
                    .child(sm(title_of(task), Token::Foreground)),
            );
        if *t.ctx.can_edit {
            row = row.child(
                Button::new("Add to Focus")
                    .key(format!("focus-add-{}", task.id))
                    .on_press(on::<S>(move |t| t.focus.line_up(&id, &t.ctx, &mut t.out)))
                    .build(),
            );
        }
        col = col.child(row);
    }
    col
}

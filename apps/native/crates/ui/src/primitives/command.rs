//! The command list (`command.tsx`, a wrapper over cmdk): an input over grouped items with
//! shortcuts on the right and an empty state. Typing filters and ranks like cmdk's command-score
//! (a prefix, then a word start, then letters in order), over each item's label and keywords,
//! never its id. The arrows move the highlight and wrap; Enter runs it; Esc dismisses. The input
//! keeps focus throughout. A caller that filters itself (server results) turns the filter off and
//! its order is kept. `open_command` shows it in a dialog.

use std::rc::Rc;

use gpui_kit::TestSupportExt as _;
use gpui_kit::{
    div, prelude::*, AnyElement, App, Context, ElementId, Entity, EventEmitter, KeyDownEvent, Role,
    ScrollHandle, SharedString, Subscription, Window,
};
use moduo_tokens::Token;

use super::modal::{open_dialog, Dialog, ModalHandle};
use super::text_field::{FieldVariant, TextField, TextFieldEvent};
use crate::icon::{Icon, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::theme;

type Run = Rc<dyn Fn(&mut Window, &mut App)>;

/// How well `query` matches an item, 0 when it does not: 1 for a prefix, less for a word start,
/// less again for a run inside a word, least for letters in order. Earlier matches rank higher.
pub fn command_score(label: &str, keywords: &[&str], query: &str) -> f32 {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return 1.0;
    }
    std::iter::once(label)
        .chain(keywords.iter().copied())
        .map(|h| score_one(&h.to_lowercase(), &q))
        .fold(0.0, f32::max)
}

fn score_one(hay: &str, q: &str) -> f32 {
    if hay.starts_with(q) {
        return 1.0;
    }
    let word_start =
        |i: usize| i == 0 || !hay[..i].chars().last().is_some_and(char::is_alphanumeric);
    let mut best: f32 = 0.0;
    for (i, _) in hay.match_indices(q) {
        let base = if word_start(i) { 0.9 } else { 0.8 };
        best = best.max(base - 0.001 * i as f32);
    }
    if best > 0.0 {
        return best;
    }
    // Letters in order: more of them at word starts and closer together score higher.
    let chars: Vec<(usize, char)> = hay.char_indices().collect();
    let mut at = 0;
    let mut starts = 0;
    let mut first = None;
    let mut last = 0;
    for qc in q.chars() {
        let Some(pos) = chars[at..].iter().position(|(_, c)| *c == qc) else {
            return 0.0;
        };
        let (byte, _) = chars[at + pos];
        if word_start(byte) {
            starts += 1;
        }
        first.get_or_insert(at + pos);
        last = at + pos;
        at += pos + 1;
    }
    let n = q.chars().count() as f32;
    let spread = (last - first.unwrap_or(0) + 1) as f32;
    0.1 + 0.3 * (starts as f32 / n) + 0.2 * (n / spread)
}

/// One item of a command list.
#[derive(Clone)]
pub struct CommandEntry {
    id: SharedString,
    label: SharedString,
    group: Option<SharedString>,
    keywords: Vec<SharedString>,
    shortcut: Option<SharedString>,
    icon: Option<IconName>,
    disabled: bool,
    on_run: Option<Run>,
}

impl CommandEntry {
    pub fn new(id: impl Into<SharedString>, label: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            group: None,
            keywords: Vec::new(),
            shortcut: None,
            icon: None,
            disabled: false,
            on_run: None,
        }
    }

    /// The heading it sits under; items with the same group are listed together.
    pub fn group(mut self, group: impl Into<SharedString>) -> Self {
        self.group = Some(group.into());
        self
    }

    /// More words it answers to (never put ids here).
    pub fn keywords<S: Into<SharedString>>(mut self, words: impl IntoIterator<Item = S>) -> Self {
        self.keywords = words.into_iter().map(Into::into).collect();
        self
    }

    pub fn shortcut(mut self, keys: impl Into<SharedString>) -> Self {
        self.shortcut = Some(keys.into());
        self
    }

    pub fn icon(mut self, icon: IconName) -> Self {
        self.icon = Some(icon);
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    pub fn on_run(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_run = Some(Rc::new(f));
        self
    }
}

/// What a command list tells its owner.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CommandEvent {
    /// An item ran (its id).
    Ran(SharedString),
    /// Esc.
    Dismissed,
    /// The query changed (for a caller that filters itself).
    Query(SharedString),
}

pub struct Command {
    id: SharedString,
    field: Entity<TextField>,
    entries: Vec<CommandEntry>,
    filter: bool,
    query: SharedString,
    highlight: usize,
    empty: SharedString,
    scroll: ScrollHandle,
    _subscription: Subscription,
}

impl EventEmitter<CommandEvent> for Command {}

impl Command {
    pub fn new(id: impl Into<SharedString>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let id = id.into();
        let field_id = ElementId::Name(format!("{id}-input").into());
        let field = cx.new(|cx| {
            TextField::single_line(field_id, window, cx)
                .variant(FieldVariant::Bare)
                .placeholder("Type a command or search…")
        });
        let sub = cx.subscribe_in(&field, window, Self::on_field);
        Self {
            id,
            field,
            entries: Vec::new(),
            filter: true,
            query: SharedString::default(),
            highlight: 0,
            empty: "No results found.".into(),
            scroll: ScrollHandle::new(),
            _subscription: sub,
        }
    }

    pub fn entries(mut self, entries: Vec<CommandEntry>) -> Self {
        self.entries = entries;
        self
    }

    /// Off: the caller filters (and orders) the entries itself.
    pub fn filter(mut self, on: bool) -> Self {
        self.filter = on;
        self
    }

    pub fn empty_text(mut self, text: impl Into<SharedString>) -> Self {
        self.empty = text.into();
        self
    }

    pub fn set_entries(&mut self, entries: Vec<CommandEntry>, cx: &mut Context<Self>) {
        self.entries = entries;
        self.highlight = 0;
        cx.notify();
    }

    pub fn query(&self) -> &SharedString {
        &self.query
    }

    pub fn focus(&self, window: &mut Window, cx: &mut App) {
        let handle = self.field.read(cx).focus_handle(cx);
        handle.focus(window, cx);
    }

    fn on_field(
        &mut self,
        field: &Entity<TextField>,
        event: &TextFieldEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        match event {
            TextFieldEvent::Change(q) => {
                self.query = q.clone();
                self.highlight = 0;
                cx.emit(CommandEvent::Query(q.clone()));
                cx.notify();
            }
            // Enter (a blur commits too; only a commit while focused is Enter).
            TextFieldEvent::Commit(_) => {
                if field.read(cx).focus_handle(cx).is_focused(window) {
                    self.run_highlighted(window, cx);
                }
            }
            TextFieldEvent::Cancel => cx.emit(CommandEvent::Dismissed),
        }
    }

    /// The entries shown, in order, with their group headings.
    fn visible(&self) -> Vec<&CommandEntry> {
        if !self.filter || self.query.trim().is_empty() {
            return self.entries.iter().collect();
        }
        let mut scored: Vec<(f32, usize, &CommandEntry)> = self
            .entries
            .iter()
            .enumerate()
            .filter_map(|(i, e)| {
                let kw: Vec<&str> = e.keywords.iter().map(|k| k.as_ref()).collect();
                let s = command_score(&e.label, &kw, &self.query);
                (s > 0.0).then_some((s, i, e))
            })
            .collect();
        // Groups follow their best item; items rank within their group.
        let best = |g: &Option<SharedString>, list: &[(f32, usize, &CommandEntry)]| {
            list.iter()
                .filter(|(_, _, e)| e.group == *g)
                .map(|(s, _, _)| *s)
                .fold(0.0, f32::max)
        };
        let snapshot = scored.clone();
        scored.sort_by(|a, b| {
            let (ga, gb) = (best(&a.2.group, &snapshot), best(&b.2.group, &snapshot));
            gb.total_cmp(&ga)
                .then_with(|| a.2.group.cmp(&b.2.group))
                .then_with(|| b.0.total_cmp(&a.0))
                .then_with(|| a.1.cmp(&b.1))
        });
        scored.into_iter().map(|(_, _, e)| e).collect()
    }

    fn selectable(&self) -> Vec<usize> {
        self.visible()
            .iter()
            .enumerate()
            .filter(|(_, e)| !e.disabled)
            .map(|(i, _)| i)
            .collect()
    }

    fn step(&mut self, down: bool, cx: &mut Context<Self>) {
        let open = self.selectable();
        if open.is_empty() {
            return;
        }
        let at = open.iter().position(|i| *i == self.highlight).unwrap_or(0);
        let next = if down {
            (at + 1) % open.len()
        } else {
            (at + open.len() - 1) % open.len()
        };
        self.highlight = open[next];
        self.scroll.scroll_to_item(self.highlight);
        cx.notify();
    }

    fn run_highlighted(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let entry = self.visible().get(self.highlight).map(|e| (*e).clone());
        if let Some(e) = entry.filter(|e| !e.disabled) {
            if let Some(f) = &e.on_run {
                f(window, cx);
            }
            cx.emit(CommandEvent::Ran(e.id.clone()));
        }
    }
}

impl Render for Command {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let visible: Vec<CommandEntry> = self.visible().into_iter().cloned().collect();
        if self.highlight >= visible.len()
            || visible.get(self.highlight).is_some_and(|e| e.disabled)
        {
            self.highlight = visible.iter().position(|e| !e.disabled).unwrap_or(0);
        }
        let me = cx.entity();
        let c = |t: Token| theme::color(cx, t);
        let mut list = div()
            .id(ElementId::Name(format!("{}-list", self.id).into()))
            .flex()
            .flex_col()
            .p(sp(1.))
            .max_h(sp(80.))
            .overflow_y_scroll()
            .track_scroll(&self.scroll);
        let mut group: Option<SharedString> = None;
        let mut rows: Vec<AnyElement> = Vec::new();
        for (ix, e) in visible.iter().enumerate() {
            if e.group != group {
                if group.is_some() {
                    rows.push(
                        div()
                            .h(sp(0.25))
                            .mx(-sp(1.))
                            .bg(c(Token::Border))
                            .into_any_element(),
                    );
                }
                group = e.group.clone();
                if let Some(g) = &group {
                    rows.push(
                        div()
                            .px(sp(2.))
                            .py(sp(1.5))
                            .child(super::Eyebrow::new(g.clone()))
                            .into_any_element(),
                    );
                }
            }
            let lit = ix == self.highlight;
            let hover = me.clone();
            let press = me.clone();
            let row = div()
                .id(ElementId::Name(e.id.clone()))
                .test_support()
                .role(Role::ListBoxOption)
                .aria_label(e.label.clone())
                .aria_selected(lit)
                .flex()
                .items_center()
                .gap(sp(2.))
                .px(sp(2.))
                .py(sp(2.))
                .rounded(theme::px(cx, Token::RadiusSm))
                .text_color(if lit {
                    c(Token::Foreground)
                } else {
                    c(Token::PopoverForeground)
                })
                .when(lit, |el| el.bg(c(Token::StateActive)))
                .when(e.disabled, |el| el.opacity(0.5))
                .children(e.icon.map(|i| {
                    Icon::new(i)
                        .size(IconSize::Sm)
                        .color(c(Token::MutedForeground))
                }))
                .child(div().flex_1().child(e.label.clone()))
                .children(e.shortcut.clone().map(|k| {
                    text::font(
                        div(),
                        Family::Mono,
                        Token::TextXs,
                        Token::FontWeightRegular,
                        cx,
                    )
                    .text_color(c(Token::MutedForeground))
                    .child(k)
                }))
                .when(!e.disabled, |el| {
                    el.on_mouse_move(move |_, _, cx| {
                        hover.update(cx, |s, cx| {
                            if s.highlight != ix {
                                s.highlight = ix;
                                cx.notify();
                            }
                        })
                    })
                    .on_click(move |_, window, cx| {
                        press.update(cx, |s, cx| {
                            s.highlight = ix;
                            s.run_highlighted(window, cx);
                        })
                    })
                });
            rows.push(
                text::font(
                    row,
                    Family::Sans,
                    Token::TextSm,
                    Token::FontWeightRegular,
                    cx,
                )
                .into_any_element(),
            );
        }
        if visible.is_empty() {
            rows.push(
                text::font(
                    div()
                        .id(ElementId::Name(format!("{}-empty", self.id).into()))
                        .test_support()
                        .py(sp(6.))
                        .text_center(),
                    Family::Sans,
                    Token::TextSm,
                    Token::FontWeightRegular,
                    cx,
                )
                .text_color(c(Token::MutedForeground))
                .child(self.empty.clone())
                .into_any_element(),
            );
        }
        list = list.children(rows);
        let keys = me.clone();
        div()
            .flex()
            .flex_col()
            .w_full()
            .overflow_hidden()
            .rounded(theme::px(cx, Token::RadiusMd))
            .bg(c(Token::Popover))
            .text_color(c(Token::PopoverForeground))
            .capture_key_down(move |e: &KeyDownEvent, _, cx| {
                if e.keystroke.modifiers.modified() {
                    return;
                }
                let down = match e.keystroke.key.as_str() {
                    "down" => true,
                    "up" => false,
                    _ => return,
                };
                cx.stop_propagation();
                keys.update(cx, |s, cx| s.step(down, cx));
            })
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(sp(2.))
                    .px(sp(3.))
                    .border_b_1()
                    .border_color(c(Token::Border))
                    .child(
                        Icon::new(IconName::Search)
                            .size(IconSize::Sm)
                            .color(c(Token::MutedForeground)),
                    )
                    .child(
                        div()
                            .flex_1()
                            .h(sp(11.))
                            .flex()
                            .items_center()
                            .child(self.field.clone()),
                    ),
            )
            .child(list)
    }
}

/// Shows a command list in a dialog; running an item or Esc closes it.
pub fn open_command(
    window: &mut Window,
    cx: &mut App,
    entries: Vec<CommandEntry>,
    filter: bool,
) -> ModalHandle {
    let command = cx.new(|cx| {
        Command::new("command", window, cx)
            .entries(entries)
            .filter(filter)
    });
    let shown = command.clone();
    let handle = open_dialog(
        window,
        cx,
        Dialog::new("command-dialog")
            .close_button(false)
            .content(move |_, _, _| shown.clone().into_any_element()),
    );
    let close = handle.clone();
    window
        .subscribe(&command, cx, move |_, event: &CommandEvent, window, cx| {
            if matches!(event, CommandEvent::Ran(_) | CommandEvent::Dismissed) {
                close.close(window, cx);
            }
        })
        .detach();
    let focus = command.clone();
    window.defer(cx, move |window, cx| {
        let field = focus.read(cx).field.clone();
        let handle = field.read(cx).focus_handle(cx);
        handle.focus(window, cx);
    });
    handle
}

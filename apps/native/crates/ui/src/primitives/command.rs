//! The command list (`command.tsx`, a wrapper over cmdk): an input over grouped items with
//! shortcuts on the right and an empty state. Typing filters and ranks like cmdk's command-score
//! (a prefix, then a word start, then letters in order), over each item's label and keywords,
//! never its id. The arrows move the highlight and wrap; Enter runs it; Esc dismisses. The input
//! keeps focus throughout. A caller that filters itself (server results) turns the filter off and
//! its order is kept. [`Command::dialog`] shows it in a dialog.
//!
//! Controlled: the query and the highlight live in a [`CommandState`] in the window's state.

use std::rc::Rc;

use moduo_tokens::Token;
use rune::{edit_access, El, Key, KeyEvent, TextEdit, Tx};

use super::modal::Dialog;
use super::popover::Overlays;
use crate::icon::{icon, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family, TextRole};
use crate::theme;

type Run<S> = Rc<dyn Fn(&mut S)>;
type OnEvent<S> = Rc<dyn Fn(&mut S, CommandEvent, &mut Tx)>;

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
pub struct CommandEntry<S> {
    id: String,
    label: String,
    group: Option<String>,
    keywords: Vec<String>,
    shortcut: Option<String>,
    icon: Option<IconName>,
    disabled: bool,
    on_run: Option<Run<S>>,
}

impl<S> Clone for CommandEntry<S> {
    fn clone(&self) -> Self {
        Self {
            id: self.id.clone(),
            label: self.label.clone(),
            group: self.group.clone(),
            keywords: self.keywords.clone(),
            shortcut: self.shortcut.clone(),
            icon: self.icon,
            disabled: self.disabled,
            on_run: self.on_run.clone(),
        }
    }
}

impl<S> CommandEntry<S> {
    pub fn new(id: impl Into<String>, label: impl Into<String>) -> Self {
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
    pub fn group(mut self, group: impl Into<String>) -> Self {
        self.group = Some(group.into());
        self
    }

    /// More words it answers to (never put ids here).
    pub fn keywords<W: Into<String>>(mut self, words: impl IntoIterator<Item = W>) -> Self {
        self.keywords = words.into_iter().map(Into::into).collect();
        self
    }

    pub fn shortcut(mut self, keys: impl Into<String>) -> Self {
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

    pub fn on_run(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_run = Some(Rc::new(f));
        self
    }
}

/// What a command list tells its owner.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CommandEvent {
    /// An item ran (its id).
    Ran(String),
    /// Esc.
    Dismissed,
    /// The query changed (for a caller that filters itself).
    Query(String),
}

/// A command list's query and highlight; keep one in the window's state.
#[derive(Clone, Default, PartialEq)]
pub struct CommandState {
    pub input: TextEdit,
    pub highlight: usize,
}

impl CommandState {
    pub fn query(&self) -> &str {
        &self.input.text
    }

    /// Starts over: an empty query, the first item highlighted.
    pub fn reset(&mut self) {
        self.input = TextEdit::default();
        self.highlight = 0;
    }
}

pub type CommandLens<S> = fn(&mut S) -> &mut CommandState;

/// The entries shown for `query`, in order.
fn visible<S>(entries: &[CommandEntry<S>], filter: bool, query: &str) -> Vec<CommandEntry<S>> {
    if !filter || query.trim().is_empty() {
        return entries.to_vec();
    }
    let mut scored: Vec<(f32, usize, &CommandEntry<S>)> = entries
        .iter()
        .enumerate()
        .filter_map(|(i, e)| {
            let kw: Vec<&str> = e.keywords.iter().map(String::as_str).collect();
            let s = command_score(&e.label, &kw, query);
            (s > 0.0).then_some((s, i, e))
        })
        .collect();
    // Groups follow their best item; items rank within their group.
    let best = |g: &Option<String>, list: &[(f32, usize, &CommandEntry<S>)]| {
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
    scored.into_iter().map(|(_, _, e)| e.clone()).collect()
}

/// The highlight as drawn: the stored one, or the first enabled item when it points nowhere.
fn effective<S>(shown: &[CommandEntry<S>], highlight: usize) -> usize {
    if shown.get(highlight).is_some_and(|e| !e.disabled) {
        highlight
    } else {
        shown.iter().position(|e| !e.disabled).unwrap_or(0)
    }
}

/// The list's behaviour, shared by its handlers.
struct Logic<S> {
    id: String,
    entries: Vec<CommandEntry<S>>,
    filter: bool,
    lens: CommandLens<S>,
    on_event: Option<OnEvent<S>>,
}

impl<S: 'static> Logic<S> {
    fn shown(&self, s: &mut S) -> Vec<CommandEntry<S>> {
        let q = (self.lens)(s).input.text.clone();
        visible(&self.entries, self.filter, &q)
    }

    fn emit(&self, s: &mut S, e: CommandEvent, tx: &mut Tx) {
        if let Some(f) = &self.on_event {
            f(s, e, tx);
        }
    }

    fn step(&self, s: &mut S, down: bool, tx: &mut Tx) {
        let shown = self.shown(s);
        let open: Vec<usize> = (0..shown.len()).filter(|i| !shown[*i].disabled).collect();
        if open.is_empty() {
            return;
        }
        let st = (self.lens)(s);
        let now = effective(&shown, st.highlight);
        let at = open.iter().position(|i| *i == now).unwrap_or(0);
        let next = if down {
            (at + 1) % open.len()
        } else {
            (at + open.len() - 1) % open.len()
        };
        st.highlight = open[next];
        tx.scroll_into_view(shown[open[next]].id.clone());
    }

    fn run(&self, s: &mut S, ix: Option<usize>, tx: &mut Tx) {
        let shown = self.shown(s);
        let ix = ix.unwrap_or_else(|| effective(&shown, (self.lens)(s).highlight));
        let Some(e) = shown.get(ix).filter(|e| !e.disabled) else {
            return;
        };
        (self.lens)(s).highlight = ix;
        if let Some(f) = &e.on_run {
            f(s);
        }
        self.emit(s, CommandEvent::Ran(e.id.clone()), tx);
    }
}

/// A command list: an input over its entries.
pub struct Command<S> {
    logic: Logic<S>,
    state: CommandState,
    empty: String,
    autofocus: bool,
}

impl<S: 'static> Command<S> {
    /// `id` keys the input (`{id}-input`), the list (`{id}-list`) and the empty state
    /// (`{id}-empty`); each row is keyed by its entry's id.
    pub fn new(id: impl Into<String>, state: &CommandState, lens: CommandLens<S>) -> Self {
        Self {
            logic: Logic {
                id: id.into(),
                entries: Vec::new(),
                filter: true,
                lens,
                on_event: None,
            },
            state: state.clone(),
            empty: "No results found.".into(),
            autofocus: false,
        }
    }

    pub fn entries(mut self, entries: Vec<CommandEntry<S>>) -> Self {
        self.logic.entries = entries;
        self
    }

    /// Off: the caller filters (and orders) the entries itself.
    pub fn filter(mut self, on: bool) -> Self {
        self.logic.filter = on;
        self
    }

    pub fn empty_text(mut self, text: impl Into<String>) -> Self {
        self.empty = text.into();
        self
    }

    /// The input takes focus when it mounts.
    pub fn autofocus(mut self) -> Self {
        self.autofocus = true;
        self
    }

    /// What the list tells its owner: an item ran, Esc, the query changed.
    pub fn on_event(mut self, f: impl Fn(&mut S, CommandEvent, &mut Tx) + 'static) -> Self {
        self.logic.on_event = Some(Rc::new(f));
        self
    }

    fn input(&self, logic: &Rc<Logic<S>>) -> El {
        let lens = logic.lens;
        let muted = theme::c(Token::MutedForeground);
        let fg = theme::c(Token::Foreground);
        let style = text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular);
        let (l1, l2, l3) = (logic.clone(), logic.clone(), logic.clone());
        let mut input = rune::text_input(&self.state.input, style)
            .key(format!("{}-input", logic.id))
            .single_line()
            .color(fg)
            .placeholder("Type a command or search…", muted)
            .label("Type a command or search…")
            .caret(theme::caret(fg), theme::c(Token::TextSelection))
            .grow(1.0)
            .min_w(0.0)
            .on_edit(edit_access(move |s: &mut S| &mut lens(s).input))
            .on_input_change(move |s: &mut S, tx: &mut Tx| {
                let st = (l1.lens)(s);
                st.highlight = 0;
                let q = st.input.text.clone();
                l1.emit(s, CommandEvent::Query(q), tx);
            })
            .on_submit(move |s: &mut S, tx: &mut Tx| l2.run(s, None, tx))
            .on_input_key(move |s: &mut S, ev: &KeyEvent, tx: &mut Tx| {
                if ev.mods != Default::default() {
                    return false;
                }
                match ev.key {
                    Key::Down => l3.step(s, true, tx),
                    Key::Up => l3.step(s, false, tx),
                    Key::Escape => l3.emit(s, CommandEvent::Dismissed, tx),
                    _ => return false,
                }
                true
            });
        if self.autofocus {
            input = input.autofocus();
        }
        rune::row()
            .items_center()
            .gap(sp(2.))
            .px(sp(3.))
            .h(sp(11.))
            .border_sides([0., 0., 1., 0.], theme::c(Token::Border))
            .child(icon(IconName::Search, IconSize::Sm, muted))
            .child(input)
    }

    fn row(logic: &Rc<Logic<S>>, ix: usize, e: &CommandEntry<S>, lit: bool) -> El {
        let ink = if lit {
            Token::Foreground
        } else {
            Token::PopoverForeground
        };
        let mut row = rune::row()
            .key(e.id.clone())
            .role("option")
            .label(e.label.clone())
            .focus_selected(lit)
            .items_center()
            .gap(sp(2.))
            .px(sp(2.))
            .py(sp(2.))
            .radius(theme::px(Token::RadiusSm))
            .children(
                e.icon
                    .map(|i| icon(i, IconSize::Sm, theme::c(Token::MutedForeground))),
            )
            .child(rune::row().grow(1.).child(text::styled(
                e.label.clone(),
                text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
                ink,
            )))
            .children(e.shortcut.clone().map(|k| {
                text::styled(
                    k,
                    text::font(Family::Mono, Token::TextXs, Token::FontWeightRegular),
                    Token::MutedForeground,
                )
            }));
        if lit {
            row = row.fill(theme::c(Token::StateActive));
        }
        if e.disabled {
            return row.opacity(0.5).disabled(true);
        }
        let (hover, press) = (logic.clone(), logic.clone());
        row.on_hover_change(move |s: &mut S, inside: bool, _tx: &mut Tx| {
            if inside {
                (hover.lens)(s).highlight = ix;
            }
        })
        .on_press_tx(move |s: &mut S, tx: &mut Tx| press.run(s, Some(ix), tx))
    }

    pub fn build(self) -> El {
        let shown = visible(
            &self.logic.entries,
            self.logic.filter,
            &self.state.input.text,
        );
        let lit = effective(&shown, self.state.highlight);
        let id = self.logic.id.clone();
        let logic = Rc::new(Logic {
            id: self.logic.id.clone(),
            entries: self.logic.entries.clone(),
            filter: self.logic.filter,
            lens: self.logic.lens,
            on_event: self.logic.on_event.clone(),
        });
        let mut rows: Vec<El> = Vec::new();
        let mut group: Option<String> = None;
        for (ix, e) in shown.iter().enumerate() {
            if e.group != group {
                if group.is_some() {
                    rows.push(
                        rune::el()
                            .h(sp(0.25))
                            .mx(-sp(1.))
                            .fill(theme::c(Token::Border)),
                    );
                }
                group = e.group.clone();
                if let Some(g) = &group {
                    rows.push(
                        rune::row()
                            .px(sp(2.))
                            .py(sp(1.5))
                            .child(text::role_text(TextRole::Eyebrow, g.clone())),
                    );
                }
            }
            rows.push(Self::row(&logic, ix, e, ix == lit));
        }
        if shown.is_empty() {
            rows.push(
                rune::row()
                    .key(format!("{id}-empty"))
                    .justify_center()
                    .py(sp(6.))
                    .child(text::styled(
                        self.empty.clone(),
                        text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
                        Token::MutedForeground,
                    )),
            );
        }
        let list = rune::col()
            .key(format!("{id}-list"))
            .role("listbox")
            .padding(sp(1.))
            .max_h(sp(80.))
            .scroll(rune::ScrollSpec::default())
            .children(rows);
        rune::col()
            .key(id)
            .w_full()
            .radius(theme::px(Token::RadiusMd))
            .clip_rounded(theme::px(Token::RadiusMd))
            .fill(theme::c(Token::Popover))
            .child(self.input(&logic))
            .child(list)
    }

    /// Shows the list in a bare dialog keyed `{id}-dialog` (the palette): the input takes focus;
    /// running an item or Esc runs `on_close`, as does a press outside.
    pub fn dialog(mut self, overlays: &mut Overlays, on_close: impl Fn(&mut S) + 'static) {
        let on_close = Rc::new(on_close);
        let user = self.logic.on_event.take();
        let close = on_close.clone();
        self.logic.on_event = Some(Rc::new(move |s: &mut S, e: CommandEvent, tx: &mut Tx| {
            let done = matches!(e, CommandEvent::Ran(_) | CommandEvent::Dismissed);
            if let Some(f) = &user {
                f(s, e, tx);
            }
            if done {
                close(s);
            }
        }));
        let key = format!("{}-dialog", self.logic.id);
        let close = on_close.clone();
        Dialog::new(key)
            .close_button(false)
            .bare(sp(128.), None)
            .content(self.autofocus().build())
            .on_close(move |s: &mut S| close(s))
            .build(overlays);
    }
}

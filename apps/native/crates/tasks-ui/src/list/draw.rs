//! What the List's drawing shares: the named boxes tests find, the quiet `text-xs` words, a
//! menu's retained state tied to the model's "open on this row" ([`MenuSlot`]), [`Choices`] drawn
//! as a `moduo_ui` menu, and the bare text fields the List edits in place.
//!
//! The trap [`MenuSlot`] exists for: the model says which picker is open (a key opens it, a pick
//! closes it), while Rune's menu keeps its own open state and closes itself on Esc or a press
//! outside. The slot ties the two: a menu Rune closed reads closed, and the next List handler
//! ([`lo`]) clears the model's stale picker.

use moduo_tokens::Token;
use moduo_ui::primitives::{MenuItem, MenuModel, MenuState, StatusGlyph, StatusIcon};
use moduo_ui::rune::{self, edit_access, El, Key, KeyEvent, TextEdit, Tx};
use moduo_ui::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

use crate::choices::{ChoiceKind, Choices};
use crate::facts::Glyph;
use crate::host::{on, on_tx, TasksHost};
use crate::ui::TasksUi;

/// A box tests and the accessibility tree find by key and name.
pub fn named(key: impl Into<String>, label: impl Into<String>) -> El {
    rune::row().key(key).label(label).items_center()
}

/// Quiet words in the cells' face (`text-xs`).
pub fn xs(words: impl Into<String>, color: Token) -> El {
    text::styled(
        words,
        text::font(Family::Sans, Token::TextXs, Token::FontWeightRegular),
        color,
    )
}

/// A category's glyph (`StatusIcon`).
pub fn status_glyph(glyph: Glyph) -> StatusGlyph {
    match glyph {
        Glyph::Backlog => StatusGlyph::Backlog,
        Glyph::Todo => StatusGlyph::Todo,
        Glyph::InProgress => StatusGlyph::InProgress,
        Glyph::Done => StatusGlyph::Done,
        Glyph::WontDo => StatusGlyph::WontDo,
    }
}

/// A Rune menu's state, opened for one target of the model (`"Status:t1"`).
#[derive(Clone, Debug, Default)]
pub struct MenuSlot {
    state: MenuState,
    target: Option<String>,
}

impl MenuSlot {
    /// The state to draw for the model's open target: a new target opens afresh; the target
    /// whose menu Rune closed reads closed.
    pub fn shown(&self, target: Option<&str>) -> Option<MenuState> {
        let t = target?;
        if self.target.as_deref() == Some(t) {
            return self.state.is_open().then(|| self.state.clone());
        }
        let mut st = MenuState::default();
        st.open();
        Some(st)
    }

    /// The lens's side: the state for the model's target, adopted (and opened) when new.
    pub fn adopt(&mut self, target: Option<String>) -> &mut MenuState {
        match target {
            Some(t) if self.target.as_deref() != Some(t.as_str()) => {
                self.target = Some(t);
                self.state = MenuState::default();
                self.state.open();
            }
            Some(_) => {}
            None => self.target = None,
        }
        &mut self.state
    }

    /// Rune closed the menu opened on `target` (Esc, a press outside).
    pub fn dismissed(&self, target: Option<&str>) -> bool {
        target.is_some() && self.target.as_deref() == target && !self.state.is_open()
    }

    /// The model closed: the next open starts afresh.
    pub fn forget(&mut self) {
        self.target = None;
        self.state.close();
    }
}

/// A List handler: stale menus settle first, then `f`, then the usual flush (`on`).
pub fn lo<S: TasksHost>(f: impl Fn(&mut TasksUi) + 'static) -> impl Fn(&mut S) + 'static {
    on::<S>(move |t| {
        t.list.settle_menus();
        f(t)
    })
}

/// As [`lo`], applying a focus request with the `Tx` (`on_tx`).
pub fn lo_tx<S: TasksHost>(
    f: impl Fn(&mut TasksUi) + 'static,
) -> impl Fn(&mut S, &mut Tx) + 'static {
    on_tx::<S>(move |t| {
        t.list.settle_menus();
        f(t)
    })
}

/// [`Choices`] as a `moduo_ui` menu: each row's pick runs on the Tasks state, then `after` (the
/// picker closes), then the flush.
pub fn menu_model<S: TasksHost>(c: &Choices, after: fn(&mut TasksUi)) -> MenuModel<S> {
    let mut model = MenuModel::new(items::<S>(&c.items, after));
    if let Some(w) = c.width_steps {
        model = model.width(sp(w));
    }
    model
}

fn items<S: TasksHost>(
    choices: &[crate::choices::Choice],
    after: fn(&mut TasksUi),
) -> Vec<MenuItem<S>> {
    choices
        .iter()
        .map(|c| {
            let mut item = match &c.kind {
                ChoiceKind::Action => MenuItem::action(c.id.clone(), c.label.clone()),
                ChoiceKind::Checkbox(on) => MenuItem::checkbox(c.id.clone(), c.label.clone(), *on),
                ChoiceKind::Radio(on) => MenuItem::radio(c.id.clone(), c.label.clone(), *on),
                ChoiceKind::Label => MenuItem::label(c.label.clone()),
                ChoiceKind::Separator => MenuItem::separator(),
                ChoiceKind::Submenu(sub) => {
                    MenuItem::submenu(c.id.clone(), c.label.clone(), items::<S>(sub, after))
                }
            };
            if let Some(i) = c.icon {
                item = item.icon(i);
            }
            if let Some(g) = c.glyph {
                let tone = crate::row::status_tone(g);
                item = item.leading(move || {
                    StatusIcon::new(status_glyph(g))
                        .color(theme::c(tone))
                        .build()
                });
            }
            if let Some(k) = &c.shortcut {
                item = item.shortcut(k.clone());
            }
            if c.destructive {
                item = item.destructive();
            }
            if c.keep_open {
                item = item.keep_open();
            }
            if c.after_close {
                item = item.after_close();
            }
            item = item.disabled(c.disabled);
            if let Some(pick) = c.pick.clone() {
                item = item.on_select_tx(on_tx::<S>(move |t| {
                    pick.run(t);
                    after(t);
                }));
            }
            item
        })
        .collect()
}

/// A bare text field the List edits in place (the title, search, capture, the decline note):
/// Enter submits, Esc cancels, focus leaving runs `blur`; each a handler on the Tasks state.
pub struct EditField<S> {
    pub key: &'static str,
    pub access: fn(&mut TasksUi) -> &mut TextEdit,
    pub placeholder: &'static str,
    pub submit: fn(&mut TasksUi),
    pub cancel: fn(&mut TasksUi),
    pub change: Option<fn(&mut TasksUi)>,
    pub blur: Option<fn(&mut TasksUi)>,
    pub _s: std::marker::PhantomData<S>,
}

impl<S: TasksHost> EditField<S> {
    pub fn build(self, edit: &TextEdit, size: Token) -> El {
        let fg = theme::c(Token::Foreground);
        let access = self.access;
        let (submit, cancel) = (self.submit, self.cancel);
        let mut input = rune::text_input(
            edit,
            text::font(Family::Sans, size, Token::FontWeightRegular),
        )
        .key(self.key)
        .color(fg)
        .placeholder(self.placeholder, theme::c(Token::MutedForeground))
        .caret(theme::caret(fg), theme::c(Token::TextSelection))
        .single_line()
        .grow(1.0)
        .shrink()
        .min_w(0.0)
        .on_edit(edit_access(move |s: &mut S| access(s.tasks())))
        .on_submit(move |s: &mut S, tx: &mut Tx| lo_tx::<S>(submit)(s, tx))
        .on_input_key(move |s: &mut S, ev: &KeyEvent, tx: &mut Tx| {
            if ev.key != Key::Escape || ev.mods != Default::default() {
                return false;
            }
            lo_tx::<S>(cancel)(s, tx);
            true
        });
        if !self.placeholder.is_empty() {
            input = input.label(self.placeholder);
        }
        if let Some(change) = self.change {
            input = input.on_input_change(move |s: &mut S, _: &mut Tx| lo::<S>(change)(s));
        }
        if let Some(blur) = self.blur {
            input = input.on_focus_change(move |s: &mut S, focused: bool, tx: &mut Tx| {
                if !focused {
                    lo_tx::<S>(blur)(s, tx);
                }
            });
        }
        input
    }
}

/// The filled field well on the small rung (`field-shell.ts` Filled, Sm): the input fill, a
/// border that takes the focus colour, `px-2.5`, `--ctrl-h-sm`.
pub fn filled_shell(key: &str, input: El, focused: bool) -> El {
    let edge = if focused {
        moduo_ui::focus::edge_color()
    } else {
        theme::c(Token::Border)
    };
    rune::row()
        .key(format!("{key}-shell"))
        .w_full()
        .min_w(0.0)
        .items_center()
        .h(theme::px(Token::CtrlHSm))
        .px(sp(2.5))
        .radius(theme::px(Token::RadiusMd))
        .border(1.0, edge)
        .fill(theme::c(Token::Input))
        .child(input)
}

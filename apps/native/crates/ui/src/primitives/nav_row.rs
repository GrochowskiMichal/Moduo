//! The rail row (`nav-row.tsx`), the sidebar row of every module:
//! `[icon] label ……… [indicator] [count ⇄ + ⋯]`.
//!
//! - The count and the actions share one trailing slot: on hover the count fades out and the
//!   actions fade in where it was, so nothing reflows. Keyboard focus in the row shows them too.
//!   ⋯ is a Tab stop, and a right press opens the same menu, so it is never hover-only.
//! - The current destination is not a selection: the neutral `state-active`, never the accent.
//! - F2, a double press or the menu's Rename edit the name in place: Enter saves, Esc throws the
//!   draft away, leaving the field saves; an empty name keeps the old one. Focus goes back to the
//!   row.
//!
//! Controlled, as every primitive: the caller keeps the menus' [`MenuState`]s and one
//! [`NavRenameState`] for the rail in its window state and passes them in with their lenses.

use std::rc::Rc;

use moduo_tokens::Token;
use rune::{el, row, text, text_input, Color, Current, El, Key, KeyEvent, TextEdit, Tx};

use super::avatar::AvatarHue;
use super::context_menu::ContextMenu;
use super::menu::{DropdownMenu, MenuLens, MenuModel, MenuState};
use super::popover::Overlays;
use crate::icon::{icon_in, IconName, IconSize};
use crate::space::sp;
use crate::text::{self as type_, Family};
use crate::{style, theme};

type Handler<S> = Rc<dyn Fn(&mut S)>;
type RenameLens<S> = Rc<dyn for<'a> Fn(&'a mut S) -> &'a mut NavRenameState>;
type OnRename<S> = Rc<dyn Fn(&mut S, &str)>;

/// A rail row's fill: the current destination and a drop target take `state-active`.
pub fn nav_row_fill(current: bool, drop_target: bool) -> Option<Color> {
    (current || drop_target).then(|| theme::c(Token::StateActive))
}

/// The leading dot for a row without an icon (a bucket, a calendar) (`NavRowDot`).
pub fn nav_row_dot(hue: AvatarHue) -> El {
    el().size(sp(2.0), sp(2.0))
        .radius(sp(1.0))
        .fill(hue.color())
}

/// The rail's inline rename: which row's name is being edited, and the draft. One per rail, in
/// the window state; at most one row edits at a time.
#[derive(Clone, Debug)]
pub struct NavRenameState {
    row: Option<String>,
    original: String,
    edit: TextEdit,
}

impl Default for NavRenameState {
    fn default() -> Self {
        Self {
            row: None,
            original: String::new(),
            edit: TextEdit::new(""),
        }
    }
}

impl NavRenameState {
    pub fn new() -> Self {
        Self::default()
    }

    /// Starts editing row `row`'s name, `label` selected in a focused field (hand this to a menu
    /// item's `on_select_tx` with `after_close`).
    pub fn start(&mut self, tx: &mut Tx, row: &str, label: &str) {
        if self.row.is_some() {
            return;
        }
        self.row = Some(row.to_string());
        self.original = label.to_string();
        self.edit = TextEdit::new(label);
        tx.focus_when_shown(field_key(row), false);
    }

    /// The row being renamed.
    pub fn editing(&self) -> Option<&str> {
        self.row.as_deref()
    }

    /// The draft, as typed.
    pub fn draft(&self) -> &str {
        &self.edit.text
    }
}

fn field_key(row: &str) -> String {
    format!("{row}-name")
}

/// The ⋯ trigger or the + action: a 20 px slot button, fading in on the row's hover.
pub(crate) fn slot_button(key: String, icon: IconName, label: String) -> El {
    style::ring(
        row()
            .key(key)
            .role("button")
            .label(label.clone())
            .help(label)
            .focusable(true)
            .size(sp(5.0), sp(5.0))
            .items_center()
            .justify_center()
            .radius(theme::px(Token::RadiusSm))
            .fill(Color::default())
            .hover_fill(theme::c(Token::StateActive))
            .group_opacity(0.0, 1.0)
            .child(icon_in(icon, IconSize::Sm, Token::MutedForeground)),
    )
}

/// The trailing slot: the count (`<id>-count`, hidden at 0), with room for `actions` buttons
/// that fade in over it. Push the buttons with [`slot_at`].
pub(crate) fn count_slot(id: &str, count: Option<u32>, actions: usize) -> El {
    let swaps = actions > 0;
    let mut slot = row().h(sp(5.0)).items_center().justify_end();
    if swaps {
        slot = slot.min_w(sp(5.0) * actions as f32);
    }
    if let Some(n) = count.filter(|n| *n > 0) {
        let mut c = type_::styled(
            n.to_string(),
            type_::font(Family::Sans, Token::TextXs, Token::FontWeightRegular),
            Token::MutedForeground,
        )
        .key(format!("{id}-count"));
        if swaps {
            c = c.group_opacity(1.0, 0.0);
        }
        slot = slot.child(c);
    }
    slot
}

/// A slot button placed `right` points from the slot's end.
pub(crate) fn slot_at(button: El, right: f32) -> El {
    el().pin(None, Some(0.0), Some(right), None).child(button)
}

/// The ⋯ dropdown and the right-press menu: one model, two states (one each).
pub(crate) struct RowMenu<S> {
    pub(crate) model: MenuModel<S>,
    pub(crate) more: (MenuState, MenuLens<S>),
    pub(crate) context: (MenuState, MenuLens<S>),
}

impl<S: 'static> RowMenu<S> {
    /// The ⋯ trigger with its dropdown, placed at the slot's end.
    pub(crate) fn dropdown(&self, id: &str, label: &str, overlays: &mut Overlays) -> El {
        let trigger = slot_button(
            format!("{id}-more"),
            IconName::Ellipsis,
            format!("{label} options"),
        );
        let menu = DropdownMenu::new(
            format!("{id}-more"),
            trigger,
            self.model.clone(),
            &self.more.0,
            self.more.1,
        )
        .build(overlays);
        slot_at(menu, 0.0)
    }

    /// `area` with the same menu on a right press.
    pub(crate) fn context(self, id: &str, area: El, overlays: &mut Overlays) -> El {
        ContextMenu::new(
            format!("{id}-ctx"),
            area,
            self.model,
            &self.context.0,
            self.context.1,
        )
        .grow(false)
        .build(overlays)
    }
}

struct Rename<S> {
    state: NavRenameState,
    lens: RenameLens<S>,
    on_rename: OnRename<S>,
}

/// One rail row (`NavRow`). Keys: `<id>` (the row's button), `<id>-row`, `<id>-count`,
/// `<id>-add`, `<id>-more` (its menu `<id>-more-menu`), `<id>-ctx-menu`, `<id>-name` (the
/// rename field).
pub struct NavRow<S> {
    id: String,
    label: String,
    icon: Option<El>,
    count: Option<u32>,
    current: bool,
    unread: bool,
    disabled: bool,
    indicator: Option<El>,
    menu: Option<RowMenu<S>>,
    on_select: Option<Handler<S>>,
    rename: Option<Rename<S>>,
    on_add: Option<(String, Handler<S>)>,
    level: u8,
    drop_target: bool,
    dragging: bool,
}

impl<S: 'static> NavRow<S> {
    pub fn new(id: impl Into<String>, label: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            icon: None,
            count: None,
            current: false,
            unread: false,
            disabled: false,
            indicator: None,
            menu: None,
            on_select: None,
            rename: None,
            on_add: None,
            level: 0,
            drop_target: false,
            dragging: false,
        }
    }

    /// A 16 px icon or a [`nav_row_dot`]; keeps labels aligned.
    pub fn icon(mut self, el: El) -> Self {
        self.icon = Some(el);
        self
    }

    /// The trailing count; hidden at 0.
    pub fn count(mut self, n: u32) -> Self {
        self.count = Some(n);
        self
    }

    /// The destination you are on.
    pub fn current(mut self, v: bool) -> Self {
        self.current = v;
        self
    }

    /// Something new waits here: the strong weight, never a coloured pill.
    pub fn unread(mut self, v: bool) -> Self {
        self.unread = v;
        self
    }

    pub fn disabled(mut self, v: bool) -> Self {
        self.disabled = v;
        self
    }

    /// An always-visible mark before the slot (drift, unread); it never swaps.
    pub fn indicator(mut self, el: El) -> Self {
        self.indicator = Some(el);
        self
    }

    /// The row's actions, drawn as the ⋯ dropdown (`more`) and as the context menu (`context`):
    /// each keeps its own [`MenuState`]. A Rename item calls [`NavRenameState::start`].
    pub fn menu(
        mut self,
        model: MenuModel<S>,
        more: (&MenuState, MenuLens<S>),
        context: (&MenuState, MenuLens<S>),
    ) -> Self {
        self.menu = Some(RowMenu {
            model,
            more: (more.0.clone(), more.1),
            context: (context.0.clone(), context.1),
        });
        self
    }

    pub fn on_select(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_select = Some(Rc::new(f));
        self
    }

    /// Enables inline rename (F2, a double press, or the menu's Rename): `on_rename` hears a
    /// changed, non-empty name.
    pub fn rename(
        mut self,
        state: &NavRenameState,
        lens: impl for<'a> Fn(&'a mut S) -> &'a mut NavRenameState + 'static,
        on_rename: impl Fn(&mut S, &str) + 'static,
    ) -> Self {
        self.rename = Some(Rename {
            state: state.clone(),
            lens: Rc::new(lens),
            on_rename: Rc::new(on_rename),
        });
        self
    }

    /// A hover "+" just before ⋯; `label` names it ("Add to Inbox" when empty).
    pub fn on_add(mut self, label: impl Into<String>, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_add = Some((label.into(), Rc::new(f)));
        self
    }

    /// Indent for nested rows (0, 1 or 2).
    pub fn level(mut self, level: u8) -> Self {
        self.level = level.min(2);
        self
    }

    pub fn drop_target(mut self, v: bool) -> Self {
        self.drop_target = v;
        self
    }

    pub fn dragging(mut self, v: bool) -> Self {
        self.dragging = v;
        self
    }

    /// The row; its open menus go into `overlays`.
    pub fn build(self, overlays: &mut Overlays) -> El {
        let id = self.id.clone();
        let fill = nav_row_fill(self.current, self.drop_target);
        let fg = if self.current || self.unread || self.drop_target {
            Token::Foreground
        } else {
            Token::MutedForeground
        };
        let pad = match self.level {
            0 => sp(2.0),
            1 => sp(6.0),
            _ => sp(10.0),
        };
        let mut row_el = row()
            .key(format!("{id}-row"))
            .hover_group()
            .items_center()
            .gap(sp(2.5))
            .min_w(0.0)
            .h(theme::px(Token::RowH))
            .pl(pad)
            .pr(sp(1.5))
            .radius(theme::px(Token::RadiusMd))
            .fill(fill.unwrap_or_default());
        if fill.is_none() && !self.disabled {
            row_el = row_el.hover_fill(theme::c(Token::StateHover));
        }
        if self.drop_target {
            row_el = row_el.box_shadow(style::inset_ring(theme::c_alpha(Token::Primary, 60.0)));
        }
        if self.dragging {
            row_el = row_el.opacity(super::list::DRAG_SOURCE_OPACITY);
        }
        if self.disabled {
            row_el = row_el.opacity(0.5);
        }
        let weight = if self.unread {
            Token::FontWeightSemibold
        } else {
            Token::FontWeightMedium
        };
        let icon_slot = |icon: El| {
            row()
                .w(theme::px(Token::Icon))
                .items_center()
                .justify_center()
                .child(icon)
        };
        let editing = self
            .rename
            .as_ref()
            .is_some_and(|r| r.state.row.as_deref() == Some(id.as_str()));
        if editing {
            let r = self.rename.as_ref().expect("editing");
            // A field's 1 px focus edge, not the keyboard's 2 px ring (themes call 22).
            row_el = crate::focus::within_edge(style::with_shadow(row_el, Token::ShadowXs))
                .children(self.icon.map(icon_slot))
                .child(rename_field(&id, r, weight));
        } else {
            row_el = row_el.child(self.main(weight, fg, icon_slot));
        }

        let actions = usize::from(self.menu.is_some()) + usize::from(self.on_add.is_some());
        let mut slot = count_slot(&id, self.count, actions);
        if !self.disabled {
            if let Some((label, add)) = self.on_add {
                let label = if label.is_empty() {
                    format!("Add to {}", self.label)
                } else {
                    label
                };
                let right = if self.menu.is_some() { sp(5.0) } else { 0.0 };
                slot = slot.child(slot_at(
                    slot_button(format!("{id}-add"), IconName::Plus, label)
                        .on_press(move |s: &mut S| add(s)),
                    right,
                ));
            }
            if let Some(menu) = &self.menu {
                slot = slot.child(menu.dropdown(&id, &self.label, overlays));
            }
        }
        let row_el = row_el
            .children(self.indicator.map(|i| row().items_center().child(i)))
            .child(slot);
        match self.menu.filter(|_| !self.disabled) {
            Some(menu) => menu.context(&id, row_el, overlays),
            None => row_el,
        }
    }

    /// The row's button: the icon and the label, select on a press, rename on F2 or a double press.
    fn main(&self, weight: Token, fg: Token, icon_slot: impl Fn(El) -> El) -> El {
        let id = self.id.clone();
        let mut main = row()
            .key(id.clone())
            .role("button")
            .label(self.label.clone())
            .a11y_selected(self.current)
            .focus_selected(self.current)
            .grow(1.0)
            .min_w(0.0)
            .h_full()
            .items_center()
            .gap(sp(2.5));
        if self.current {
            main = main.current(Current::Page);
        }
        if let Some(icon) = &self.icon {
            main = main.child(icon_slot(icon.clone()));
        }
        main = main.child(
            text(self.label.clone())
                .font(type_::font(Family::Display, Token::TextBase, weight))
                .color(theme::c(fg))
                .group_color(theme::c(Token::Foreground))
                .truncate()
                .grow(1.0),
        );
        if self.disabled {
            return main.focusable(false).disabled(true);
        }
        main = style::ring(main.focusable(true).press_on_return());
        if let Some(menu) = &self.menu {
            // A right press puts focus on the row first, so the menu hands it back here.
            let (key, lens) = (id.clone(), menu.context.1);
            main = main.on_secondary_press(move |s: &mut S, p: rune::PointerPress, tx: &mut Tx| {
                tx.focus(key.clone(), false);
                lens(s).open_at(p.x, p.y);
            });
        }
        if let Some(f) = self.on_select.clone() {
            main = main.on_press(move |s: &mut S| f(s));
        }
        if let Some(r) = &self.rename {
            let (dbl, f2) = (r.lens.clone(), r.lens.clone());
            let (label, label2, id2) = (self.label.clone(), self.label.clone(), id.clone());
            main = main
                .on_double_press_tx(move |s: &mut S, tx: &mut Tx| dbl(s).start(tx, &id, &label))
                .on_key(move |s: &mut S, ev: &KeyEvent, tx: &mut Tx| {
                    if ev.key == Key::Function(2) && !ev.mods.cmd && !ev.mods.ctrl && !ev.mods.alt {
                        f2(s).start(tx, &id2, &label2);
                        return true;
                    }
                    false
                });
        }
        main
    }
}

/// The name field while renaming: Enter saves, Esc throws the draft away, leaving saves.
fn rename_field<S: 'static>(id: &str, r: &Rename<S>, weight: Token) -> El {
    let (edit, submit, key, blur) = (
        r.lens.clone(),
        r.lens.clone(),
        r.lens.clone(),
        r.lens.clone(),
    );
    let (save, save_blur) = (r.on_rename.clone(), r.on_rename.clone());
    let (row_a, row_b) = (id.to_string(), id.to_string());
    let field = text_input(
        &r.state.edit,
        type_::font(Family::Display, Token::TextBase, weight),
    )
    .key(field_key(id))
    .single_line()
    .grow(1.0)
    .min_w(0.0)
    .color(theme::c(Token::Foreground))
    .caret(
        theme::caret(theme::c(Token::Foreground)),
        theme::c(Token::TextSelection),
    )
    .select_all_on_focus(true)
    .on_edit(move |s: &mut S| &mut edit(s).edit)
    .on_submit(move |s: &mut S, tx: &mut Tx| {
        finish(s, &*submit, &*save);
        tx.focus(row_a.clone(), false);
    })
    .on_input_key(move |s: &mut S, ev: &KeyEvent, tx: &mut Tx| {
        if ev.key != Key::Escape {
            return false;
        }
        key(s).row = None;
        tx.focus(row_b.clone(), false);
        true
    })
    .on_focus_change(move |s: &mut S, focused: bool, _: &mut Tx| {
        if !focused {
            finish(s, &*blur, &*save_blur);
        }
    });
    row()
        .grow(1.0)
        .min_w(0.0)
        .h_full()
        .items_center()
        .child(field)
}

/// Ends a rename: saves a changed, non-empty name.
fn finish<S>(
    s: &mut S,
    lens: &dyn for<'a> Fn(&'a mut S) -> &'a mut NavRenameState,
    save: &dyn Fn(&mut S, &str),
) {
    let st = lens(s);
    let Some(_) = st.row.take() else { return };
    let next = st.edit.text.trim().to_string();
    st.edit = TextEdit::new("");
    if !next.is_empty() && next != st.original {
        save(s, &next);
    }
}

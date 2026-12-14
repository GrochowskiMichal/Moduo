//! Menus (`dropdown-menu.tsx`, `context-menu.tsx`): one model, two places. A [`MenuModel`] is
//! drawn as a dropdown under a trigger ([`DropdownMenu`]) or as a context menu at the pointer
//! ([`super::context_menu::ContextMenu`]) (the web app's `MenuKit`).
//! Arrows move, Home/End jump, typing jumps, Right opens a submenu and Left closes it, Enter or
//! Space picks, Esc closes and gives focus back. A long menu scrolls inside the window and fades
//! its foot while more waits below. An item that opens a focus-taking surface runs once the menu
//! has closed ([`MenuItem::after_close`]).
//!
//! Controlled: the caller keeps a [`MenuState`] in its window state and passes it in with a lens
//! (`|s: &mut S| &mut s.menu`); the menu opens, highlights and closes through it.

use std::rc::Rc;
use std::time::Duration;

use moduo_tokens::Token;
use rune::{El, Key, KeyEvent, ScrollSpec, Tx};

use super::menu_row;
use super::popover::{pop_in, Overlays, MODAL_HOST};
use crate::icon::IconName;
use crate::space::sp;
use crate::{style, theme};

/// How long typed letters keep adding to one search (Radix's typeahead pause).
pub const TYPEAHEAD_RESET: Duration = Duration::from_millis(1000);

pub(crate) type Select<S> = Rc<dyn Fn(&mut S, &mut Tx)>;
pub(crate) type Lead = Rc<dyn Fn() -> El>;

/// What a row is.
pub(crate) enum Kind<S> {
    Action,
    Checkbox(bool),
    Radio(bool),
    Label,
    Separator,
    Submenu(Vec<MenuItem<S>>),
}

impl<S> Clone for Kind<S> {
    fn clone(&self) -> Self {
        match self {
            Kind::Action => Kind::Action,
            Kind::Checkbox(b) => Kind::Checkbox(*b),
            Kind::Radio(b) => Kind::Radio(*b),
            Kind::Label => Kind::Label,
            Kind::Separator => Kind::Separator,
            Kind::Submenu(c) => Kind::Submenu(c.clone()),
        }
    }
}

/// One row of a menu.
pub struct MenuItem<S> {
    pub(crate) id: String,
    pub(crate) label: String,
    pub(crate) kind: Kind<S>,
    pub(crate) icon: Option<IconName>,
    pub(crate) shortcut: Option<String>,
    pub(crate) destructive: bool,
    pub(crate) disabled: bool,
    pub(crate) keep_open: bool,
    pub(crate) after_close: bool,
    pub(crate) on_select: Option<Select<S>>,
    pub(crate) lead: Option<Lead>,
}

impl<S> Clone for MenuItem<S> {
    fn clone(&self) -> Self {
        Self {
            id: self.id.clone(),
            label: self.label.clone(),
            kind: self.kind.clone(),
            icon: self.icon,
            shortcut: self.shortcut.clone(),
            destructive: self.destructive,
            disabled: self.disabled,
            keep_open: self.keep_open,
            after_close: self.after_close,
            on_select: self.on_select.clone(),
            lead: self.lead.clone(),
        }
    }
}

impl<S: 'static> MenuItem<S> {
    fn new(id: impl Into<String>, label: impl Into<String>, kind: Kind<S>) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            kind,
            icon: None,
            shortcut: None,
            destructive: false,
            disabled: false,
            keep_open: false,
            after_close: false,
            on_select: None,
            lead: None,
        }
    }

    /// A plain item; `id` is its key.
    pub fn action(id: impl Into<String>, label: impl Into<String>) -> Self {
        Self::new(id, label, Kind::Action)
    }

    /// A checkbox item; `on_select` flips it.
    pub fn checkbox(id: impl Into<String>, label: impl Into<String>, checked: bool) -> Self {
        Self::new(id, label, Kind::Checkbox(checked))
    }

    /// One choice of a radio group; `on_select` picks it.
    pub fn radio(id: impl Into<String>, label: impl Into<String>, checked: bool) -> Self {
        Self::new(id, label, Kind::Radio(checked))
    }

    /// A small-caps heading over a group.
    pub fn label(text: impl Into<String>) -> Self {
        let text = text.into();
        Self::new(format!("label-{text}"), text, Kind::Label)
    }

    pub fn separator() -> Self {
        Self::new("separator", "", Kind::Separator)
    }

    pub fn submenu(
        id: impl Into<String>,
        label: impl Into<String>,
        children: Vec<MenuItem<S>>,
    ) -> Self {
        Self::new(id, label, Kind::Submenu(children))
    }

    /// A leading mark that isn't a lucide icon (a status glyph), drawn where the icon goes.
    pub fn leading(mut self, f: impl Fn() -> El + 'static) -> Self {
        self.lead = Some(Rc::new(f));
        self
    }

    pub fn icon(mut self, icon: IconName) -> Self {
        self.icon = Some(icon);
        self
    }

    /// The key it answers to elsewhere, shown at the row's end.
    pub fn shortcut(mut self, keys: impl Into<String>) -> Self {
        self.shortcut = Some(keys.into());
        self
    }

    pub fn destructive(mut self) -> Self {
        self.destructive = true;
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    /// Picking it leaves the menu open (a checkbox you flip several of).
    pub fn keep_open(mut self) -> Self {
        self.keep_open = true;
        self
    }

    /// The action opens something that takes focus (a dialog, a popover, an editor): the menu
    /// closes first, in the same change, so the new surface takes focus and keeps it.
    pub fn after_close(mut self) -> Self {
        self.after_close = true;
        self
    }

    pub fn on_select(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_select = Some(Rc::new(move |s, _| f(s)));
        self
    }

    /// [`MenuItem::on_select`] with the change's transaction (to move focus, say).
    pub fn on_select_tx(mut self, f: impl Fn(&mut S, &mut Tx) + 'static) -> Self {
        self.on_select = Some(Rc::new(f));
        self
    }
}

impl<S> MenuItem<S> {
    pub(crate) fn selectable(&self) -> bool {
        !self.disabled && !matches!(self.kind, Kind::Label | Kind::Separator)
    }

    pub(crate) fn is_submenu(&self) -> bool {
        matches!(self.kind, Kind::Submenu(_))
    }
}

/// What a menu shows, written once and drawn as a dropdown or a context menu.
pub struct MenuModel<S> {
    pub(crate) items: Vec<MenuItem<S>>,
    /// Drawn as a select's list: the check on the right, at least the trigger's width, and the
    /// chosen row highlighted on open.
    pub(crate) select: bool,
    /// The first level's width (`w-48`, `w-56`); else as wide as its rows, at least 8rem.
    pub(crate) width: Option<f32>,
}

impl<S> Clone for MenuModel<S> {
    fn clone(&self) -> Self {
        Self {
            items: self.items.clone(),
            select: self.select,
            width: self.width,
        }
    }
}

impl<S> Default for MenuModel<S> {
    fn default() -> Self {
        Self {
            items: Vec::new(),
            select: false,
            width: None,
        }
    }
}

impl<S> MenuModel<S> {
    pub fn new(items: Vec<MenuItem<S>>) -> Self {
        Self {
            items,
            select: false,
            width: None,
        }
    }

    /// A fixed width for the first level (the web's `className="w-48"`).
    pub fn width(mut self, width: f32) -> Self {
        self.width = Some(width);
        self
    }

    /// The rows, to nest one model inside another as a submenu.
    pub fn into_items(self) -> Vec<MenuItem<S>> {
        self.items
    }

    pub(crate) fn select_list(mut self) -> Self {
        self.select = true;
        self
    }

    /// The row the select list starts on: the chosen radio.
    fn chosen(&self) -> Option<usize> {
        self.items
            .iter()
            .position(|i| matches!(i.kind, Kind::Radio(true)))
    }
}

/// What an open menu keeps between view passes: whether it is open and where, the highlighted
/// row per open level (a level past the first is the submenu of the row highlighted on the level
/// before it), and the typeahead.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct MenuState {
    open: bool,
    at: Option<(f32, f32)>,
    levels: Vec<Option<usize>>,
    typed: String,
    typed_at: f64,
    trigger_w: f32,
}

impl MenuState {
    pub fn is_open(&self) -> bool {
        self.open
    }

    /// Opens under its trigger, nothing highlighted.
    pub fn open(&mut self) {
        self.open = true;
        self.at = None;
        self.levels = vec![None];
        self.typed.clear();
    }

    /// Opens at a window point (a context menu).
    pub fn open_at(&mut self, x: f32, y: f32) {
        self.open();
        self.at = Some((x, y));
    }

    pub fn close(&mut self) {
        self.open = false;
        self.levels.clear();
        self.typed.clear();
    }

    /// Opened or closed from outside (a shortcut), as a press on the trigger would.
    pub fn toggle(&mut self) {
        if self.open {
            self.close();
        } else {
            self.open();
        }
    }

    /// The highlighted row of the innermost open level.
    pub fn highlighted(&self) -> Option<usize> {
        self.levels.last().copied().flatten()
    }

    /// How many levels are open (1 without a submenu, 0 closed).
    pub fn depth(&self) -> usize {
        self.levels.len()
    }

    pub(crate) fn point(&self) -> Option<(f32, f32)> {
        self.at
    }

    /// The pointer rests on row `ix` of level `depth`: it lights, deeper levels close, and a
    /// submenu row opens its submenu.
    pub(crate) fn hover(&mut self, depth: usize, ix: usize, submenu: bool) {
        if self.levels.get(depth).copied().flatten() == Some(ix) && self.levels.len() > depth + 1 {
            return;
        }
        self.levels.truncate(depth + 1);
        if let Some(l) = self.levels.get_mut(depth) {
            *l = Some(ix);
        }
        if submenu {
            self.levels.push(None);
        }
    }
}

/// Points a window state at its menu's state.
pub type MenuLens<S> = fn(&mut S) -> &mut MenuState;

pub(crate) fn items_at<'a, S>(
    model: &'a MenuModel<S>,
    levels: &[Option<usize>],
    depth: usize,
) -> &'a [MenuItem<S>] {
    let mut items = model.items.as_slice();
    for level in levels.iter().take(depth) {
        match level.and_then(|i| items.get(i)).map(|i| &i.kind) {
            Some(Kind::Submenu(children)) => items = children,
            _ => return &[],
        }
    }
    items
}

fn first_selectable<S>(items: &[MenuItem<S>]) -> Option<usize> {
    items.iter().position(MenuItem::selectable)
}

fn last_selectable<S>(items: &[MenuItem<S>]) -> Option<usize> {
    items.iter().rposition(MenuItem::selectable)
}

/// Runs a picked row: a submenu opens, a kept-open item runs and stays, anything else closes
/// the menu (before the action when the action takes focus).
pub(crate) fn pick<S: 'static>(
    s: &mut S,
    lens: MenuLens<S>,
    model: &MenuModel<S>,
    depth: usize,
    ix: usize,
    tx: &mut Tx,
) {
    let levels = lens(s).levels.clone();
    let Some(item) = items_at(model, &levels, depth).get(ix) else {
        return;
    };
    if !item.selectable() {
        return;
    }
    let st = lens(s);
    if let Kind::Submenu(children) = &item.kind {
        st.levels.truncate(depth + 1);
        st.levels[depth] = Some(ix);
        st.levels.push(first_selectable(children));
        return;
    }
    let action = item.on_select.clone();
    if item.keep_open {
        st.levels.truncate(depth + 1);
        st.levels[depth] = Some(ix);
        if let Some(f) = action {
            f(s, tx);
        }
        return;
    }
    if item.after_close {
        st.close();
        if let Some(f) = action {
            f(s, tx);
        }
        return;
    }
    if let Some(f) = action {
        f(s, tx);
    }
    lens(s).close();
}

fn step<S>(items: &[MenuItem<S>], from: Option<usize>, down: bool) -> Option<usize> {
    let n = items.len();
    let mut ix = match (from, down) {
        (None, true) => return first_selectable(items),
        (None, false) => return last_selectable(items),
        (Some(i), _) => i,
    };
    loop {
        if down {
            if ix + 1 >= n {
                return from;
            }
            ix += 1;
        } else {
            if ix == 0 {
                return from;
            }
            ix -= 1;
        }
        if items[ix].selectable() {
            return Some(ix);
        }
    }
}

/// The next row whose label starts with what was typed, from after the highlight.
fn typeahead<S>(items: &[MenuItem<S>], from: Option<usize>, typed: &str) -> Option<usize> {
    let start = from.map_or(0, |i| i + 1);
    let n = items.len();
    (0..n)
        .map(|k| (start + k) % n)
        .find(|&i| items[i].selectable() && items[i].label.to_lowercase().starts_with(typed))
}

/// The menu's keys, on its focused first level. True when the key was the menu's.
pub(crate) fn on_key<S: 'static>(
    s: &mut S,
    lens: MenuLens<S>,
    model: &MenuModel<S>,
    ev: &KeyEvent,
    tx: &mut Tx,
) -> bool {
    let levels = lens(s).levels.clone();
    if levels.is_empty() {
        return false;
    }
    let depth = levels.len() - 1;
    let items = items_at(model, &levels, depth);
    let current = levels[depth];
    let mods = ev.mods;
    let set = |s: &mut S, ix: Option<usize>, tx: &mut Tx| {
        let st = lens(s);
        if let Some(last) = st.levels.last_mut() {
            *last = ix;
        }
        if let Some(item) = ix.and_then(|i| items.get(i)) {
            tx.scroll_into_view(item.id.clone());
        }
    };
    match &ev.key {
        Key::Escape => lens(s).close(),
        Key::Down | Key::Up => set(s, step(items, current, ev.key == Key::Down), tx),
        Key::Home => set(s, first_selectable(items), tx),
        Key::End => set(s, last_selectable(items), tx),
        Key::Right => {
            if let Some(ix) = current.filter(|&i| items[i].is_submenu()) {
                pick(s, lens, model, depth, ix, tx);
            }
        }
        Key::Left if depth > 0 => {
            lens(s).levels.pop();
        }
        Key::Enter => {
            if let Some(ix) = current {
                pick(s, lens, model, depth, ix, tx);
            }
        }
        Key::Text(t) if t == " " => {
            if let Some(ix) = current {
                pick(s, lens, model, depth, ix, tx);
            }
        }
        Key::Text(t) if !mods.cmd && !mods.ctrl && !mods.alt && t.chars().count() == 1 => {
            let now = tx.clock();
            let st = lens(s);
            if now - st.typed_at > TYPEAHEAD_RESET.as_secs_f64() {
                st.typed.clear();
            }
            st.typed.push_str(&t.to_lowercase());
            st.typed_at = now;
            let typed = st.typed.clone();
            // One letter typed again moves on to the next match; more letters refine the match.
            let from = if typed.chars().count() == 1 {
                current
            } else {
                current.map(|i| i.saturating_sub(1))
            };
            if let Some(ix) = typeahead(items, from, &typed) {
                set(s, Some(ix), tx);
            }
        }
        _ => return false,
    }
    true
}

/// Where a menu sits: under its anchor, or at a pointer.
pub(crate) struct Place {
    pub(crate) anchor: String,
    pub(crate) side: rune::Side,
    pub(crate) align: rune::Align,
    pub(crate) gap: f32,
    /// Focus goes back to the anchor on close (a trigger), else to what had it.
    pub(crate) focus_return: bool,
}

/// One level's surface: the rows, scrolling when long, its foot fading while more waits below.
fn surface<S: 'static>(
    key: String,
    model: &Rc<MenuModel<S>>,
    state: &MenuState,
    lens: MenuLens<S>,
    depth: usize,
) -> El {
    let items = items_at(model, &state.levels, depth);
    let highlight = state.levels.get(depth).copied().flatten();
    let sub_open = state.levels.len() > depth + 1;
    let rows = items.iter().enumerate().map(|(ix, item)| {
        let lit = highlight == Some(ix);
        menu_row::row(
            &menu_row::RowCx {
                model: model.clone(),
                lens,
                depth,
                select: model.select,
            },
            ix,
            item,
            (lit && !sub_open, lit && sub_open),
        )
    });
    let min_w = if model.select && depth == 0 {
        sp(32.).max(state.trigger_w)
    } else {
        sp(32.)
    };
    let list = rune::col()
        .key(format!("{key}-list"))
        .padding(sp(1.))
        .shrink()
        .min_h(0.0)
        .scroll(ScrollSpec::default())
        .scroll_edge_fade(theme::px(Token::MenuFade))
        .children(rows);
    let mut el = rune::col()
        .key(key)
        .role("menu")
        .min_w(min_w)
        .min_h(0.0)
        // The rows start inside the 1 px border, as the web's border-box does.
        .padding(1.0) // design-literal: the border's width
        .child(list);
    if let (Some(w), 0) = (model.width, depth) {
        el = el.w(w);
    }
    style::floating_surface(el)
}

/// Pushes every open level into `overlays`: the first at `place`, a modal that holds focus and
/// the keys; each submenu beside its row.
pub(crate) fn push_levels<S: 'static>(
    id: &str,
    model: MenuModel<S>,
    state: &MenuState,
    lens: MenuLens<S>,
    place: Place,
    overlays: &mut Overlays,
) {
    if !state.open {
        return;
    }
    let model = Rc::new(model);
    let keys = model.clone();
    let first = surface(format!("{id}-menu"), &model, state, lens, 0)
        .focusable(true)
        .no_focus_ring()
        .autofocus()
        .on_key(move |s: &mut S, ev: &KeyEvent, tx: &mut Tx| on_key(s, lens, &keys, ev, tx))
        .anchored_fit(place.anchor.clone(), place.side, place.align, place.gap);
    let first = if place.focus_return {
        first.focus_return(place.anchor.clone())
    } else {
        first
    };
    let first = first
        .modal_tx(true, move |s: &mut S, _: &mut Tx| lens(s).close())
        .modal_scope(MODAL_HOST);
    overlays.push(pop_in(first, place.side, place.align));
    for depth in 1..state.levels.len() {
        let parent = items_at(&model, &state.levels, depth - 1);
        let Some(row) = state.levels[depth - 1].and_then(|i| parent.get(i)) else {
            break;
        };
        let sub = surface(format!("{}-sub", row.id), &model, state, lens, depth)
            .anchored_fit(
                row.id.clone(),
                rune::Side::Right,
                rune::Align::Start,
                sp(1.),
            )
            .offset(0.0, -sp(1.));
        overlays.push(pop_in(sub, rune::Side::Right, rune::Align::Start));
    }
}

/// A menu under a trigger, opened by pressing it (the web app's `DropdownMenu`).
pub struct DropdownMenu<S> {
    id: String,
    trigger: El,
    model: MenuModel<S>,
    state: MenuState,
    lens: MenuLens<S>,
    full_width: bool,
}

impl<S: 'static> DropdownMenu<S> {
    /// `id` keys the trigger's anchor (`{id}-anchor`) and the menu (`{id}-menu`).
    pub fn new(
        id: impl Into<String>,
        trigger: El,
        model: MenuModel<S>,
        state: &MenuState,
        lens: MenuLens<S>,
    ) -> Self {
        Self {
            id: id.into(),
            trigger,
            model,
            state: state.clone(),
            lens,
            full_width: false,
        }
    }

    /// The trigger fills its container (a select set to full width).
    pub fn full_width(mut self, full_width: bool) -> Self {
        self.full_width = full_width;
        self
    }

    /// Pushes the open menu into `overlays` and returns the trigger.
    pub fn build(self, overlays: &mut Overlays) -> El {
        let lens = self.lens;
        let open = self.state.open;
        let chosen = self.model.select.then(|| self.model.chosen());
        let anchor = format!("{}-anchor", self.id);
        let trigger = self
            .trigger
            .expanded(open)
            .has_popup(if self.model.select {
                rune::HasPopup::Listbox
            } else {
                rune::HasPopup::Menu
            })
            .on_press(move |s: &mut S| {
                let st = lens(s);
                if st.open {
                    st.close();
                } else {
                    st.open();
                    if let Some(chosen) = chosen {
                        st.levels = vec![chosen];
                    }
                }
            });
        let mut wrapper = rune::row()
            .key(anchor.clone())
            .on_layout(move |s: &mut S, r: [f32; 4]| {
                let st = lens(s);
                if (st.trigger_w - r[2]).abs() > 0.5 {
                    st.trigger_w = r[2];
                }
            })
            .child(if self.full_width {
                trigger.w_full()
            } else {
                trigger
            });
        if self.full_width {
            wrapper = wrapper.w_full();
        }
        push_levels(
            &self.id,
            self.model,
            &self.state,
            lens,
            Place {
                anchor,
                side: rune::Side::Bottom,
                align: rune::Align::Start,
                gap: sp(1.),
                focus_return: true,
            },
            overlays,
        );
        wrapper
    }
}

/// A dropdown from a trigger (the web app's `DropdownMenu`).
pub fn dropdown<S: 'static>(
    id: impl Into<String>,
    trigger: El,
    model: MenuModel<S>,
    state: &MenuState,
    lens: MenuLens<S>,
) -> DropdownMenu<S> {
    DropdownMenu::new(id, trigger, model, state, lens)
}

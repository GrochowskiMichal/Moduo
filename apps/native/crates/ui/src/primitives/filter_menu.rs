//! The add-filter menu (`filter-bar.tsx` `FilterMenu`, `w-64 p-0` in a popover): a "Filter…" field
//! over the dimensions, each with its icon and a chevron; a dimension opens its values with a
//! check on the picked ones; Backspace on an empty field steps back. Typing narrows the list and
//! adds every dimension's matching values ("Priority › High"). The menu knows nothing of what it
//! filters: the caller hands it dimensions and the picked values, and hears each toggle.
//!
//! It is the content of a floating surface: the caller floats it (a [`super::popover`]) and resets
//! its state each time it opens.

use std::rc::Rc;

use moduo_tokens::Token;
use rune::{col, el, row, El, Key, KeyEvent, Tx};

use super::text_field::{FieldVariant, TextField, TextFieldState};

use crate::icon::{icon_in, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::theme::{self, c};

/// One value of a dimension.
#[derive(Clone, Debug, PartialEq)]
pub struct FilterMenuOption {
    pub value: String,
    pub label: String,
}

/// One dimension: its id, label, icon and values.
#[derive(Clone, Debug, PartialEq)]
pub struct FilterMenuDimension {
    pub id: String,
    pub label: String,
    pub icon: Option<IconName>,
    pub options: Vec<FilterMenuOption>,
}

/// One row the menu shows.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum FilterMenuRow {
    /// A dimension: opens its values.
    Dimension { id: String },
    /// A value of the open dimension, or (`jump`) a typed match from any dimension.
    Value {
        dimension: String,
        value: String,
        jump: bool,
    },
}

/// The rows for a menu: the open dimension's matching values, else the matching dimensions and,
/// while something is typed, every dimension's matching values.
pub fn filter_menu_rows(
    dimensions: &[FilterMenuDimension],
    open: Option<&str>,
    query: &str,
) -> Vec<FilterMenuRow> {
    let q = query.trim().to_lowercase();
    let matches = |label: &str| q.is_empty() || label.to_lowercase().contains(&q);
    if let Some(dim) = open.and_then(|o| dimensions.iter().find(|d| d.id == o)) {
        return dim
            .options
            .iter()
            .filter(|o| matches(&o.label))
            .map(|o| FilterMenuRow::Value {
                dimension: dim.id.clone(),
                value: o.value.clone(),
                jump: false,
            })
            .collect();
    }
    let mut rows: Vec<FilterMenuRow> = dimensions
        .iter()
        .filter(|d| matches(&d.label))
        .map(|d| FilterMenuRow::Dimension { id: d.id.clone() })
        .collect();
    if !q.is_empty() {
        for d in dimensions {
            for o in d.options.iter().filter(|o| matches(&o.label)) {
                rows.push(FilterMenuRow::Value {
                    dimension: d.id.clone(),
                    value: o.value.clone(),
                    jump: true,
                });
            }
        }
    }
    rows
}

/// What the menu keeps between view passes: the "Filter…" field, the open dimension and the
/// highlighted row.
#[derive(Clone, Debug, Default)]
pub struct FilterMenuState {
    pub field: TextFieldState,
    pub open_dimension: Option<String>,
    pub highlight: usize,
}

impl FilterMenuState {
    /// Back to the dimension list with an empty field (each time the menu opens).
    pub fn reset(&mut self) {
        self.open_dimension = None;
        self.highlight = 0;
        self.field.set_value("");
    }

    /// What is typed.
    pub fn query(&self) -> &str {
        self.field.value()
    }

    fn open(&mut self, dimension: &str) {
        self.open_dimension = Some(dimension.to_string());
        self.highlight = 0;
        self.field.set_value("");
    }
}

type Lens<S> = Rc<dyn for<'a> Fn(&'a mut S) -> &'a mut FilterMenuState>;
type OnToggle<S> = Rc<dyn Fn(&mut S, &str, &str, &mut Tx)>;

/// The add-filter menu's content: the field over the list.
pub struct FilterMenu<'a, S> {
    id: String,
    state: &'a FilterMenuState,
    lens: Lens<S>,
    dimensions: Rc<Vec<FilterMenuDimension>>,
    picked: Rc<Vec<(String, String)>>,
    on_toggle: Option<OnToggle<S>>,
}

impl<'a, S: 'static> FilterMenu<'a, S> {
    /// A menu keyed `id` (`{id}-input`, `{id}-list`, rows `{id}-dim-…`, `{id}-opt-…`,
    /// `{id}-jump-…`).
    pub fn new(
        id: impl Into<String>,
        state: &'a FilterMenuState,
        lens: impl for<'b> Fn(&'b mut S) -> &'b mut FilterMenuState + 'static,
    ) -> Self {
        Self {
            id: id.into(),
            state,
            lens: Rc::new(lens),
            dimensions: Rc::new(Vec::new()),
            picked: Rc::new(Vec::new()),
            on_toggle: None,
        }
    }

    /// What it offers.
    pub fn dimensions(mut self, dimensions: Vec<FilterMenuDimension>) -> Self {
        self.dimensions = Rc::new(dimensions);
        self
    }

    /// The picked values, as (dimension, value).
    pub fn picked(mut self, picked: Vec<(String, String)>) -> Self {
        self.picked = Rc::new(picked);
        self
    }

    /// A value was picked or unpicked: (dimension, value).
    pub fn on_toggle(mut self, f: impl Fn(&mut S, &str, &str, &mut Tx) + 'static) -> Self {
        self.on_toggle = Some(Rc::new(f));
        self
    }

    fn row_key(&self, row: &FilterMenuRow) -> String {
        match row {
            FilterMenuRow::Dimension { id } => format!("{}-dim-{id}", self.id),
            FilterMenuRow::Value {
                dimension,
                value,
                jump: false,
            } => format!("{}-opt-{dimension}-{value}", self.id),
            FilterMenuRow::Value {
                dimension, value, ..
            } => format!("{}-jump-{dimension}-{value}", self.id),
        }
    }

    fn draw_row(&self, ix: usize, row_: &FilterMenuRow) -> El {
        let lit = ix == self.state.highlight;
        let muted = Token::MutedForeground;
        let find = |d: &str| self.dimensions.iter().find(|x| x.id == d);
        let (name, lead, trail) = match row_ {
            FilterMenuRow::Dimension { id } => {
                let d = find(id);
                (
                    d.map(|d| d.label.clone()).unwrap_or_default(),
                    d.and_then(|d| d.icon)
                        .map(|i| icon_in(i, IconSize::Sm, muted)),
                    icon_in(IconName::ChevronRight, IconSize::Sm, muted),
                )
            }
            FilterMenuRow::Value {
                dimension,
                value,
                jump,
            } => {
                let d = find(dimension);
                let label = d
                    .and_then(|d| d.options.iter().find(|o| &o.value == value))
                    .map(|o| o.label.clone())
                    .unwrap_or_else(|| value.clone());
                let name = match (jump, d) {
                    (true, Some(d)) => format!("{} › {label}", d.label),
                    _ => label,
                };
                let on = self
                    .picked
                    .iter()
                    .any(|(x, v)| x == dimension && v == value);
                let check = icon_in(IconName::Check, IconSize::Sm, Token::Foreground)
                    .opacity(if on { 1.0 } else { 0.0 });
                (name, None, check)
            }
        };
        let ink = if lit {
            Token::Foreground
        } else {
            Token::PopoverForeground
        };
        let mut el_ = row()
            .key(self.row_key(row_))
            .role("option")
            .label(name.clone())
            .focus_selected(lit)
            .items_center()
            .gap(sp(2.0))
            .px(sp(2.0))
            .py(sp(1.5))
            .radius(theme::px(Token::RadiusSm))
            .children(lead)
            .child(
                rune::text(name)
                    .font(text::font(
                        Family::Sans,
                        Token::TextSm,
                        Token::FontWeightRegular,
                    ))
                    .color(c(ink))
                    .grow(1.0)
                    .truncate(),
            )
            .child(trail);
        if lit {
            el_ = el_.fill(c(Token::StateActive));
        }
        let (hover, press) = (self.lens.clone(), self.activate(row_.clone()));
        el_.on_hover(move |s: &mut S| {
            let st = hover(s);
            if st.highlight != ix {
                st.highlight = ix;
            }
        })
        .on_press_tx(move |s: &mut S, tx: &mut Tx| press(s, tx))
    }

    /// What Enter or a press on a row does: open a dimension, or toggle a value.
    fn activate(&self, row_: FilterMenuRow) -> impl Fn(&mut S, &mut Tx) + 'static {
        let (lens, toggle) = (self.lens.clone(), self.on_toggle.clone());
        move |s: &mut S, tx: &mut Tx| match &row_ {
            FilterMenuRow::Dimension { id } => lens(s).open(id),
            FilterMenuRow::Value {
                dimension, value, ..
            } => {
                if let Some(f) = &toggle {
                    f(s, dimension, value, tx);
                }
            }
        }
    }

    pub fn build(self) -> El {
        let rows = filter_menu_rows(
            &self.dimensions,
            self.state.open_dimension.as_deref(),
            self.state.query(),
        );
        let mut list = col()
            .key(format!("{}-list", self.id))
            .role("listbox")
            .padding(sp(1.0))
            .max_h(sp(80.0))
            .scroll(rune::ScrollSpec::default());
        if rows.is_empty() {
            list = list.child(
                el().py(sp(6.0)).justify_center().child(
                    rune::text("No matches.")
                        .font(text::font(
                            Family::Sans,
                            Token::TextSm,
                            Token::FontWeightRegular,
                        ))
                        .color(c(Token::MutedForeground)),
                ),
            );
        }
        for (ix, r) in rows.iter().enumerate() {
            list = list.child(self.draw_row(ix, r));
        }

        let field_lens = self.lens.clone();
        let change_lens = self.lens.clone();
        let input = TextField::new(
            format!("{}-input", self.id),
            &self.state.field,
            move |s: &mut S| &mut field_lens(s).field,
        )
        .variant(FieldVariant::Bare)
        .focus_ring(false)
        .text_size(Token::TextSm)
        .placeholder("Filter…")
        .on_change(move |s: &mut S, _| change_lens(s).highlight = 0)
        .build();

        let actions: Vec<_> = rows
            .iter()
            .map(|r| Rc::new(self.activate(r.clone())))
            .collect();
        let dims = rows.clone();
        let keys = self.lens.clone();
        col()
            .key(format!("{}-body", self.id))
            .w_full()
            .on_key_preview(move |s: &mut S, ev: &KeyEvent, tx: &mut Tx| {
                let m = ev.mods;
                if m.shift || m.cmd || m.alt || m.ctrl || m.logo {
                    return false;
                }
                let n = actions.len();
                let st = keys(s);
                match &ev.key {
                    Key::Down if n > 0 => st.highlight = (st.highlight + 1).min(n - 1),
                    Key::Up => st.highlight = st.highlight.saturating_sub(1),
                    Key::Enter if st.highlight < n => {
                        let f = actions[st.highlight].clone();
                        f(s, tx);
                    }
                    Key::Right if st.highlight < n => {
                        if !matches!(dims[st.highlight], FilterMenuRow::Dimension { .. }) {
                            return false;
                        }
                        let f = actions[st.highlight].clone();
                        f(s, tx);
                    }
                    Key::Backspace if st.query().is_empty() && st.open_dimension.is_some() => {
                        st.open_dimension = None;
                        st.highlight = 0;
                    }
                    _ => return false,
                }
                true
            })
            .child(
                row()
                    .items_center()
                    .gap(sp(2.0))
                    .px(sp(3.0))
                    .h(sp(11.0))
                    .border_sides([0.0, 0.0, 1.0, 0.0], c(Token::Border))
                    // `CommandInput`'s `size-4` search icon.
                    .child(icon_in(
                        IconName::Search,
                        IconSize::Md,
                        Token::MutedForeground,
                    ))
                    .child(el().grow(1.0).min_w(0.0).child(input)),
            )
            .child(list)
    }
}

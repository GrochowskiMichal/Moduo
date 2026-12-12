//! The select (`select.tsx`): a field-shaped trigger showing the choice, and a list under it,
//! aligned to its start and at least its width, with the check on the chosen item. The list is the
//! menu (NF-12) drawn as a select: arrows, typeahead, Enter, Esc and scrolling come from there.

use std::rc::Rc;

use moduo_tokens::Token;
use rune::El;

use super::menu::{DropdownMenu, MenuItem, MenuLens, MenuModel, MenuState};
use super::popover::Overlays;
use super::pressable::pressable;
use super::text_field::FieldVariant;
use crate::icon::{icon, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::theme;

type OnChange<S> = Rc<dyn Fn(&mut S, &str)>;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum SelectSize {
    Sm,
    #[default]
    Default,
}

impl SelectSize {
    pub const ALL: [SelectSize; 2] = [Self::Sm, Self::Default];
}

pub struct Select<S> {
    id: String,
    value: String,
    options: Vec<(String, String)>,
    placeholder: Option<String>,
    size: SelectSize,
    variant: FieldVariant,
    /// The display panel's trigger: bare, on `bg-state-active`, `px-2 gap-1`.
    filled_quiet: bool,
    full_width: bool,
    disabled: bool,
    state: MenuState,
    lens: MenuLens<S>,
    on_change: Option<OnChange<S>>,
}

impl<S: 'static> Select<S> {
    /// `id` keys the trigger (`{id}`), the list (`{id}-menu`) and each option (`{id}-{value}`);
    /// `state` is the list's open state in the window's state, `lens` finds it there.
    pub fn new(
        id: impl Into<String>,
        value: impl Into<String>,
        state: &MenuState,
        lens: MenuLens<S>,
    ) -> Self {
        Self {
            id: id.into(),
            value: value.into(),
            options: Vec::new(),
            placeholder: None,
            size: SelectSize::default(),
            variant: FieldVariant::default(),
            filled_quiet: false,
            full_width: false,
            disabled: false,
            state: state.clone(),
            lens,
            on_change: None,
        }
    }

    /// One choice: its value and its label.
    pub fn option(mut self, value: impl Into<String>, label: impl Into<String>) -> Self {
        self.options.push((value.into(), label.into()));
        self
    }

    /// Shown, muted, while nothing is chosen.
    pub fn placeholder(mut self, text: impl Into<String>) -> Self {
        self.placeholder = Some(text.into());
        self
    }

    pub fn size(mut self, size: SelectSize) -> Self {
        self.size = size;
        self
    }

    pub fn variant(mut self, variant: FieldVariant) -> Self {
        self.variant = variant;
        self
    }

    /// Bare on the active fill, `px-2 gap-1` (the display panel's Group by and Order by,
    /// `display-menu.tsx`).
    pub fn filled_quiet(mut self) -> Self {
        self.variant = FieldVariant::Bare;
        self.filled_quiet = true;
        self
    }

    /// The trigger fills its container instead of fitting its text.
    pub fn full_width(mut self) -> Self {
        self.full_width = true;
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    pub fn on_change(mut self, f: impl Fn(&mut S, &str) + 'static) -> Self {
        self.on_change = Some(Rc::new(f));
        self
    }

    fn trigger(&self) -> El {
        let chosen = self
            .options
            .iter()
            .find(|(v, _)| *v == self.value)
            .map(|(_, l)| l.clone());
        let (shown, muted) = match (chosen, &self.placeholder) {
            (Some(l), _) => (l, false),
            (None, Some(p)) => (p.clone(), true),
            (None, None) => (String::new(), true),
        };
        let height = theme::px(match self.size {
            SelectSize::Sm => Token::CtrlHSm,
            SelectSize::Default => Token::CtrlH,
        });
        let fg = if muted {
            Token::MutedForeground
        } else {
            Token::Foreground
        };
        let mut el = pressable(Some(&self.id), self.disabled, None)
            .role("combobox")
            .label(shown.clone())
            .h(height)
            .items_center()
            .justify_between()
            .gap(if self.filled_quiet { sp(1.) } else { sp(2.) })
            .px(if self.filled_quiet { sp(2.) } else { sp(3.) })
            .radius(theme::px(Token::RadiusMd));
        if self.full_width {
            el = el.w_full();
        }
        if self.disabled {
            el = el.opacity(0.5);
        }
        el = match self.variant {
            FieldVariant::Filled => el
                .border(1.0, theme::c(Token::Border))
                .fill(theme::c(Token::Input)),
            FieldVariant::Ghost => el
                .border(1.0, theme::c_alpha(Token::Hairline, 0.0))
                .hover_border(theme::c(Token::Hairline))
                .hover_fill(theme::c(Token::StateHover)),
            FieldVariant::Bare if self.filled_quiet => el
                .fill(theme::c(Token::StateActive))
                .hover_fill(theme::c(Token::StateActiveHover)),
            FieldVariant::Bare => el,
        };
        // `field-shell.ts`: a trigger's text is text-base.
        el.child(text::styled(
            shown,
            text::font(Family::Sans, Token::TextBase, Token::FontWeightRegular),
            fg,
        ))
        .child(icon(
            IconName::ChevronDown,
            IconSize::Sm,
            theme::c_alpha(Token::MutedForeground, 70.0),
        ))
    }

    /// Pushes the open list into `overlays` and returns the trigger.
    pub fn build(self, overlays: &mut Overlays) -> El {
        let trigger = self.trigger();
        if self.disabled {
            return trigger;
        }
        let items =
            self.options
                .iter()
                .map(|(v, l)| {
                    let change = self.on_change.clone();
                    let picked = v.clone();
                    MenuItem::radio(format!("{}-{v}", self.id), l.clone(), *v == self.value)
                        .on_select(move |s: &mut S| {
                            if let Some(f) = &change {
                                f(s, &picked);
                            }
                        })
                })
                .collect();
        DropdownMenu::new(
            self.id.clone(),
            trigger,
            MenuModel::new(items).select_list(),
            &self.state,
            self.lens,
        )
        .full_width(self.full_width)
        .build(overlays)
    }
}

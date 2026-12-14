//! The select (`select.tsx`): a field-shaped trigger showing the choice, and a list under it,
//! aligned to its start and at least its width, with the check on the chosen item. The list is the
//! menu (NF-12) drawn as a select: arrows, typeahead, Enter, Esc and scrolling come from there.

use std::rc::Rc;

use gpui_kit::{prelude::*, App, ElementId, Role, SharedString, Window};
use moduo_tokens::Token;

use super::menu::{DropdownMenu, MenuItem, MenuModel};
use super::pressable::pressable_in;
use super::roving::Roving;
use super::text_field::FieldVariant;
use crate::icon::{Icon, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::theme;

type OnChange = Rc<dyn Fn(&str, &mut Window, &mut App)>;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum SelectSize {
    Sm,
    #[default]
    Default,
}

impl SelectSize {
    pub const ALL: [SelectSize; 2] = [Self::Sm, Self::Default];
}

#[derive(IntoElement)]
pub struct Select {
    id: SharedString,
    value: SharedString,
    options: Vec<(SharedString, SharedString)>,
    placeholder: Option<SharedString>,
    size: SelectSize,
    variant: FieldVariant,
    /// The display panel's trigger: bare, on `bg-state-active`, `px-2 gap-1`.
    filled_quiet: bool,
    full_width: bool,
    disabled: bool,
    roving: Option<Roving>,
    on_change: Option<OnChange>,
}

impl Select {
    pub fn new(id: impl Into<SharedString>, value: impl Into<SharedString>) -> Self {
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
            roving: None,
            on_change: None,
        }
    }

    /// One choice: its value and its label.
    pub fn option(
        mut self,
        value: impl Into<SharedString>,
        label: impl Into<SharedString>,
    ) -> Self {
        self.options.push((value.into(), label.into()));
        self
    }

    /// Shown, muted, while nothing is chosen.
    pub fn placeholder(mut self, text: impl Into<SharedString>) -> Self {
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

    /// The trigger fills its container instead of fitting its text.
    /// Bare on the active fill, `px-2 gap-1` (the display panel's Group by and Order by,
    /// `display-menu.tsx`).
    pub fn filled_quiet(mut self) -> Self {
        self.variant = FieldVariant::Bare;
        self.filled_quiet = true;
        self
    }

    pub fn full_width(mut self) -> Self {
        self.full_width = true;
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    /// A control in a toolbar's roving row.
    pub fn roving(mut self, roving: &Roving) -> Self {
        self.roving = Some(roving.clone());
        self
    }

    pub fn on_change(mut self, f: impl Fn(&str, &mut Window, &mut App) + 'static) -> Self {
        self.on_change = Some(Rc::new(f));
        self
    }
}

impl RenderOnce for Select {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let chosen = self
            .options
            .iter()
            .find(|(v, _)| *v == self.value)
            .map(|(_, l)| l.clone());
        let (shown, muted) = match (&chosen, &self.placeholder) {
            (Some(l), _) => (l.clone(), false),
            (None, Some(p)) => (p.clone(), true),
            (None, None) => (SharedString::default(), true),
        };
        let height = theme::px(
            cx,
            match self.size {
                SelectSize::Sm => Token::CtrlHSm,
                SelectSize::Default => Token::CtrlH,
            },
        );
        let (el, _) = pressable_in(
            ElementId::Name(self.id.clone()),
            self.disabled,
            None,
            self.roving.as_ref(),
            window,
            cx,
        );
        let fg = theme::color(
            cx,
            if muted {
                Token::MutedForeground
            } else {
                Token::Foreground
            },
        );
        let el = el
            .role(Role::ComboBox)
            .aria_label(shown.clone())
            .h(height)
            .flex()
            .items_center()
            .justify_between()
            .gap(if self.filled_quiet { sp(1.) } else { sp(2.) })
            .px(if self.filled_quiet { sp(2.) } else { sp(3.) })
            .whitespace_nowrap()
            .rounded(theme::px(cx, Token::RadiusMd))
            .text_color(fg)
            .when(self.full_width, |el| el.w_full())
            .when(self.disabled, |el| el.opacity(0.5));
        let el = match self.variant {
            FieldVariant::Filled => el
                .border_1()
                .border_color(theme::color(cx, Token::Border))
                .bg(theme::color(cx, Token::Input)),
            FieldVariant::Ghost => {
                let edge = theme::color(cx, Token::Hairline);
                let fill = theme::color(cx, Token::StateHover);
                el.border_1()
                    .border_color(gpui_kit::transparent_black())
                    .hover(move |s| s.border_color(edge).bg(fill))
            }
            FieldVariant::Bare if self.filled_quiet => {
                let hover = theme::color(cx, Token::StateActiveHover);
                el.bg(theme::color(cx, Token::StateActive))
                    .hover(move |s| s.bg(hover))
            }
            FieldVariant::Bare => el,
        };
        // `field-shell.ts`: a trigger's text is text-base.
        let el = text::font(
            el,
            Family::Sans,
            Token::TextBase,
            Token::FontWeightRegular,
            cx,
        )
        .child(shown)
        .child(
            Icon::new(IconName::ChevronDown)
                .size(IconSize::Sm)
                .color(theme::color_alpha(cx, Token::MutedForeground, 70.0)),
        );
        if self.disabled {
            return el.into_any_element();
        }
        let id = self.id.clone();
        let value = self.value.clone();
        let options = self.options.clone();
        let change = self.on_change.clone();
        DropdownMenu::new(self.id.clone(), el, move |_, _| {
            let items = options
                .iter()
                .map(|(v, l)| {
                    let change = change.clone();
                    let picked = v.clone();
                    MenuItem::radio(format!("{id}-{v}"), l.clone(), *v == value).on_select(
                        move |window, cx| {
                            if let Some(f) = &change {
                                f(&picked, window, cx);
                            }
                        },
                    )
                })
                .collect();
            MenuModel::new(items).select_list()
        })
        .full_width(self.full_width)
        .into_any_element()
    }
}

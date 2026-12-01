//! The breadcrumb (`features/tasks/ui/task-detail-header.tsx`, MOD-118): "● Project › Section"
//! on one line, each crumb a quiet small button whose name shortens with an ellipsis and shows in
//! full on hover, a muted ChevronRight between them.

use std::rc::Rc;

use gpui_kit::TestSupportExt as _;
use gpui_kit::{div, prelude::*, AnyElement, App, ElementId, Role, SharedString, Window};
use moduo_tokens::Token;

use super::avatar::AvatarHue;
use super::pressable::{pressable, OnPress};
use super::tooltip::tooltip;
use crate::icon::{Icon, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::theme;

enum Lead {
    None,
    Icon(IconName),
    Dot(AvatarHue),
}

/// One place in the path.
pub struct Crumb {
    id: SharedString,
    label: SharedString,
    lead: Lead,
    aria_label: Option<SharedString>,
    on_click: Option<OnPress>,
}

impl Crumb {
    pub fn new(id: impl Into<SharedString>, label: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            lead: Lead::None,
            aria_label: None,
            on_click: None,
        }
    }

    /// An icon before the name (Inbox, a lock, ↳ for a parent task).
    pub fn icon(mut self, icon: IconName) -> Self {
        self.lead = Lead::Icon(icon);
        self
    }

    /// A project's hue dot before the name.
    pub fn dot(mut self, hue: AvatarHue) -> Self {
        self.lead = Lead::Dot(hue);
        self
    }

    /// Its spoken name, when the label alone says too little ("Parent task: …").
    pub fn aria_label(mut self, label: impl Into<SharedString>) -> Self {
        self.aria_label = Some(label.into());
        self
    }

    pub fn on_click(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_click = Some(Rc::new(f));
        self
    }

    fn render(self, window: &mut Window, cx: &mut App) -> AnyElement {
        let disabled = self.on_click.is_none();
        let (el, _) = pressable(
            ElementId::Name(self.id.clone()),
            disabled,
            self.on_click,
            window,
            cx,
        );
        let fg = theme::color(cx, Token::Foreground);
        let hover = theme::color(cx, Token::StateHover);
        let el = el
            .aria_label(self.aria_label.unwrap_or_else(|| self.label.clone()))
            .tooltip(tooltip(self.label.clone()))
            .flex()
            .min_w_0()
            .flex_shrink(1.)
            .items_center()
            .gap(sp(1.5))
            .min_h(theme::px(cx, Token::CtrlHSm))
            .px(sp(1.5))
            .py(sp(0.5))
            .rounded(theme::px(cx, Token::RadiusMd))
            .text_color(theme::color(cx, Token::MutedForeground))
            .when(!disabled, |el| {
                el.hover(move |s| s.bg(hover).text_color(fg))
            });
        let el = match self.lead {
            Lead::None => el,
            Lead::Icon(icon) => el.child(Icon::new(icon).size(IconSize::Xs)),
            Lead::Dot(hue) => el.child(
                div()
                    .flex_none()
                    .size(sp(2.))
                    .rounded_full()
                    .bg(hue.color(cx)),
            ),
        };
        text::font(
            el,
            Family::Sans,
            Token::TextXs,
            Token::FontWeightRegular,
            cx,
        )
        .line_height(sp(4.)) // text-xs's own line height, 1rem
        .child(div().min_w_0().truncate().child(self.label))
        .into_any_element()
    }
}

/// The path, one line. Separators are `<id>-separator`, then `<id>-separator-2`, ….
#[derive(IntoElement)]
pub struct Breadcrumb {
    id: SharedString,
    crumbs: Vec<Crumb>,
}

impl Breadcrumb {
    pub fn new(id: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            crumbs: Vec::new(),
        }
    }

    pub fn crumb(mut self, crumb: Crumb) -> Self {
        self.crumbs.push(crumb);
        self
    }
}

impl RenderOnce for Breadcrumb {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let chevron = theme::color(cx, Token::MutedForeground).opacity(0.6); // design-literal: text-muted-foreground/60
        let mut nav = div()
            .id(ElementId::Name(self.id.clone()))
            .role(Role::Navigation)
            .aria_label(SharedString::from("Location"))
            .flex()
            .min_w_0()
            .flex_nowrap()
            .items_center()
            .gap(sp(0.5));
        for (i, crumb) in self.crumbs.into_iter().enumerate() {
            if i > 0 {
                let id = if i == 1 {
                    format!("{}-separator", self.id)
                } else {
                    format!("{}-separator-{i}", self.id)
                };
                nav = nav.child(
                    div()
                        .id(ElementId::Name(id.into()))
                        .test_support()
                        .flex_none()
                        .flex()
                        .child(
                            Icon::new(IconName::ChevronRight)
                                .size(IconSize::Xs)
                                .color(chevron),
                        ),
                );
            }
            nav = nav.child(crumb.render(window, cx));
        }
        nav
    }
}

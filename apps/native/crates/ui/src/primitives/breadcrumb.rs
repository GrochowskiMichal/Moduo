//! The breadcrumb (`features/tasks/ui/task-detail-header.tsx`, MOD-118): "● Project › Section"
//! on one line, each crumb a quiet small button whose name shortens with an ellipsis and shows in
//! full on hover, a muted ChevronRight between them.

use std::rc::Rc;

use moduo_tokens::Token;
use rune::{el, row, text, Color, El};

use super::avatar::AvatarHue;
use crate::icon::{icon, IconName, IconSize};
use crate::space::sp;
use crate::text::{self as type_, Family};
use crate::{style, theme};

type Handler<S> = Rc<dyn Fn(&mut S)>;

enum Lead {
    None,
    Icon(IconName),
    Dot(AvatarHue),
}

/// One place in the path, keyed `id`. Without a press it is plain text (not a Tab stop).
pub struct Crumb<S> {
    id: String,
    label: String,
    lead: Lead,
    aria_label: Option<String>,
    on_press: Option<Handler<S>>,
}

impl<S: 'static> Crumb<S> {
    pub fn new(id: impl Into<String>, label: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            lead: Lead::None,
            aria_label: None,
            on_press: None,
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
    pub fn aria_label(mut self, label: impl Into<String>) -> Self {
        self.aria_label = Some(label.into());
        self
    }

    pub fn on_press(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_press = Some(Rc::new(f));
        self
    }

    fn build(self) -> El {
        let mut el = row()
            .key(self.id)
            .role("button")
            .label(self.aria_label.unwrap_or_else(|| self.label.clone()))
            .help(self.label.clone())
            .shrink()
            .min_w(0.0)
            .items_center()
            .gap(sp(1.5))
            .min_h(theme::px(Token::CtrlHSm))
            .px(sp(1.5))
            .py(sp(0.5))
            .radius(theme::px(Token::RadiusMd))
            .fill(Color::default());
        let fg = theme::c(Token::MutedForeground);
        el = match self.lead {
            Lead::None => el,
            Lead::Icon(i) => {
                el.child(icon(i, IconSize::Xs, fg).group_color(theme::c(Token::Foreground)))
            }
            Lead::Dot(hue) => el.child(
                rune::el()
                    .size(sp(2.0), sp(2.0))
                    .radius(sp(1.0))
                    .fill(hue.color()),
            ),
        };
        // text-xs at its own line height, 1rem.
        let style = type_::font(Family::Sans, Token::TextXs, Token::FontWeightRegular).lh(sp(4.0));
        el = el.child(
            text(self.label)
                .font(style)
                .color(fg)
                .group_color(theme::c(Token::Foreground))
                .truncate(),
        );
        match self.on_press {
            Some(f) => style::ring(
                el.hover_group()
                    .hover_fill(theme::c(Token::StateHover))
                    .focusable(true)
                    .press_on_return()
                    .on_press(move |s: &mut S| f(s)),
            ),
            None => el.focusable(false).disabled(true),
        }
    }
}

/// The path, one line (`Breadcrumb`), labelled "Location". Separators are `<id>-separator`, then
/// `<id>-separator-2`, ….
pub struct Breadcrumb<S> {
    id: String,
    crumbs: Vec<Crumb<S>>,
}

impl<S: 'static> Breadcrumb<S> {
    pub fn new(id: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            crumbs: Vec::new(),
        }
    }

    pub fn crumb(mut self, crumb: Crumb<S>) -> Self {
        self.crumbs.push(crumb);
        self
    }

    pub fn build(self) -> El {
        let mut nav = row()
            .key(self.id.clone())
            .role("navigation")
            .label("Location")
            .min_w(0.0)
            .items_center()
            .gap(sp(0.5));
        for (i, crumb) in self.crumbs.into_iter().enumerate() {
            if i > 0 {
                let key = if i == 1 {
                    format!("{}-separator", self.id)
                } else {
                    format!("{}-separator-{i}", self.id)
                };
                nav = nav.child(el().key(key).a11y_hidden().child(chevron()));
            }
            nav = nav.child(crumb.build());
        }
        nav
    }
}

/// The separator's chevron (`text-muted-foreground/60`).
fn chevron() -> El {
    icon(
        IconName::ChevronRight,
        IconSize::Xs,
        theme::c_alpha(Token::MutedForeground, 60.0),
    )
}

//! The top bar's right cluster and the module placeholder (NV-6, `app-chrome.tsx` :521-606): Help
//! (`help-menu.tsx`), the bell (`notification-center.tsx` :317-334, empty until notifications are
//! native), and the quiet page a module that is not native yet opens in the centre.

use moduo_ui::gpui::{div, prelude::*, App, Context, ElementId, SharedString, Window};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::primitives::{dropdown, Align, MenuItem, MenuModel, Popover};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;
use moduo_ui::tokens::Token;

/// The web app (`_shared/app-origin.ts` CANONICAL_APP_ORIGIN).
pub const WEB_APP: &str = "https://app.moduo.app";
/// `help-links.ts`.
pub const DOCS_URL: &str = "https://moduo.app/docs";
pub const SUPPORT_EMAIL: &str = "support@moduo.app";

/// The web app on one path ("/notes").
pub fn web_url(href: &str) -> String {
    format!("{WEB_APP}{href}")
}

/// A 32 px square bar button, muted until hovered (`help-menu.tsx`, `notification-center.tsx`).
fn square(id: &'static str, label: &'static str, icon: IconName, cx: &App) -> impl IntoElement {
    moduo_ui::findable(div().id(id).aria_label(label))
        .relative()
        .flex()
        .flex_none()
        .items_center()
        .justify_center()
        .size(theme::px(cx, Token::CtrlH))
        .rounded(theme::px(cx, Token::RadiusMd))
        .cursor_pointer()
        .text_color(theme::color(cx, Token::MutedForeground))
        .hover(|s| {
            s.bg(theme::color(cx, Token::StateHover))
                .text_color(theme::color(cx, Token::Foreground))
        })
        .child(Icon::new(icon).size(IconSize::Sm))
}

/// Help: the same menu as React; the items that need unported features open the web app.
pub fn help(cx: &App) -> impl IntoElement {
    let trigger = square("help-menu", "Help", IconName::CircleQuestionMark, cx);
    dropdown("help", trigger, |_, _| {
        let open = |url: String| move |_: &mut Window, cx: &mut App| cx.open_url(&url);
        MenuModel::new(vec![
            MenuItem::action("help-docs", "Docs")
                .icon(IconName::BookOpen)
                .on_select(open(DOCS_URL.into())),
            MenuItem::action("help-shortcuts", "Keyboard shortcuts")
                .icon(IconName::Keyboard)
                .on_select(open(web_url("/tasks"))),
            MenuItem::action("help-whats-in-tasks", "What’s in Tasks")
                .icon(IconName::ListChecks)
                .on_select(open(web_url("/tasks"))),
            MenuItem::separator(),
            MenuItem::action("help-support", "Contact support")
                .icon(IconName::LifeBuoy)
                .on_select(open(format!(
                    "mailto:{SUPPORT_EMAIL}?subject=Moduo%20support"
                ))),
            MenuItem::action("help-bug", "Report a bug")
                .icon(IconName::Bug)
                .on_select(open(web_url("/"))),
        ])
    })
}

/// The bell: its panel stays empty until notifications are native.
pub fn bell(cx: &App) -> impl IntoElement {
    let trigger = square("notifications", "Notifications", IconName::Bell, cx);
    Popover::new("notifications-panel", trigger)
        .align(Align::End)
        .content(|_, cx| {
            let head = text::font(
                div()
                    .px(sp(4.))
                    .py(sp(3.))
                    .border_b_1()
                    .border_color(theme::color(cx, Token::Border))
                    .text_color(theme::color(cx, Token::Foreground))
                    .child("Notifications"),
                Family::Sans,
                Token::TextSm,
                Token::FontWeightMedium,
                cx,
            );
            let empty = text::font(
                moduo_ui::findable(
                    div()
                        .id("notifications-empty")
                        .aria_label("You're all caught up"),
                )
                .px(sp(4.))
                .py(sp(8.))
                .flex()
                .justify_center()
                .text_color(theme::color(cx, Token::MutedForeground))
                .child("You’re all caught up"),
                Family::Sans,
                Token::TextSm,
                Token::FontWeightRegular,
                cx,
            );
            div()
                .w(sp(95.))
                .flex()
                .flex_col()
                .child(head)
                .child(empty)
                .into_any_element()
        })
}

/// A module that is not native yet: its icon and name, a quiet line, and Open in Moduo.
pub struct ModulePlaceholder {
    pub label: &'static str,
    pub icon: IconName,
    pub href: &'static str,
}

impl Render for ModulePlaceholder {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let url = web_url(self.href);
        let link = text::font(
            moduo_ui::findable(div().id("open-in-moduo").aria_label("Open in Moduo"))
                .flex()
                .items_center()
                .gap(sp(1.5))
                .h(theme::px(cx, Token::CtrlH))
                .px(sp(3.))
                .rounded(theme::px(cx, Token::RadiusMd))
                .cursor_pointer()
                .text_color(theme::color(cx, Token::Foreground))
                .hover(|s| s.bg(theme::color(cx, Token::StateHover)))
                .on_click(move |_, _, cx| cx.open_url(&url))
                .child("Open in Moduo")
                .child(Icon::new(IconName::ExternalLink).size(IconSize::Sm)),
            Family::Sans,
            Token::TextSm,
            Token::FontWeightMedium,
            cx,
        );
        let label: SharedString = format!("{} · Not in the native app yet", self.label).into();
        text::font(
            moduo_ui::findable(
                div()
                    .id(ElementId::Name("module-placeholder".into()))
                    .aria_label(label),
            )
            .size_full()
            .flex()
            .flex_col()
            .items_center()
            .justify_center()
            .gap(sp(2.))
            .text_color(theme::color(cx, Token::MutedForeground))
            .child(Icon::new(self.icon).size(IconSize::Lg))
            .child(
                div()
                    .text_color(theme::color(cx, Token::Foreground))
                    .child(self.label),
            )
            .child("Not in the native app yet")
            .child(link),
            Family::Sans,
            Token::TextSm,
            Token::FontWeightRegular,
            cx,
        )
    }
}

/// An empty pane (the placeholder's rail).
pub struct EmptyPane;

impl Render for EmptyPane {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
    }
}

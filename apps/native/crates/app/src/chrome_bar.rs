//! The top bar's right cluster and the module placeholder (NV-6, LC-3; `top-bar-right.tsx`):
//! New, Search and Report a bug (`top-bar-button.tsx`), the bell (`notification-center.tsx`,
//! empty until notifications are native), your avatar menu with Help as a submenu
//! (`help-menu.tsx`, `status-menu.tsx`) and Log out (and its warning while changes wait), and the
//! quiet page a module that is not native yet opens in the centre.

use moduo_ui::primitives::{
    AlertDialog, Align, Button, ButtonVariant, DropdownMenu, IconButton, MenuItem, MenuModel,
    MenuState, Overlays, Popover,
};
use moduo_ui::rune::{self, El, Tx};
use moduo_ui::text::{self, Family};
use moduo_ui::{icon, sp, style, theme, IconName, IconSize, Token};

use crate::chrome::{ask_log_out, ChromeHost, ModuleRow, Person};
use crate::panels::{BarAction, Panes};

/// The web app (`_shared/app-origin.ts` CANONICAL_APP_ORIGIN).
pub const WEB_APP: &str = "https://app.moduo.app";
/// `help-links.ts`.
pub const DOCS_URL: &str = "https://moduo.app/docs";
pub const SUPPORT_EMAIL: &str = "support@moduo.app";

/// The web app on one path ("/notes").
pub fn web_url(href: &str) -> String {
    format!("{WEB_APP}{href}")
}

/// A square bar button, muted until hovered (`notification-center.tsx`).
fn square(key: &'static str, label: &'static str, glyph: IconName) -> El {
    style::state_layer(
        rune::el()
            .key(key)
            .label(label)
            .role("button")
            .focusable(true)
            .size(theme::px(Token::CtrlH), theme::px(Token::CtrlH))
            .center()
            .radius(theme::px(Token::RadiusMd))
            .child(icon::icon_in(glyph, IconSize::Sm, Token::MutedForeground)),
        style::Tone::Quiet,
        false,
    )
}

/// One icon button of the top bar's right group (`top-bar-button.tsx`): the 32 px rung with a
/// 14 px icon, named with its key when it has one.
fn top_button(
    key: &'static str,
    glyph: IconName,
    label: &'static str,
    binding: Option<&str>,
) -> IconButton {
    let mut b = IconButton::new(glyph, label).key(key).quiet(true);
    if let Some(binding) = binding {
        b = b.hint(crate::hotkeys::shown(binding));
    }
    b
}

fn sized(el: El) -> El {
    // `h-8 w-8`: full control height.
    el.size(theme::px(Token::CtrlH), theme::px(Token::CtrlH))
}

/// New (+): a new item in the module you're in (⌘N).
pub fn new_button<S: ChromeHost>() -> El {
    sized(
        top_button("top-new", IconName::Plus, "Create new", Some("new-item"))
            .on_press_tx(|s: &mut S, tx: &mut Tx| s.bar(BarAction::Create, tx))
            .build(),
    )
}

/// Search: the module's own search (⌘K).
pub fn search_button<S: ChromeHost>() -> El {
    sized(
        top_button("top-search", IconName::Search, "Search", Some("palette"))
            .on_press_tx(|s: &mut S, tx: &mut Tx| s.bar(BarAction::Search, tx))
            .build(),
    )
}

/// Report a bug (`ReportBugButton`): the web app's form, until the native app has its own.
pub fn report_bug_button<S: ChromeHost>() -> El {
    let url = web_url("/");
    sized(
        top_button("report-bug", IconName::Bug, "Report a bug", None)
            .on_press_tx(move |_: &mut S, tx: &mut Tx| {
                let _ = tx.open_url(&url);
            })
            .build(),
    )
}

fn link<S: 'static>(id: &str, label: &str, glyph: IconName, url: String) -> MenuItem<S> {
    MenuItem::action(id, label)
        .icon(glyph)
        .on_select_tx(move |_: &mut S, tx: &mut Tx| {
            let _ = tx.open_url(&url);
        })
}

/// Help, a submenu of your menu above Log out (`help-menu.tsx` HelpSubmenu, LC-3): Docs,
/// Keyboard shortcuts, Show me around (where the open module has a first visit: Tasks, AO-10)
/// and Contact support. The shortcuts sheet isn't native yet: it opens the web.
fn help_submenu<S: ChromeHost>(in_tasks: bool) -> MenuItem<S> {
    let mut items = vec![
        link::<S>("help-docs", "Docs", IconName::BookOpen, DOCS_URL.into()),
        link::<S>(
            "help-shortcuts",
            "Keyboard shortcuts",
            IconName::Keyboard,
            web_url("/tasks"),
        )
        .shortcut(crate::hotkeys::shown("help")),
    ];
    if in_tasks {
        items.push(
            MenuItem::action("help-show-me-around", "Show me around")
                .icon(IconName::Compass)
                .after_close()
                .on_select(|s: &mut S| {
                    s.tasks()
                        .out
                        .request(moduo_tasks_ui::ui::UiRequest::OpenDialog(
                            moduo_tasks_ui::dialogs::OpenDialog::Welcome,
                        ));
                    s.run(Vec::new());
                }),
        );
    }
    items.push(MenuItem::separator());
    items.push(link::<S>(
        "help-support",
        "Contact support",
        IconName::LifeBuoy,
        format!("mailto:{SUPPORT_EMAIL}?subject=Moduo%20support"),
    ));
    MenuItem::submenu("help-menu", "Help", items).icon(IconName::CircleQuestionMark)
}

/// The bell: its panel stays empty until notifications are native.
pub fn bell<S: ChromeHost>(ui: &crate::chrome::ChromeUi, ov: &mut Overlays) -> El {
    let mut pop = Popover::new(
        "notifications-panel",
        square("notifications", "Notifications", IconName::Bell),
    )
    .align(Align::End)
    .width(sp(95.0))
    .padding(0.0)
    .open(ui.bell_open)
    .on_open_change(|s: &mut S, open| s.ui().bell_open = open);
    if ui.bell_open {
        let head = rune::el()
            .w_full()
            .px(sp(4.0))
            .py(sp(3.0))
            .border_sides([0.0, 0.0, 1.0, 0.0], theme::c(Token::Border))
            .child(text::styled(
                "Notifications",
                text::font(Family::Sans, Token::TextSm, Token::FontWeightMedium),
                Token::Foreground,
            ));
        let empty = rune::row()
            .w_full()
            .px(sp(4.0))
            .py(sp(8.0))
            .justify_center()
            .child(crate::signin::labelled(
                "notifications-empty",
                "You’re all caught up",
                Token::TextSm,
                Token::MutedForeground,
            ));
        pop = pop.content(rune::col().w_full().child(head).child(empty));
    }
    pop.build(ov)
}

fn avatar_lens<S: ChromeHost>(s: &mut S) -> &mut MenuState {
    &mut s.ui().avatar
}

/// The avatar: who is signed in, and Log out.
pub fn avatar<S: ChromeHost>(
    person: &Person,
    in_tasks: bool,
    ui: &crate::chrome::ChromeUi,
    ov: &mut Overlays,
) -> El {
    let side = theme::px(Token::CtrlH);
    let trigger = rune::el()
        .key("avatar-menu")
        .label("Your status and settings")
        .role("button")
        .focusable(true)
        .size(side, side)
        .center()
        .radius(theme::px(Token::AvatarRadius).min(side / 2.0))
        .border(1.0, theme::c(Token::Border))
        .fill(theme::c(Token::Muted))
        .hover_fill(theme::c(Token::Accent))
        .child(text::styled(
            person.initials(),
            text::font(Family::Sans, Token::TextXs, Token::FontWeightRegular),
            Token::MutedForeground,
        ));
    let trigger = style::ring(trigger);
    let model = MenuModel::new(vec![
        MenuItem::label(person.shown()),
        MenuItem::separator(),
        help_submenu::<S>(in_tasks),
        MenuItem::action("log-out", "Log out")
            .icon(IconName::LogOut)
            .after_close()
            .on_select(|s: &mut S| ask_log_out(s)),
    ]);
    DropdownMenu::new("account", trigger, model, &ui.avatar, avatar_lens::<S>).build(ov)
}

/// "N changes haven't synced yet": Log out anyway, or stay signed in.
pub fn logout_warning<S: ChromeHost>(ui: &crate::chrome::ChromeUi, ov: &mut Overlays) {
    let Some(waiting) = ui.logout_warning else {
        return;
    };
    AlertDialog::new("logout-warning")
        .title(crate::session::waiting_message(waiting))
        .description(crate::session::WAITING_DETAIL)
        .action("Log out anyway")
        .cancel("Stay signed in")
        .on_close(|s: &mut S| s.ui().logout_warning = None)
        .on_action(|s: &mut S| {
            s.ui().logout_warning = None;
            s.log_out();
        })
        .build(ov);
}

/// A module that is not native yet: an empty rail and, in the centre, its icon and name, a quiet
/// line, and Open in Moduo.
pub fn placeholder_panes<S: 'static>(row: &'static ModuleRow) -> Panes {
    let url = web_url(row.href);
    let center = rune::col()
        .key("module-placeholder")
        .label(format!("{} · Not in the native app yet", row.label))
        .w_full()
        .h_full()
        .center()
        .gap(sp(2.0))
        .child(icon::icon_in(
            row.icon,
            IconSize::Lg,
            Token::MutedForeground,
        ))
        .child(text::styled(
            row.label,
            text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
            Token::Foreground,
        ))
        .child(text::styled(
            "Not in the native app yet",
            text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
            Token::MutedForeground,
        ))
        .child(
            Button::new("Open in Moduo")
                .key("open-in-moduo")
                .variant(ButtonVariant::Ghost)
                .trailing(IconName::ExternalLink)
                .on_press_tx(move |_: &mut S, tx: &mut Tx| {
                    let _ = tx.open_url(&url);
                })
                .build(),
        );
    Panes {
        left: rune::el(),
        center,
        right: rune::el(),
        mode: None,
    }
}

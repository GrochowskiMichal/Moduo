//! The gallery: the native app's Storybook. A window that lists sections down the left and draws
//! the chosen one in a scrolling page, under a strip that switches every appearance axis live
//! (theme, shade, accent, density, radius, font, motion). Each section is a module in [`pages`].
//!
//! Every demo keeps its state in the window's one state value, [`Gallery`], through the
//! primitives' own `…State` types and lenses. Headless, `--scene <section>` opens a section
//! (`--list-scenes` lists them) and `--theme light` draws it light: the theme axis starts at
//! "system".

mod pages;
pub mod parts;

use moduo_tokens::{Appearance, Token};
use moduo_ui::primitives::{
    root, Button, ButtonSize, ButtonVariant, NavRow, Overlays, PaneScroll, Toasts,
};
use moduo_ui::rune::{self, col, row, Cx, El, Tx};
use moduo_ui::{icon, text, theme, IconName, IconSize, TextRole};

pub use pages::PAGES;

/// One gallery section: its scene name, the name the sidebar shows, and its page.
pub struct Page {
    pub id: &'static str,
    pub name: &'static str,
    pub view: fn(&Gallery, &mut Overlays) -> El,
}

/// The axes the strip switches, with their values (`tokens.css` header). `None` is the absent
/// attribute: for theme and motion that is "as the system says".
pub const AXES: &[(&str, &[Option<&str>])] = &[
    ("theme", &[None, Some("dark"), Some("light")]),
    (
        "shade",
        &[
            Some("black"),
            Some("warm"),
            Some("cool"),
            Some("slate"),
            Some("plum"),
            Some("forest"),
        ],
    ),
    (
        "accent",
        &[
            Some("mono"),
            Some("pink"),
            Some("violet"),
            Some("blue"),
            Some("green"),
            Some("amber"),
            Some("red"),
            Some("teal"),
        ],
    ),
    (
        "density",
        &[Some("comfortable"), Some("compact"), Some("dense")],
    ),
    ("radius", &[Some("soft"), Some("sharp"), Some("round")]),
    (
        "font",
        &[
            Some("geist"),
            Some("inter"),
            Some("pilat"),
            Some("cal"),
            Some("fraunces"),
            Some("serif"),
            Some("mono"),
        ],
    ),
    ("motion", &[None, Some("full"), Some("reduced")]),
];

/// The window's state: the appearance, the section shown, the toasts, and each page's demos.
pub struct Gallery {
    /// The appearance the strip set. No `theme` axis: follow the system.
    pub appearance: Appearance,
    pub page: usize,
    pub toasts: Toasts<Gallery>,
    pub controls: pages::controls::State,
    pub fields: pages::fields::State,
    pub floating: pages::floating::State,
    pub menus: pages::menus::State,
    pub virt: pages::virtual_list::State,
    pub panels: pages::panels::State,
    pub filters: pages::filters::State,
    pub dates: pages::dates::State,
    pub nav: pages::nav::State,
    pub people: pages::people::State,
    pub lists: pages::lists::State,
    pub command: pages::command::State,
    pub toast_page: pages::toasts::State,
    pub modals: pages::modals::State,
    pub toolbar: pages::toolbar::State,
}

impl Default for Gallery {
    fn default() -> Self {
        Self {
            appearance: Appearance::default().without("theme"),
            page: 0,
            toasts: Toasts::default(),
            controls: Default::default(),
            fields: Default::default(),
            floating: Default::default(),
            menus: Default::default(),
            virt: Default::default(),
            panels: Default::default(),
            filters: Default::default(),
            dates: Default::default(),
            nav: Default::default(),
            people: Default::default(),
            lists: Default::default(),
            command: Default::default(),
            toast_page: Default::default(),
            modals: Default::default(),
            toolbar: Default::default(),
        }
    }
}

impl Gallery {
    /// Shows the section at `index` (clamped).
    pub fn select(&mut self, index: usize) {
        self.page = index.min(PAGES.len() - 1);
    }

    /// Shows the section named `id` (its scene name); an unknown name changes nothing.
    pub fn show(&mut self, id: &str) {
        if let Some(i) = PAGES.iter().position(|p| p.id == id) {
            self.page = i;
        }
    }

    /// Sets one appearance axis (`None` removes it) and switches the app's appearance to it.
    pub fn set_axis(&mut self, axis: &str, value: Option<&str>) {
        self.appearance = match value {
            Some(v) => self.appearance.clone().with(axis, v),
            None => self.appearance.clone().without(axis),
        };
        theme::set_appearance(effective(&self.appearance, theme::is_dark(), false));
    }

    /// Moves `axis` to its next value.
    pub fn cycle(&mut self, axis: &str) {
        let Some((_, values)) = AXES.iter().find(|(a, _)| *a == axis) else {
            return;
        };
        let current = self.appearance.attr(axis);
        let at = values.iter().position(|v| *v == current).unwrap_or(0);
        self.set_axis(axis, values[(at + 1) % values.len()]);
    }
}

/// The appearance drawn: the strip's, with "system" axes filled in from the system.
pub fn effective(appearance: &Appearance, system_dark: bool, system_reduced: bool) -> Appearance {
    let mut a = appearance.clone();
    if a.attr("theme").is_none() {
        a = a.with("theme", if system_dark { "dark" } else { "light" });
    }
    a.prefers_reduced_motion(system_reduced)
}

/// The strip: one chip per axis showing its value ("system" while the system decides); a press
/// moves it on.
fn strip(s: &Gallery) -> El {
    let mut chips = row()
        .w_full()
        .flex_wrap()
        .center_y()
        .gap(theme::px(Token::PanelGap))
        .padding(theme::px(Token::PanelPad))
        .border_sides([0.0, 0.0, 1.0, 0.0], theme::c(Token::Hairline)); // design-literal: border-b, one hairline
    for (axis, _) in AXES {
        let value = s.appearance.attr(axis).unwrap_or("system");
        let axis: &'static str = axis;
        chips = chips.child(
            Button::new(format!("{axis}: {value}"))
                .key(format!("axis-{axis}"))
                .variant(ButtonVariant::Secondary)
                .size(ButtonSize::Sm)
                .on_press(move |s: &mut Gallery| s.cycle(axis))
                .build(),
        );
    }
    chips
}

/// The sidebar: one rail row per section.
fn sidebar(s: &Gallery, overlays: &mut Overlays) -> El {
    let rows = PAGES.iter().enumerate().map(|(i, p)| {
        NavRow::<Gallery>::new(format!("gallery-nav/{}", p.id), p.name)
            .icon(icon::icon_in(
                IconName::LayoutTemplate,
                IconSize::Sm,
                Token::MutedForeground,
            ))
            .current(i == s.page)
            .on_select(move |s: &mut Gallery| s.select(i))
            .build(overlays)
    });
    let list = PaneScroll::new("gallery-nav").children(rows).build();
    col()
        .key("gallery-sidebar")
        .w(theme::px(Token::WidthRail))
        .h_full()
        .min_h(0.0)
        .padding(theme::px(Token::PanelPad))
        .border_sides([0.0, 1.0, 0.0, 0.0], theme::c(Token::Hairline)) // design-literal: border-r, one hairline
        .child(list)
}

/// The window's view.
pub fn view(s: &Gallery, cx: &mut Cx<Gallery>) -> El {
    let drawn = effective(&s.appearance, cx.system_dark(), cx.system_reduced_motion());
    if theme::appearance() != drawn {
        theme::set_appearance(drawn);
    }
    let mut overlays = Overlays::new(cx);
    let page = &PAGES[s.page];
    let nav = sidebar(s, &mut overlays);
    let body = (page.view)(s, &mut overlays);
    overlays.toasts(&s.toasts, |s| &mut s.toasts);
    let title = text::role_text(TextRole::Heading, page.name);
    let content = PaneScroll::new(format!("gallery-scroll/{}", page.id))
        .child(
            col()
                .key(format!("gallery-page/{}", page.id))
                .w_full()
                .padding(theme::px(Token::PanelInset))
                .gap(theme::px(Token::PanelInset))
                .child(title)
                .child(body),
        )
        .build();
    let main = row().w_full().grow(1.0).min_h(0.0).child(nav).child(
        col()
            .grow(1.0)
            .min_w(0.0)
            .h_full()
            .min_h(0.0)
            .child(content),
    );
    let window = col()
        .key("gallery")
        .w_full()
        .h_full()
        .min_h(0.0)
        .fill(theme::c(Token::Background))
        .child(strip(s))
        .child(main);
    root(window, overlays)
}

/// Runs the toasts' clock.
fn poll(s: &mut Gallery, clock: f64, tx: &mut Tx) -> bool {
    s.toasts.poll(clock, tx)
}

/// The app's own window size, so primitives are seen at the size they will live at.
pub const WINDOW: (f32, f32) = (1280.0, 840.0); // design-literal: the app window's size (tauri.conf.json)

/// The window spec: Moduo's fonts and minimum size, a scene per section, the toast clock.
pub fn spec() -> rune::AppSpec<Gallery> {
    rune::AppSpec {
        scenes: pages::SCENES,
        poll: Some(poll),
        ..moduo_ui::spec("Moduo gallery", WINDOW, Gallery::default, view)
    }
}

/// Opens the gallery window (or, headless, renders it: `--snap`, `--scene`, `--theme`).
pub fn run() {
    rune::run(spec());
}

//! NavRow (NF-19): rail rows in every state, a section header and the sidebar footer.

use moduo_ui::primitives::{
    nav_row_dot, AvatarHue, MenuItem, MenuModel, MenuState, NavRenameState, NavRow,
    NavSectionHeader, Overlays, SidebarFooter, SidebarFooterItem, Toast,
};
use moduo_ui::rune::{col, El, Tx};
use moduo_ui::{icon, IconName, IconSize, Token};

use crate::parts::{block, rail};
use crate::Gallery;

pub struct State {
    pub name: String,
    pub current: u8,
    pub folded: bool,
    pub rename: NavRenameState,
    pub more: MenuState,
    pub ctx: MenuState,
    pub sec_more: MenuState,
    pub sec_ctx: MenuState,
}

impl Default for State {
    fn default() -> Self {
        Self {
            name: "Marketing launch".into(),
            current: 0,
            folded: false,
            rename: NavRenameState::new(),
            more: MenuState::default(),
            ctx: MenuState::default(),
            sec_more: MenuState::default(),
            sec_ctx: MenuState::default(),
        }
    }
}

fn glyph(name: IconName) -> El {
    icon::icon_in(name, IconSize::Sm, Token::MutedForeground)
}

fn toast(text: &'static str) -> impl Fn(&mut Gallery) + 'static {
    move |s: &mut Gallery| {
        s.toasts.show(Toast::new(text));
    }
}

fn footer(words: bool) -> El {
    let tag = if words { "words" } else { "icons" };
    SidebarFooter::new(vec![
        SidebarFooterItem::new(
            format!("g-foot-archived-{tag}"),
            IconName::Archive,
            "Archived",
        )
        .active(words)
        .on_select(toast("Archived")),
        SidebarFooterItem::new(
            format!("g-foot-trash-{tag}"),
            IconName::Trash2,
            "Recently deleted",
        )
        .on_select(toast("Recently deleted")),
    ])
    .words(words)
    .build()
}

pub fn view(s: &Gallery, overlays: &mut Overlays) -> El {
    let n = &s.nav;
    let at = n.current;
    let mut rail_col = col()
        .w(rail())
        .child(
            NavRow::new("g-nav-inbox", "Inbox")
                .icon(glyph(IconName::Inbox))
                .count(12)
                .current(at == 0)
                .on_select(|s: &mut Gallery| s.nav.current = 0)
                .build(overlays),
        )
        .child(
            NavRow::new("g-nav-unread", "Design review")
                .icon(glyph(IconName::MessageSquare))
                .count(2)
                .unread(true)
                .current(at == 1)
                .on_select(|s: &mut Gallery| s.nav.current = 1)
                .build(overlays),
        )
        .child(
            NavSectionHeader::new("g-nav-sec", "Projects")
                .count(3)
                .collapsed(n.folded)
                .on_toggle(|s: &mut Gallery| s.nav.folded = !s.nav.folded)
                .on_add("New project", toast("New project"))
                .menu(
                    MenuModel::new(vec![MenuItem::action("g-sec-rename", "Rename section")]),
                    (&n.sec_more, |s: &mut Gallery| &mut s.nav.sec_more),
                    (&n.sec_ctx, |s: &mut Gallery| &mut s.nav.sec_ctx),
                )
                .build(overlays),
        );
    if !n.folded {
        let label = n.name.clone();
        let model = MenuModel::new(vec![
            MenuItem::action("g-nav-rename", "Rename")
                .shortcut("F2")
                .after_close()
                .on_select_tx(move |s: &mut Gallery, tx: &mut Tx| {
                    s.nav.rename.start(tx, "g-nav-proj", &label)
                }),
            MenuItem::action("g-nav-archive", "Archive").on_select(toast("Archived")),
        ]);
        rail_col = rail_col
            .child(
                NavRow::new("g-nav-proj", n.name.clone())
                    .icon(nav_row_dot(AvatarHue::Violet))
                    .count(5)
                    .current(at == 2)
                    .on_select(|s: &mut Gallery| s.nav.current = 2)
                    .rename(
                        &n.rename,
                        |s: &mut Gallery| &mut s.nav.rename,
                        |s: &mut Gallery, next| s.nav.name = next.to_string(),
                    )
                    .on_add("Add to project", toast("Capture into the project"))
                    .menu(
                        model,
                        (&n.more, |s: &mut Gallery| &mut s.nav.more),
                        (&n.ctx, |s: &mut Gallery| &mut s.nav.ctx),
                    )
                    .build(overlays),
            )
            .child(
                NavRow::<Gallery>::new("g-nav-sub", "Launch checklist")
                    .level(1)
                    .icon(nav_row_dot(AvatarHue::Teal))
                    .count(1)
                    .build(overlays),
            )
            .child(
                NavRow::<Gallery>::new("g-nav-drop", "Drop target")
                    .icon(nav_row_dot(AvatarHue::Amber))
                    .drop_target(true)
                    .build(overlays),
            )
            .child(
                NavRow::<Gallery>::new("g-nav-drag", "Drag source")
                    .icon(nav_row_dot(AvatarHue::Blue))
                    .dragging(true)
                    .build(overlays),
            );
    }
    rail_col = rail_col.child(
        NavRow::<Gallery>::new("g-nav-off", "Disabled")
            .icon(glyph(IconName::Inbox))
            .disabled(true)
            .build(overlays),
    );
    col()
        .child(block(
            "Rail rows: F2 or a double press renames; right-press for the menu",
            rail_col,
        ))
        .child(block(
            "Sidebar footer: icons alone, then with their words",
            col().w(rail()).child(footer(false)).child(footer(true)),
        ))
}

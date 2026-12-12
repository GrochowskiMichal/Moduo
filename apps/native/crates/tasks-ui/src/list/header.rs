//! The view header (`plan-view-header.tsx`, NT-29; old `list_header.rs`): the place's title and
//! open count, Search · Filter · Display · ⋯ | the view switch | + New, and the "Sorted by … ·
//! Back to manual order" line under a sort, where a drag is off (TV-U4). The List draws it; the
//! app draws the same over the Board and the Timeline.

use moduo_tasks_core::display::TaskLayout;
use moduo_tasks_core::order::{
    shows_sorted_note, sorted_by_label, TaskOrder, BACK_TO_MANUAL_ORDER,
};
use moduo_tokens::Token;
use moduo_ui::primitives::{
    display_compact_below, Align, Button, ButtonSize, ButtonVariant, Overlays, Popover,
    SegmentedControl, SegmentedSize, ToolbarSeparator,
};
use moduo_ui::rune::{self, El};
use moduo_ui::text::{self, Family};
use moduo_ui::{sp, theme, IconName};

use super::draw::{lo, lo_tx};
use super::ListState;
use crate::host::TasksHost;
use crate::ui::{Ctx, Out, TasksUi};

/// One segment of the view switch.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ViewSwitchItem {
    /// The segment's value and element key (`view-<value>`).
    pub value: &'static str,
    pub label: &'static str,
    pub icon: IconName,
    pub layout: TaskLayout,
}

/// The view switch (`ViewSwitcher`): icon segments on the small rung.
pub const VIEW_SWITCH: [ViewSwitchItem; 3] = [
    ViewSwitchItem {
        value: "list",
        label: "List",
        icon: IconName::List,
        layout: TaskLayout::List,
    },
    ViewSwitchItem {
        value: "board",
        label: "Board",
        icon: IconName::Columns3,
        layout: TaskLayout::Board,
    },
    ViewSwitchItem {
        value: "timeline",
        label: "Timeline",
        icon: IconName::ChartGantt,
        layout: TaskLayout::Timeline,
    },
];

impl ListState {
    /// The header's title: the open view's name, else the place's.
    pub fn title(&self) -> &str {
        &self.title
    }

    /// Open tasks in the place, before Filter and search narrow it (`openCount`); a saved view
    /// counts what it shows.
    pub fn open_count(&self) -> usize {
        self.open_total
    }

    /// The count after the title, when there is one to show.
    pub fn count_label(&self) -> Option<String> {
        (self.open_total > 0).then(|| self.open_total.to_string())
    }

    /// "Sorted by due date" under a sort other than Manual, where a drag is off.
    pub fn sorted_line(&self) -> Option<String> {
        let order = self.display().order;
        if !shows_sorted_note(&self.place, order) {
            return None;
        }
        sorted_by_label(order)
    }

    /// "Back to manual order".
    pub fn back_to_manual(&mut self, ctx: &Ctx, out: &mut Out) {
        self.choose(|d| d.order = TaskOrder::Manual, ctx, out);
    }

    /// "+ New" (and a group's +, the empty state's "Add a task", c, ⌘N): quick add here.
    pub fn open_capture(&self, ctx: &Ctx, out: &mut Out) {
        super::open_capture(ctx, out);
    }
}

/// A ghost control on the small rung (`Button variant="ghost" size="sm"`) that a menu opens from:
/// an icon and a word, or the icon alone (square, still named) in a narrow header.
pub fn ghost_trigger(key: &str, icon: IconName, word: &str, compact: bool) -> El {
    if compact {
        Button::icon_only(icon, word).size(ButtonSize::IconSm)
    } else {
        Button::new(word)
            .leading(icon)
            .variant(ButtonVariant::Ghost)
            .size(ButtonSize::Sm)
            // `px-2` (FilterButton, DisplayMenu's trigger).
            .compact(true)
    }
    .key(key)
    .build()
}

/// Whether the header is narrow (under 576 px: Filter and Display are icons).
pub fn header_compact(t: &TasksUi) -> bool {
    t.list
        .menus
        .header_w
        .is_some_and(|w| w < display_compact_below())
}

/// Draws the view header (`plan-view-header.tsx`): title and count, then Search · Filter ·
/// Display · ⋯ | the view switch | + New in one wrapping row; under 576 px Filter and Display are
/// icons (`display_compact_below`). The "Sorted by … · Back to manual order" line under a sort.
pub fn view_header_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    let l = &t.list;
    let compact = header_compact(t);
    let title_face = text::font(Family::Display, Token::TextLg, Token::FontWeightRegular);
    let mut title = rune::row()
        .grow(1.0)
        .shrink()
        .min_w(sp(40.))
        .items_end()
        .gap(sp(2.))
        .child(
            rune::text(l.title().to_string())
                .key("view-title")
                .label(l.title().to_string())
                .font(title_face)
                .color(theme::c(Token::Foreground))
                .truncate(),
        );
    if let Some(count) = l.count_label() {
        title = title.child(
            text::styled(
                count.clone(),
                // `tabular-nums`
                text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular)
                    .features("'tnum' 1"),
                Token::MutedForeground,
            )
            .key("view-count")
            .label(count)
            // On the title's baseline (React's items-baseline).
            .mb(sp(0.5)),
        );
    }
    let display = {
        let open = l.menus.display_open;
        let mut p = Popover::<S>::new(
            "display-menu",
            ghost_trigger(
                "display-menu-trigger",
                IconName::SlidersHorizontal,
                "Display",
                compact,
            ),
        )
        .align(Align::End)
        .padding(sp(1.5))
        .fill_when_open()
        .width(sp(80.))
        .surface_key("display-menu-panel")
        .open(open)
        .on_open_change(|s: &mut S, open| s.tasks().list.menus.display_open = open);
        if open {
            let mut nested = Overlays::default();
            p = p
                .content(super::display_panel_view::<S>(t, &mut nested))
                .nested(nested);
        }
        p.build(ov)
    };
    // `ml-auto`: the controls take the rest of their line and sit at its right end.
    let controls = rune::row()
        .grow(1.0)
        .justify_end()
        .items_center()
        .gap(sp(1.))
        .child(super::search_view::<S>(t))
        .child(super::filter_menu_view::<S>(t, ov))
        .child(display)
        .child(crate::dialogs::export::export_menu_view::<S>(t, ov))
        .child(ToolbarSeparator::new("view-header-sep-switch").build())
        .child(view_switch_view::<S>(t))
        .child(ToolbarSeparator::new("view-header-sep-new").build())
        .child(
            Button::new("New")
                .key("view-new")
                .leading(IconName::Plus)
                .size(ButtonSize::Sm)
                .on_press_tx(lo_tx::<S>(|t| t.list.open_capture(&t.ctx, &mut t.out)))
                .build(),
        );
    let header = rune::row()
        .key("view-header")
        .label("View header")
        .w_full()
        .flex_wrap()
        .items_center()
        // Rune's order is (row, column): `gap-y-1.5` between wrapped lines, `gap-1` across.
        .gaps(sp(1.5), sp(1.))
        .on_layout(|s: &mut S, r: [f32; 4]| {
            crate::ui::write_if(
                &mut s.tasks().list,
                |l| l.menus.header_w.is_none_or(|w| (w - r[2]).abs() > 0.5),
                |l| l.menus.header_w = Some(r[2]),
            );
        })
        .child(title)
        .child(controls);
    let sorted = l.sorted_line().map(|label| {
        let face = text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular);
        rune::row()
            .items_center()
            .gap(sp(2.))
            .px(sp(2.))
            .child(
                text::styled(label.clone(), face, Token::MutedForeground)
                    .key("sorted-line")
                    .label(label),
            )
            .child(
                text::styled(BACK_TO_MANUAL_ORDER, face, Token::MutedForeground)
                    .key("sorted-line-manual")
                    .label(BACK_TO_MANUAL_ORDER)
                    .on_press(lo::<S>(|t| t.list.back_to_manual(&t.ctx, &mut t.out))),
            )
    });
    rune::col()
        .w_full()
        .gap(sp(1.5))
        .mb(sp(3.))
        .child(header)
        .children(sorted)
}

/// Draws the view switch (`ViewSwitcher`, also over the Board and the Timeline): the icon
/// segmented control on the small rung.
pub fn view_switch_view<S: TasksHost>(t: &TasksUi) -> El {
    let current = t.list.display().layout;
    let value = VIEW_SWITCH
        .iter()
        .find(|i| i.layout == current)
        .map_or("list", |i| i.value);
    let mut seg = SegmentedControl::new("view", value)
        .size(SegmentedSize::Sm)
        .icon_only(true);
    for i in VIEW_SWITCH {
        seg = seg.icon_item(i.value, i.icon, i.label);
    }
    seg.on_change(|s: &mut S, v: &str| {
        let layout = VIEW_SWITCH
            .iter()
            .find(|i| i.value == v)
            .map_or(TaskLayout::List, |i| i.layout);
        lo::<S>(move |t| t.list.set_layout(layout, &t.ctx, &mut t.out))(s)
    })
    .build()
}

//! The view header (`plan-view-header.tsx`, NT-29): the place's title and count, the Display menu
//! (Group by, Order by: a choice applies at once and is remembered for the place), the view switch
//! (List · Board · Timeline, NT-53), and the "Sorted by … · Back to manual
//! order" line under a sort, where a drag is off (TV-U4).

use std::rc::Rc;

use moduo_tasks_core::display::{tasks_display_base, TaskLayout, TasksDisplay, GROUP_BYS};
use moduo_tasks_core::order::{
    shows_sorted_note, sorted_by_label, TaskOrder, BACK_TO_MANUAL_ORDER,
};
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{
    canvas, div, prelude::*, AnyElement, AnyView, App, Context, ElementId, Pixels, SharedString,
    Window,
};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::primitives::{
    display_compact_below, Button, ButtonSize, DropdownMenu, MenuItem, MenuModel, SegmentedControl,
    SegmentedSize, ToolbarSeparator,
};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

use super::TaskList;

const ORDERS: [(TaskOrder, &str); 9] = [
    (TaskOrder::Manual, "Manual"),
    (TaskOrder::Due, "Due date"),
    (TaskOrder::Scheduled, "Scheduled"),
    (TaskOrder::Priority, "Priority"),
    (TaskOrder::Created, "Created"),
    (TaskOrder::Updated, "Updated"),
    (TaskOrder::Title, "Title"),
    (TaskOrder::Status, "Status"),
    (TaskOrder::Id, "ID"),
];

/// The view's own controls before Search (React's `viewControls`), built each frame by the app.
pub type HeaderExtra = Rc<dyn Fn(&mut Window, &mut App) -> Option<AnyElement>>;

/// Where the view switch reports a choice.
pub type OnLayout = Rc<dyn Fn(TaskLayout, &mut Window, &mut App)>;

/// The view switch (List · Board · Timeline, `plan-view-header.tsx` `ViewSwitcher`): the icon
/// segmented control on the small rung. The List's header has it, and so does the header the app
/// shows over the Board and the Timeline.
pub fn view_switch(current: TaskLayout, on: OnLayout, _cx: &App) -> AnyElement {
    let value = match current {
        TaskLayout::List => "list",
        TaskLayout::Board => "board",
        TaskLayout::Timeline => "timeline",
    };
    SegmentedControl::new("view", value)
        .size(SegmentedSize::Sm)
        .icon_only(true)
        .icon_item("list", IconName::List, "List")
        .icon_item("board", IconName::Columns3, "Board")
        .icon_item("timeline", IconName::ChartGantt, "Timeline")
        .on_change(move |v, w, cx| {
            let layout = match v {
                "board" => TaskLayout::Board,
                "timeline" => TaskLayout::Timeline,
                _ => TaskLayout::List,
            };
            on(layout, w, cx)
        })
        .into_any_element()
}

/// A ghost control on the small rung (`Button variant="ghost" size="sm"`) that a menu opens from:
/// an icon and a word, or the icon alone (square) in a narrow header.
pub(super) fn ghost_trigger(
    id: &'static str,
    icon: IconName,
    word: SharedString,
    name: SharedString,
    compact: bool,
    fg: Token,
    cx: &App,
) -> impl IntoElement + Styled + ParentElement + StatefulInteractiveElement {
    let h = theme::px(cx, Token::CtrlHSm);
    let hover = theme::color(cx, Token::StateHover);
    text::font(
        findable(div().id(id).aria_label(name))
            .flex_none()
            .h(h)
            .flex()
            .items_center()
            .gap(sp(1.5))
            .rounded(theme::px(cx, Token::RadiusMd))
            .text_color(theme::color(cx, fg))
            .cursor_pointer()
            .hover(move |s| s.bg(hover))
            .when(compact, |el| el.w(h).justify_center())
            .when(!compact, |el| el.px(sp(2.))),
        Family::Display,
        Token::TextBase,
        Token::FontWeightMedium,
        cx,
    )
    .child(Icon::new(icon).size(IconSize::Sm))
    .when(!compact, |el| el.child(word))
}

impl TaskList {
    /// Where a Display choice is reported, to be kept for the place.
    pub fn on_display(
        &mut self,
        f: impl Fn(String, TasksDisplay, &mut Window, &mut App) + 'static,
    ) {
        self.on_display = Some(Rc::new(f));
    }

    /// The place's remembered Display (from the owner's store).
    pub fn set_display(&mut self, place: &str, display: TasksDisplay, cx: &mut Context<Self>) {
        self.displays.insert(place.to_string(), display);
        self.rebuild();
        cx.notify();
    }

    /// The Display in force for the place now.
    pub fn display(&self) -> TasksDisplay {
        self.displays.get(&self.place).cloned().unwrap_or_else(|| {
            let mut d = tasks_display_base();
            d.group = self.effective_group_by();
            d
        })
    }

    fn choose(
        &mut self,
        f: impl FnOnce(&mut TasksDisplay),
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let mut d = self.display();
        f(&mut d);
        let place = self.place.clone();
        self.displays.insert(place.clone(), d.clone());
        self.rebuild();
        if let Some(cb) = self.on_display.clone() {
            window.defer(cx, move |w, cx| cb(place, d, w, cx));
        }
        cx.notify();
    }

    /// List, Board or Timeline for the place (the view switch): applied at once, kept for the place.
    pub fn set_layout(&mut self, layout: TaskLayout, window: &mut Window, cx: &mut Context<Self>) {
        if self.display().layout != layout {
            self.choose(|d| d.layout = layout, window, cx);
        }
    }

    /// Where the header's "More view options" (⋯) and the view's own controls come from (the app).
    pub fn set_header_slots(&mut self, more: Option<AnyView>, extra: Option<HeaderExtra>) {
        self.header_more = more;
        self.header_extra = extra;
    }

    /// Open tasks in the place, before Filter and search narrow it (`openCount`): the count after
    /// the title.
    pub fn open_count(&self) -> usize {
        self.open_total
    }

    /// The view header (`plan-view-header.tsx`): title and count, then Search · Filter · Display ·
    /// ⋯ | view switch | + New. Under a 576 px header Filter and Display are icons. The List draws it;
    /// the app draws the same over the Board and the Timeline.
    pub fn view_header(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        self.ensure_search_field(window, cx);
        let muted = theme::color(cx, Token::MutedForeground);
        let d = self.display();
        let me = cx.entity().downgrade();
        let width =
            window.use_keyed_state(ElementId::Name("view-header-width".into()), cx, |_, _| {
                None::<Pixels>
            });
        let compact = width.read(cx).is_some_and(|w| w < display_compact_below());
        let menu = {
            let me = me.clone();
            let (group, order) = (d.group, d.order);
            DropdownMenu::new(
                "display-menu",
                ghost_trigger(
                    "display-menu-trigger",
                    IconName::SlidersHorizontal,
                    "Display".into(),
                    "Display".into(),
                    compact,
                    Token::Foreground,
                    cx,
                ),
                move |_, _| {
                    let mut items = vec![MenuItem::label("Group by")];
                    for g in GROUP_BYS {
                        let me = me.clone();
                        items.push(
                            MenuItem::radio(
                                format!("display-group-{}", g.as_str()),
                                moduo_tasks_core::display::group_label(g),
                                g == group,
                            )
                            .on_select(move |w, cx| {
                                me.update(cx, |l, cx| l.choose(|d| d.group = g, w, cx)).ok();
                            }),
                        );
                    }
                    items.push(MenuItem::separator());
                    items.push(MenuItem::label("Order by"));
                    for (o, label) in ORDERS {
                        let me = me.clone();
                        items.push(
                            MenuItem::radio(
                                format!("display-order-{}", o.key()),
                                label,
                                o == order,
                            )
                            .on_select(move |w, cx| {
                                me.update(cx, |l, cx| l.choose(|d| d.order = o, w, cx)).ok();
                            }),
                        );
                    }
                    MenuModel::new(items)
                },
            )
        };
        let switch = {
            let me = me.clone();
            view_switch(
                d.layout,
                Rc::new(move |layout, w, cx| {
                    me.update(cx, |l, cx| l.set_layout(layout, w, cx)).ok();
                }),
                cx,
            )
        };
        let new = {
            let me = me.clone();
            Button::new("view-new", "New")
                .leading(IconName::Plus)
                .size(ButtonSize::Sm)
                .on_click(move |w, cx| {
                    me.update(cx, |l, cx| l.open_capture(w, cx)).ok();
                })
        };
        let count = self.open_count();
        let title = text::font(
            div()
                .flex()
                .min_w_0()
                .flex_grow(1.)
                .flex_basis(sp(40.))
                .items_end()
                .gap(sp(2.))
                .child(
                    findable(
                        div()
                            .id("view-title")
                            .aria_label(SharedString::from(self.title.clone())),
                    )
                    .min_w_0()
                    .truncate()
                    .text_color(theme::color(cx, Token::Foreground))
                    .child(self.title.clone()),
                ),
            Family::Display,
            Token::TextLg,
            Token::FontWeightRegular,
            cx,
        )
        .when(count > 0, |el| {
            el.child(text::font(
                findable(
                    div()
                        .id("view-count")
                        .aria_label(SharedString::from(count.to_string())),
                )
                .flex_none()
                // On the title's baseline (React's items-baseline; GPUI aligns boxes, not text).
                .mb(sp(0.5))
                .text_color(muted)
                .child(count.to_string()),
                Family::Sans,
                Token::TextSm,
                Token::FontWeightRegular,
                cx,
            ))
        });
        let extra = self.header_extra.clone().and_then(|f| f(window, cx));
        let controls = div()
            .ml_auto()
            .flex()
            .flex_none()
            .items_center()
            .gap(sp(1.))
            .children(extra)
            .children(self.search_control(cx))
            .child(self.filter_trigger(compact, cx))
            .child(menu)
            .children(self.header_more.clone())
            .child(ToolbarSeparator::new("view-header-sep-switch"))
            .child(switch)
            .child(ToolbarSeparator::new("view-header-sep-new"))
            .child(new);
        let measure = width.clone();
        let header = findable(div().id("view-header").aria_label("View header"))
            .relative()
            .flex()
            .flex_wrap()
            .items_center()
            .gap_x(sp(1.))
            .gap_y(sp(1.5))
            .child(title)
            .child(controls)
            .child(
                canvas(
                    move |bounds, window, cx| {
                        let w = Some(bounds.size.width);
                        if *measure.read(cx) != w {
                            measure.update(cx, |m, _| *m = w);
                            window.refresh();
                        }
                    },
                    |_, _, _, _| {},
                )
                .absolute()
                .inset_0()
                .size_full(),
            );
        let sorted = (shows_sorted_note(&self.place, d.order))
            .then(|| sorted_by_label(d.order))
            .flatten()
            .map(|label| {
                let me = me.clone();
                div()
                    .flex()
                    .items_center()
                    .gap(sp(2.))
                    .px(sp(2.))
                    .text_color(muted)
                    .child(
                        findable(
                            div()
                                .id("sorted-line")
                                .aria_label(SharedString::from(label.clone())),
                        )
                        .child(label),
                    )
                    .child(
                        findable(
                            div()
                                .id("sorted-line-manual")
                                .aria_label(BACK_TO_MANUAL_ORDER),
                        )
                        .child(BACK_TO_MANUAL_ORDER)
                        .on_click(move |_, w, cx| {
                            me.update(cx, |l, cx| l.choose(|d| d.order = TaskOrder::Manual, w, cx))
                                .ok();
                        }),
                    )
            });
        div()
            .flex()
            .flex_none()
            .flex_col()
            .gap(sp(1.5))
            .mb(sp(3.))
            .child(header)
            .children(sorted)
            .into_any_element()
    }
}

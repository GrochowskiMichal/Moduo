//! The view header (`plan-view-header.tsx`, NT-29): the place's title and count, the Display menu
//! (Group by, Order by: a choice applies at once and is remembered for the place), the view switch
//! (List · Board · Timeline, NT-53), and the "Sorted by … · Back to manual
//! order" line under a sort, where a drag is off (TV-U4).

use std::rc::Rc;

use moduo_tasks_core::display::{tasks_display_base, TaskLayout, TasksDisplay, GROUP_BYS};
use moduo_tasks_core::order::{
    shows_sorted_note, sorted_by_label, TaskOrder, BACK_TO_MANUAL_ORDER,
};
use moduo_tasks_core::GroupBy;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Context, SharedString, Window};
use moduo_ui::primitives::{DropdownMenu, MenuItem, MenuModel};
use moduo_ui::space::sp;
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

/// Where the view switch reports a choice.
pub type OnLayout = Rc<dyn Fn(TaskLayout, &mut Window, &mut App)>;

/// The view switch (List · Board · Timeline, `plan-view-header.tsx`): the List's header has it, and
/// the app shows the same one over the Board and the Timeline.
pub fn view_switch(current: TaskLayout, on: OnLayout, cx: &App) -> AnyElement {
    let fg = theme::color(cx, Token::Foreground);
    let muted = theme::color(cx, Token::MutedForeground);
    let item = |id: &'static str, label: &'static str, layout: TaskLayout| {
        let on = on.clone();
        findable(div().id(id).aria_label(label))
            .cursor_pointer()
            .text_color(if layout == current { fg } else { muted })
            .on_click(move |_, w, cx| on(layout, w, cx))
            .child(label)
    };
    div()
        .flex()
        .items_center()
        .gap(sp(1.))
        .child(item("view-list", "List", TaskLayout::List))
        .child(item("view-board", "Board", TaskLayout::Board))
        .child(item("view-timeline", "Timeline", TaskLayout::Timeline))
        .into_any_element()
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

    pub(super) fn view_header(&self, cx: &mut Context<Self>) -> AnyElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let d = self.display();
        let me = cx.entity().downgrade();
        let menu = {
            let me = me.clone();
            let (group, order) = (d.group, d.order);
            DropdownMenu::new(
                "display-menu",
                findable(div().id("display-menu-trigger").aria_label("Display"))
                    .text_color(muted)
                    .child("Display"),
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
        let header = div()
            .flex()
            .items_center()
            .gap(sp(3.))
            .px(sp(2.))
            .py(sp(1.))
            .child(div().flex_1().min_w_0().truncate().child(format!(
                "{} · {}",
                self.title,
                self.len()
            )))
            .children(self.filter_controls(cx))
            .child(menu)
            .child(switch);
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
        let _ = GroupBy::None;
        div()
            .flex()
            .flex_col()
            .child(header)
            .children(sorted)
            .into_any_element()
    }
}

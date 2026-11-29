//! The view header (`plan-view-header.tsx`, NT-29): the place's title and count, the Display menu
//! (Group by, Order by: a choice applies at once and is remembered for the place), the view switch
//! (List; Board and Timeline off until NT-38 and NT-46), and the "Sorted by … · Back to manual
//! order" line under a sort, where a drag is off (TV-U4).

use std::rc::Rc;

use moduo_tasks_core::display::{tasks_display_base, TasksDisplay, GROUP_BYS};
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
        let switch = div()
            .flex()
            .items_center()
            .gap(sp(1.))
            .child(findable(div().id("view-list").aria_label("List")).child("List"))
            .child(
                findable(div().id("view-board").aria_label("Board"))
                    .text_color(muted)
                    .child("Board"),
            )
            .child(
                findable(div().id("view-timeline").aria_label("Timeline"))
                    .text_color(muted)
                    .child("Timeline"),
            );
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

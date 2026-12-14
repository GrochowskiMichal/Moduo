//! Toolbar, SegmentedControl, Select (NF-13): every size, variant and state.

use std::cell::RefCell;
use std::rc::Rc;

use moduo_tokens::Token;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, SharedString, Window};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{
    Button, ButtonSize, ButtonVariant, Eyebrow, FieldVariant, SegmentedControl, SegmentedSize,
    Select, SelectSize, Toolbar, ToolbarGap, ToolbarGroup, ToolbarPrimary, ToolbarSpacer,
};
use moduo_ui::theme;

use crate::Page;

type Value = Rc<RefCell<SharedString>>;

pub struct ToolbarPage {
    view: Value,
    rail: Value,
    sort: Value,
}

impl Default for ToolbarPage {
    fn default() -> Self {
        let v = |s: &str| Rc::new(RefCell::new(SharedString::from(s.to_string())));
        Self {
            view: v("list"),
            rail: v("plan"),
            sort: v("manual"),
        }
    }
}

fn block(title: &'static str, body: impl IntoElement, cx: &App) -> impl IntoElement {
    div()
        .flex()
        .flex_col()
        .gap(theme::px(cx, Token::PanelGap))
        .pb(theme::px(cx, Token::PanelInset))
        .child(Eyebrow::new(title))
        .child(body)
}

fn set(value: &Value) -> impl Fn(&str, &mut Window, &mut App) + 'static {
    let value = value.clone();
    move |v, window, _| {
        *value.borrow_mut() = SharedString::from(v.to_string());
        window.refresh();
    }
}

fn views(id: &str, value: &Value, size: SegmentedSize) -> SegmentedControl {
    SegmentedControl::new(SharedString::from(id.to_string()), value.borrow().clone())
        .size(size)
        .item("list", "List")
        .item("board", "Board")
        .item("cal", "Calendar")
        .on_change(set(value))
}

fn sorts(id: &str, value: &Value) -> Select {
    Select::new(SharedString::from(id.to_string()), value.borrow().clone())
        .option("manual", "Manual")
        .option("due", "Due date")
        .option("priority", "Priority")
        .option("created", "Created")
        .on_change(set(value))
}

impl Page for ToolbarPage {
    fn name(&self) -> &'static str {
        "Toolbar"
    }

    fn render(&self, window: &mut Window, cx: &mut App) -> AnyElement {
        let toolbar = Toolbar::new("g-tb", window, cx);
        let r = toolbar.roving();
        let header = toolbar
            .child(
                ToolbarGroup::new()
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(theme::px(cx, Token::PanelGap))
                            .child("Inbox")
                            .child("12"),
                    )
                    .child(
                        Button::icon("g-tb-search", IconName::Search, "Search")
                            .size(ButtonSize::IconSm)
                            .roving(&r),
                    )
                    .child(
                        Button::new("g-tb-filter", "Filter")
                            .leading(IconName::ListFilter)
                            .variant(ButtonVariant::Ghost)
                            .size(ButtonSize::Sm)
                            .roving(&r),
                    )
                    .child(
                        // A quiet count after the label, at the tighter padding (Timeline's No date).
                        Button::new("g-tb-no-date", "No date")
                            .leading(IconName::CalendarOff)
                            .count("· 3")
                            .compact(true)
                            .variant(ButtonVariant::Ghost)
                            .size(ButtonSize::Sm)
                            .roving(&r),
                    )
                    .child(
                        Button::new("g-tb-display", "Display")
                            .leading(IconName::SlidersHorizontal)
                            .variant(ButtonVariant::Ghost)
                            .size(ButtonSize::Sm)
                            .roving(&r),
                    )
                    .child(views("g-tb-view", &self.view, SegmentedSize::Sm).roving(&r))
                    .child(
                        sorts("g-tb-sort", &self.sort)
                            .size(SelectSize::Sm)
                            .roving(&r),
                    ),
            )
            .child(ToolbarSpacer::new())
            .child(
                ToolbarPrimary::new().child(
                    Button::new("g-tb-new", "New")
                        .leading(IconName::Plus)
                        .size(ButtonSize::Sm)
                        .roving(&r),
                ),
            );

        let mut gaps = div().flex().flex_col().gap(theme::px(cx, Token::PanelGap));
        for (i, gap) in ToolbarGap::ALL.iter().enumerate() {
            let tb = Toolbar::new(SharedString::from(format!("g-gap-{i}")), window, cx).gap(*gap);
            let r = tb.roving();
            gaps = gaps.child(
                tb.child(
                    Button::icon(
                        SharedString::from(format!("g-gap-{i}-prev")),
                        IconName::ChevronDown,
                        "Previous",
                    )
                    .size(ButtonSize::IconSm)
                    .roving(&r),
                )
                .child(
                    Button::icon(
                        SharedString::from(format!("g-gap-{i}-next")),
                        IconName::ChevronRight,
                        "Next",
                    )
                    .size(ButtonSize::IconSm)
                    .roving(&r),
                )
                .child(Eyebrow::new(["tight", "snug", "default", "row"][i])),
            );
        }

        let mut seg_sizes = div().flex().flex_col().gap(theme::px(cx, Token::PanelGap));
        for (i, size) in SegmentedSize::ALL.iter().enumerate() {
            seg_sizes = seg_sizes.child(views(
                ["g-seg-xs", "g-seg-sm", "g-seg-md"][i],
                &self.view,
                *size,
            ));
        }
        let seg_more = div()
            .flex()
            .flex_col()
            .gap(theme::px(cx, Token::PanelGap))
            .child(
                SegmentedControl::new("g-seg-icons", self.view.borrow().clone())
                    .icon_only(true)
                    .icon_item("list", IconName::List, "List")
                    .icon_item("board", IconName::Columns3, "Board")
                    .icon_item("cal", IconName::Calendar, "Calendar")
                    .on_change(set(&self.view)),
            )
            .child(
                div().w(theme::px(cx, Token::WidthRail)).child(
                    SegmentedControl::new("g-seg-full", self.rail.borrow().clone())
                        .full_width(true)
                        .item("plan", "Plan")
                        .item("queue", "Queue")
                        .on_change(set(&self.rail)),
                ),
            )
            .child(
                SegmentedControl::new("g-seg-lock", self.view.borrow().clone())
                    .item("list", "List")
                    .item("board", "Board")
                    .item_disabled(true)
                    .item("cal", "Calendar")
                    .on_change(set(&self.view)),
            )
            .child(views("g-seg-off", &self.view, SegmentedSize::Default).disabled(true));

        let mut selects = div().flex().flex_col().gap(theme::px(cx, Token::PanelGap));
        for (i, size) in SelectSize::ALL.iter().enumerate() {
            for (j, variant) in [FieldVariant::Filled, FieldVariant::Ghost]
                .iter()
                .enumerate()
            {
                selects = selects.child(
                    sorts(&format!("g-sel-{i}-{j}"), &self.sort)
                        .size(*size)
                        .variant(*variant),
                );
            }
        }
        selects = selects
            .child(
                Select::new("g-sel-empty", "")
                    .placeholder("Pick a status")
                    .option("todo", "To do")
                    .option("done", "Done"),
            )
            .child(sorts("g-sel-off", &self.sort).disabled(true))
            .child(
                div()
                    .w(theme::px(cx, Token::WidthRail))
                    .child(sorts("g-sel-full", &self.sort).full_width()),
            );

        div()
            .flex()
            .flex_col()
            .child(block(
                "Toolbar (one Tab stop; ← → Home End inside)",
                header,
                cx,
            ))
            .child(block("Toolbar gaps", gaps, cx))
            .child(block(
                "SegmentedControl sizes (xs only in section headers)",
                seg_sizes,
                cx,
            ))
            .child(block(
                "SegmentedControl: icon-only, full width, a locked segment, disabled",
                seg_more,
                cx,
            ))
            .child(block(
                "Select: sizes × filled/ghost, placeholder, disabled, full width",
                selects,
                cx,
            ))
            .into_any_element()
    }
}

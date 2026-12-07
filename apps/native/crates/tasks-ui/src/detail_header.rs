//! The detail pane's top (NV-11): the "Details ▾" title row with Add to Focus, Open full page and
//! ⋯ (`right-panel.tsx` ViewMenu, `task-detail-header.tsx` :206-228), and the crumb line with the
//! task's handle at its end (`task-detail-header.tsx` :156-204).
//!
//! The owner runs what the row asks for (`HeaderIntent`): Focus, the full page, "Save as
//! template…" and the timer live in the app, not here.

use std::rc::Rc;

use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, SharedString, Window};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::primitives::{
    ButtonVariant, DropdownMenu, IconButton, IconButtonSize, MenuItem, MenuModel,
};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

/// What the title row asked for, for the task it shows.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HeaderIntent {
    /// Add to Focus, or take it out (`queued` says which it is now).
    ToggleFocus { id: String, queued: bool },
    /// ↗ Open full page.
    OpenPage { id: String },
    /// ⤡ Back to the panel (on the full page).
    ClosePage,
    /// ⋯ → Save as template…
    SaveAsTemplate { id: String },
    /// ⋯ → Track time (opens the task's timer and entries).
    TrackTime { id: String },
}

/// Where the title row's asks go.
pub type OnHeader = Rc<dyn Fn(HeaderIntent, &mut Window, &mut App)>;

fn say(on: &Option<OnHeader>, intent: HeaderIntent) -> impl Fn(&mut Window, &mut App) + 'static {
    let on = on.clone();
    move |w, cx| {
        if let Some(f) = on.as_ref() {
            f(intent.clone(), w, cx);
        }
    }
}

/// "Details ▾" and, right-aligned, the task's actions.
pub(crate) fn title_row(
    id: &str,
    queued: bool,
    editable: bool,
    on: &Option<OnHeader>,
    cx: &App,
) -> AnyElement {
    let fg = theme::color(cx, Token::Foreground);
    let muted = theme::color(cx, Token::MutedForeground);
    let hover = theme::color(cx, Token::StateHover);
    // The panel's one view, as a menu (React lists the panel's views here).
    let view = text::font(
        findable(
            div()
                .id("detail-panel-view")
                .aria_label("Panel view: Details"),
        ),
        // The ghost Button's face and size (`button.tsx`: font-display text-base).
        Family::Display,
        Token::TextBase,
        Token::FontWeightMedium,
        cx,
    )
    .flex()
    .items_center()
    .gap(sp(1.))
    .h(theme::px(cx, Token::RowHSm))
    .px(sp(2.))
    .rounded(theme::px(cx, Token::RadiusMd))
    .text_color(fg)
    .hover(move |s| s.bg(hover))
    .child(text::Label::new("Details"))
    .child(
        Icon::new(IconName::ChevronDown)
            .size(IconSize::Sm)
            .color(muted),
    );
    let view = DropdownMenu::new("detail-panel-view-menu", view, |_, _| {
        MenuModel::new(vec![MenuItem::radio(
            "detail-view-details",
            "Details",
            true,
        )])
    });
    let actions = task_actions(id, queued, editable, false, on).ml_auto();
    div()
        .flex()
        .flex_none()
        .items_center()
        .gap(sp(1.))
        .min_h(theme::px(cx, Token::RowH))
        .child(view)
        .child(actions)
        .into_any_element()
}

/// The task's own actions: Add to Focus, ⤢ (the pane) or ⤡ (the full page's header), ⋯.
pub(crate) fn task_actions(
    id: &str,
    queued: bool,
    editable: bool,
    page: bool,
    on: &Option<OnHeader>,
) -> moduo_ui::gpui::Div {
    let mut actions = div().flex().flex_none().items_center().gap(sp(1.));
    if editable {
        let label = if queued { "In Focus" } else { "Add to Focus" };
        actions = actions.child(
            IconButton::new("detail-focus", IconName::ListChecks, label)
                .size(IconButtonSize::Sm)
                .variant(if queued {
                    ButtonVariant::Secondary
                } else {
                    ButtonVariant::Ghost
                })
                .pressed(queued)
                .on_click(say(
                    on,
                    HeaderIntent::ToggleFocus {
                        id: id.into(),
                        queued,
                    },
                )),
        );
    }
    actions = actions.child(if page {
        IconButton::new(
            "detail-close-page",
            IconName::Minimize2,
            "Back to the panel",
        )
        .size(IconButtonSize::Sm)
        .on_click(say(on, HeaderIntent::ClosePage))
    } else {
        IconButton::new("detail-open-page", IconName::Maximize2, "Open full page")
            .size(IconButtonSize::Sm)
            .on_click(say(on, HeaderIntent::OpenPage { id: id.into() }))
    });
    let (on2, id2) = (on.clone(), id.to_string());
    actions = actions.child(DropdownMenu::new(
        "detail-more-menu",
        IconButton::new("detail-more", IconName::Ellipsis, "More actions")
            .size(IconButtonSize::Sm)
            .variant(ButtonVariant::Ghost),
        move |_, _| {
            let mut items = Vec::new();
            if editable {
                items.push(
                    MenuItem::action("detail-track-time", "Track time")
                        .icon(IconName::Timer)
                        .on_select(say(&on2, HeaderIntent::TrackTime { id: id2.clone() })),
                );
                items.push(
                    MenuItem::action("detail-save-template", "Save as template…")
                        .icon(IconName::LayoutTemplate)
                        .after_close()
                        .on_select(say(&on2, HeaderIntent::SaveAsTemplate { id: id2.clone() })),
                );
            }
            MenuModel::new(items)
        },
    ));
    actions
}

/// The crumbs, then the handle at the line's end, quieter, never shortened.
pub(crate) fn crumb_line(crumbs: Vec<AnyElement>, handle: Option<String>, cx: &App) -> AnyElement {
    let chevron = theme::color(cx, Token::MutedForeground).opacity(0.6); // design-literal: text-muted-foreground/60
    let mut nav = div()
        .flex()
        .flex_1()
        .min_w_0()
        .flex_nowrap()
        .items_center()
        .gap(sp(0.5));
    for (i, c) in crumbs.into_iter().enumerate() {
        if i > 0 {
            nav = nav.child(
                div().flex_none().flex().child(
                    Icon::new(IconName::ChevronRight)
                        .size(IconSize::Xs)
                        .color(chevron),
                ),
            );
        }
        nav = nav.child(c);
    }
    let subtle = theme::color(cx, Token::SubtleForeground);
    let handle = handle.map(|h| {
        text::tabular(text::font(
            findable(
                div()
                    .id("detail-handle")
                    .aria_label(SharedString::from(format!("Copy {h}"))),
            ),
            Family::Sans,
            Token::TextXs,
            Token::FontWeightRegular,
            cx,
        ))
        .flex_none()
        .flex()
        .items_center()
        .min_h(theme::px(cx, Token::CtrlHSm))
        .px(sp(1.5))
        .whitespace_nowrap()
        .text_color(subtle)
        .child(text::Label::new(h))
    });
    div()
        .flex()
        .flex_none()
        .items_center()
        .gap(sp(1.))
        .min_h(theme::px(cx, Token::CtrlH))
        // The crumbs' fill pulls out to the column's edge; their text stays on it.
        .ml(-sp(1.5))
        .child(nav)
        .children(handle)
        .into_any_element()
}

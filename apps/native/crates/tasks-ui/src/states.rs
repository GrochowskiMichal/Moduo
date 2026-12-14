//! The List's states (`task-view-states.tsx`: `TaskListSkeleton` :55-81, `TasksEmptyScope` :134;
//! `truncation-notice.tsx`): still rows while loading, the empty place, the "Showing N of M" strip.
//!
//! The traps this file exists for:
//!   - **Not loaded is not empty**: before the first answer the List says it is loading and never
//!     "No tasks"; only a loaded place with no rows names itself as empty.
//!   - **A read cut at its ceiling is never silent** (SCALE-1): the strip offers no remedy, since
//!     search and filters run over what's loaded and could not reach the missing rows.

use moduo_sync_kernel::collection::Truncation;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, SharedString};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::primitives::{Button, ButtonSize, ButtonVariant, EmptyState, Kbd};
use moduo_ui::space::sp;
use moduo_ui::theme;

/// The eight rows' title bars, as fractions of the row (`LIST_ROWS`).
const ROWS: [f32; 8] = [
    3. / 5.,
    1. / 2.,
    2. / 3.,
    5. / 12.,
    3. / 5.,
    1. / 2.,
    2. / 3.,
    5. / 12.,
];

/// Rows while tasks load, announced at once as loading (`TaskListSkeleton`): at the density's
/// row height, a status dot, a title bar and a short bar at the end, all still (`STILL_BAR`:
/// `rounded-sm bg-muted`, no pulse).
pub fn skeleton(cx: &App) -> AnyElement {
    let row_h = theme::px(cx, Token::RowH);
    let fill = theme::color(cx, Token::Muted);
    let radius = theme::px(cx, Token::RadiusSm);
    let bar = move || div().flex_none().h(sp(3.)).rounded(radius).bg(fill);
    findable(
        div()
            .id("task-list-skeleton")
            .aria_label(SharedString::from("Loading tasks")),
    )
    .flex()
    .flex_col()
    .pt(sp(1.))
    .children(ROWS.iter().map(|width| {
        div()
            .flex()
            .items_center()
            .gap(sp(3.))
            .h(row_h)
            .pl(sp(2.))
            .pr(sp(2.5))
            .child(
                div()
                    .flex_none()
                    .size(theme::px(cx, Token::IconSm))
                    .rounded_full()
                    .bg(fill),
            )
            .child(bar().w(moduo_ui::gpui::relative(*width)))
            .child(bar().ml_auto().w(sp(10.)))
    }))
    .into_any_element()
}

/// A loaded place with no tasks: name it.
pub fn empty_place(title: &str) -> AnyElement {
    // Upcoming with nothing dated (`view-empty-states.tsx` UpcomingEmpty).
    if title == "Upcoming" {
        return findable(div().id("upcoming-empty").aria_label("Nothing dated yet"))
            .size_full()
            .child(
                EmptyState::new("Nothing dated yet")
                    .hint("Tasks with a due date or a work session show here, by day."),
            )
            .into_any_element();
    }
    let label = format!("No tasks in {title}");
    findable(
        div()
            .id("task-list-empty")
            .aria_label(SharedString::from(label.clone())),
    )
    .size_full()
    .child(EmptyState::new(label))
    .into_any_element()
}

/// What a press in the empty state runs.
pub type OnEmptyPress = Box<dyn Fn(&mut moduo_ui::gpui::Window, &mut App) + 'static>;

/// A loaded place with no tasks, as `TasksEmptyScope` draws it: "No tasks in …", and for someone
/// who may edit, "+ Add a task" and "or press C to capture". A project grouped by section adds
/// "+ Add section" under it, the empty state then at the top instead of centred.
pub fn empty_scope(
    title: &str,
    capture: Option<OnEmptyPress>,
    add_section: Option<OnEmptyPress>,
    cx: &App,
) -> AnyElement {
    if title == "Upcoming" || capture.is_none() {
        return empty_place(title);
    }
    let label = format!("No tasks in {title}");
    let mut state = EmptyState::new(label.clone());
    if let Some(f) = capture {
        state = state
            .action(
                Button::new("task-list-empty-add", "Add a task")
                    .variant(ButtonVariant::Secondary)
                    .size(ButtonSize::Sm)
                    .leading(IconName::Plus)
                    .on_click(move |w, cx| f(w, cx)),
            )
            .hint_with(
                div()
                    .flex()
                    .items_center()
                    // A space's width each side of the key cap, as the words run in the <p>.
                    .gap(sp(0.75))
                    .child(moduo_ui::text::Label::new("or press"))
                    .child(Kbd::new("C").inline())
                    .child(moduo_ui::text::Label::new("to capture")),
            );
    }
    let root = findable(
        div()
            .id("task-list-empty")
            .aria_label(SharedString::from(label)),
    );
    match add_section {
        None => root.size_full().child(state).into_any_element(),
        // At the top: the rows' own 4 px start (`pt-1` on the list) is not the empty state's.
        Some(f) => root
            .mt(-sp(1.))
            .flex()
            .flex_col()
            .child(state)
            .child(
                // `AddSectionLine`: a row-h-sm line, 6 px in, the quiet "+ Add section".
                moduo_ui::text::font(
                    findable(
                        div()
                            .id("list-add-section")
                            .aria_label(SharedString::from("Add section")),
                    ),
                    moduo_ui::text::Family::Sans,
                    Token::TextXs,
                    Token::FontWeightRegular,
                    cx,
                )
                .flex()
                .items_center()
                .min_h(theme::px(cx, Token::RowHSm))
                .px(sp(1.5))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(sp(1.5))
                        .px(sp(1.))
                        .rounded(theme::px(cx, Token::RadiusSm))
                        .text_color(theme::color(cx, Token::MutedForeground))
                        .hover(|s| s.bg(theme::color(cx, Token::StateHover)))
                        .on_mouse_down(moduo_ui::gpui::MouseButton::Left, move |_, w, cx| f(w, cx))
                        .child(Icon::new(IconName::Plus).size(IconSize::Xs))
                        .child("Add section"),
                ),
            )
            .into_any_element(),
    }
}

/// `1234567` as `1,234,567` (`toLocaleString` in en).
fn grouped(n: usize) -> String {
    let s = n.to_string();
    let mut out = String::with_capacity(s.len() + s.len() / 3);
    for (i, c) in s.chars().enumerate() {
        if i > 0 && (s.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(c);
    }
    out
}

/// `describeTruncation` (`lib/paged-select.ts`).
pub fn describe_truncation(t: &Truncation) -> String {
    match t.total {
        None => format!("{} {} (of more)", grouped(t.shown), t.scope),
        Some(total) => format!("{} of {} {}", grouped(t.shown), grouped(total), t.scope),
    }
}

/// The strip's sentence, or `None` when everything loaded.
pub fn truncation_text(truncated: &[Truncation]) -> Option<String> {
    if truncated.is_empty() {
        return None;
    }
    let shown: Vec<String> = truncated.iter().map(describe_truncation).collect();
    Some(format!(
        "Showing {}. This workspace is bigger than one load \u{2014} the rest isn\u{2019}t on screen yet.",
        shown.join(" \u{b7} ")
    ))
}

/// "Showing N of M" above the rows; nothing when everything loaded.
pub fn truncation_strip(truncated: &[Truncation], cx: &App) -> Option<AnyElement> {
    let text = truncation_text(truncated)?;
    let (lead, rest) = text.split_once(". ").unwrap_or((text.as_str(), ""));
    Some(
        findable(
            div()
                .id("tasks-truncated")
                .aria_label(SharedString::from(text.clone())),
        )
        .flex()
        .flex_none()
        .items_center()
        .gap(sp(2.))
        .mb(sp(2.))
        .px(sp(3.))
        .py(sp(2.))
        .rounded(theme::px(cx, Token::RadiusLg))
        .border_1()
        .border_color(theme::color(cx, Token::Border))
        .bg(theme::color(cx, Token::Card))
        .text_color(theme::color(cx, Token::MutedForeground))
        .child(Icon::new(IconName::TriangleAlert).size(IconSize::Sm))
        .child(
            div()
                .child(
                    div()
                        .text_color(theme::color(cx, Token::Foreground))
                        .child(format!("{lead}.")),
                )
                .child(rest.to_string()),
        )
        .into_any_element(),
    )
}

/// The folded "Backlog · n" line (`BacklogLine`, REPLAN 53b): a group's Backlog tasks wait behind it
/// until asked for.
pub fn backlog_line(
    key: &str,
    count: usize,
    shown: bool,
    cx: &App,
    on_toggle: impl Fn(&mut moduo_ui::gpui::Window, &mut App) + 'static,
) -> AnyElement {
    let quiet = theme::color(cx, Token::MutedForeground);
    let label = format!(
        "Backlog, {count} {}, {}",
        if count == 1 { "task" } else { "tasks" },
        if shown { "hide" } else { "show" }
    );
    let chevron = if shown {
        IconName::ChevronDown
    } else {
        IconName::ChevronRight
    };
    let line = findable(
        div()
            .id(SharedString::from(format!("backlog-{key}")))
            .aria_label(SharedString::from(label)),
    )
    .flex()
    .items_center()
    .gap(sp(1.5))
    .text_color(quiet)
    .child(Icon::new(IconName::CircleDashed).size(IconSize::Xs))
    .child(format!("Backlog · {count}"))
    .child(Icon::new(chevron).size(IconSize::Xs));
    moduo_ui::text::font(
        div().id(SharedString::from(format!("backlog-{key}-press"))),
        moduo_ui::text::Family::Sans,
        Token::TextXs,
        Token::FontWeightRegular,
        cx,
    )
    .flex()
    .items_center()
    .min_h(theme::px(cx, Token::RowHSm))
    .px(sp(2.5))
    .on_click(move |_, w, cx| on_toggle(w, cx))
    .child(line)
    .into_any_element()
}

/// A filter or search hides every task of the place (`TasksNoMatch`): say so, how many it hides, and
/// offer the way out. Never "Nothing here".
pub fn no_match(
    hidden: usize,
    filters: usize,
    on_clear: impl Fn(&mut moduo_ui::gpui::Window, &mut App) + 'static,
) -> AnyElement {
    let description = (hidden > 0).then(|| {
        format!(
            "{hidden} hidden by {}",
            if filters > 1 {
                format!("{filters} filters")
            } else {
                "the filter".into()
            }
        )
    });
    let mut state = EmptyState::new("No tasks match");
    if let Some(d) = description {
        state = state.description(d);
    }
    findable(div().id("filters-no-match").aria_label("No tasks match"))
        .size_full()
        .flex()
        .flex_col()
        .items_center()
        .justify_center()
        .child(state)
        .child(
            findable(div().id("filters-clear").aria_label("Clear filters"))
                .child("Clear filters")
                .on_click(move |_, w, cx| on_clear(w, cx)),
        )
        .into_any_element()
}

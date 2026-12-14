//! The List's states (`task-view-states.tsx`: `TaskListSkeleton` :55-81, `TasksEmptyScope` :134;
//! `truncation-notice.tsx`; old `states.rs`): still rows while loading, the empty place, the
//! "Showing N of M" strip, the "Backlog · n" line and "No tasks match". The words live here; the
//! drawing draws them.
//!
//! The traps this file exists for:
//!   - **Not loaded is not empty**: before the first answer the List says it is loading and never
//!     "No tasks"; only a loaded place with no rows names itself as empty.
//!   - **A read cut at its ceiling is never silent** (SCALE-1): the strip offers no remedy, since
//!     search and filters run over what's loaded and could not reach the missing rows.

use moduo_sync_kernel::collection::Truncation;
use moduo_tokens::Token;
use moduo_ui::icon::{icon_in, IconSize};
use moduo_ui::primitives::{Button, ButtonSize, ButtonVariant, EmptyState, Kbd};
use moduo_ui::rune::{self, El};
use moduo_ui::text::{self, Family};
use moduo_ui::{sp, theme, IconName};

use crate::host::TasksHost;
use crate::list::{lo, lo_tx, named, xs};
use crate::ui::TasksUi;

/// The skeleton's eight title bars, as fractions of the row (`LIST_ROWS`).
pub const ROWS: [f32; 8] = [
    3. / 5.,
    1. / 2.,
    2. / 3.,
    5. / 12.,
    3. / 5.,
    1. / 2.,
    2. / 3.,
    5. / 12.,
];

/// The skeleton's accessible name.
pub const LOADING: &str = "Loading tasks";

/// What an empty place says: (title, hint).
pub fn empty_words(title: &str) -> (String, Option<&'static str>) {
    if title == "Upcoming" {
        return (
            "Nothing dated yet".into(),
            Some("Tasks with a due date or a work session show here, by day."),
        );
    }
    (format!("No tasks in {title}"), None)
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

/// The "Backlog · n" line: its words and accessible name.
pub fn backlog_words(count: usize, shown: bool) -> (String, String) {
    let label = format!(
        "Backlog, {count} {}, {}",
        if count == 1 { "task" } else { "tasks" },
        if shown { "hide" } else { "show" }
    );
    (format!("Backlog · {count}"), label)
}

/// "No tasks match"'s description: how many the filters hide (none when it is search alone).
pub fn no_match_description(hidden: usize, filters: usize) -> Option<String> {
    (hidden > 0).then(|| {
        format!(
            "{hidden} hidden by {}",
            if filters > 1 {
                format!("{filters} filters")
            } else {
                "the filter".into()
            }
        )
    })
}

/// Rows while tasks load, announced at once as loading (`TaskListSkeleton`): at the density's
/// row height, a status dot, a title bar and a short bar at the end, all still (`STILL_BAR`:
/// `rounded-sm bg-muted`, no pulse).
pub fn skeleton_view<S: TasksHost>(_t: &TasksUi) -> El {
    let fill = theme::c(Token::Muted);
    let radius = theme::px(Token::RadiusSm);
    let bar = move || rune::el().h(sp(3.)).radius(radius).fill(fill);
    rune::col()
        .key("task-list-skeleton")
        .label(LOADING)
        .w_full()
        .pt(sp(1.))
        .children(ROWS.iter().enumerate().map(|(i, width)| {
            rune::row()
                .key(format!("task-list-skeleton-{i}"))
                .w_full()
                .items_center()
                .gap(sp(3.))
                .h(theme::px(Token::RowH))
                .pl(sp(2.))
                .pr(sp(2.5))
                .child(
                    rune::el()
                        .size(theme::px(Token::IconSm), theme::px(Token::IconSm))
                        .radius(theme::px(Token::RadiusFull))
                        .fill(fill),
                )
                .child(bar().w_frac(*width))
                .child(rune::el().grow(1.0))
                .child(bar().w(sp(10.)))
        }))
}

/// A loaded place with no tasks, as `TasksEmptyScope` draws it: "No tasks in …", and for someone
/// who may edit, "+ Add a task" and "or press C to capture". A project grouped by section adds
/// "+ Add section" under it, the empty state then at the top instead of centred. Upcoming says
/// "Nothing dated yet".
pub fn empty_scope_view<S: TasksHost>(
    _t: &TasksUi,
    title: &str,
    capture: bool,
    add_section: bool,
) -> El {
    let (label, hint) = empty_words(title);
    if title == "Upcoming" || !capture {
        let key = if title == "Upcoming" {
            "upcoming-empty"
        } else {
            "task-list-empty"
        };
        let mut state = EmptyState::new(label.clone());
        if let Some(h) = hint {
            state = state.hint(h);
        }
        return rune::col()
            .key(key)
            .label(label)
            .w_full()
            .h_full()
            .child(state.build());
    }
    let words = |w: &str| text::styled(w, EmptyState::hint_style(), Token::SubtleForeground);
    let state = EmptyState::new(label.clone())
        .action(
            Button::new("Add a task")
                .key("task-list-empty-add")
                .variant(ButtonVariant::Secondary)
                .size(ButtonSize::Sm)
                .leading(IconName::Plus)
                .on_press(lo::<S>(|t| t.list.open_capture(&t.ctx, &mut t.out)))
                .build(),
        )
        .hint_with(
            rune::row()
                .items_center()
                // A space's width each side of the key cap, as the words run in the <p>.
                .gap(sp(0.75))
                .child(words("or press"))
                .child(Kbd::new("C").inline().build())
                .child(words("to capture")),
        )
        .build();
    let root = rune::col().key("task-list-empty").label(label).w_full();
    if !add_section {
        // The web's `h-full` resolves against an auto-height scroller: the state sits at the top.
        return root.child(state);
    }
    // The state in a box of its own height, so its `h-full` centring adds nothing above it.
    root.child(rune::col().w_full().child(state)).child(
        // `AddSectionLine`: a row-h-sm line, 6 px in, the quiet "+ Add section".
        rune::row()
            .items_center()
            .min_h(theme::px(Token::RowHSm))
            .px(sp(1.5))
            .child(
                named("list-add-section", "Add section")
                    .gap(sp(1.5))
                    .px(sp(1.))
                    .radius(theme::px(Token::RadiusSm))
                    .hover_fill(theme::c(Token::StateHover))
                    .on_press(lo::<S>(|t| t.list.add_section(&t.ctx, &mut t.out)))
                    .child(icon_in(
                        IconName::Plus,
                        IconSize::Xs,
                        Token::MutedForeground,
                    ))
                    .child(xs("Add section", Token::MutedForeground)),
            ),
    )
}

/// "Showing N of M" above the rows; nothing when everything loaded.
pub fn truncation_strip_view<S: TasksHost>(_t: &TasksUi, truncated: &[Truncation]) -> El {
    let Some(sentence) = truncation_text(truncated) else {
        return rune::el();
    };
    let (lead, rest) = sentence.split_once(". ").unwrap_or((sentence.as_str(), ""));
    let face = text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular);
    rune::row()
        .key("tasks-truncated")
        .label(sentence.clone())
        .items_center()
        .gap(sp(2.))
        .mb(sp(2.))
        .px(sp(3.))
        .py(sp(2.))
        .radius(theme::px(Token::RadiusLg))
        .border(1.0, theme::c(Token::Border))
        .fill(theme::c(Token::Card))
        .child(icon_in(
            IconName::TriangleAlert,
            IconSize::Sm,
            Token::MutedForeground,
        ))
        .child(
            rune::col()
                .shrink()
                .min_w(0.0)
                .child(text::styled(format!("{lead}."), face, Token::Foreground).wrap())
                .child(text::styled(rest, face, Token::MutedForeground).wrap()),
        )
}

/// The folded "Backlog · n" line (`BacklogLine`, REPLAN 53b): a group's Backlog tasks wait
/// behind it until asked for.
pub fn backlog_line_view<S: TasksHost>(_t: &TasksUi, key: &str, count: usize, shown: bool) -> El {
    backlog_line::<S>(key, count, shown)
}

/// [`backlog_line_view`] without the state (the List's virtual rows build it).
pub fn backlog_line<S: TasksHost>(key: &str, count: usize, shown: bool) -> El {
    let (words, label) = backlog_words(count, shown);
    let chevron = if shown {
        IconName::ChevronDown
    } else {
        IconName::ChevronRight
    };
    let k = key.to_string();
    rune::row()
        .key(format!("backlog-{key}-press"))
        .items_center()
        .min_h(theme::px(Token::RowHSm))
        .px(sp(2.5))
        .on_press(lo::<S>(move |t| t.list.toggle_backlog(&k, &t.ctx)))
        .child(
            named(format!("backlog-{key}"), label)
                .gap(sp(1.5))
                .child(icon_in(
                    IconName::CircleDashed,
                    IconSize::Xs,
                    Token::MutedForeground,
                ))
                .child(xs(words, Token::MutedForeground))
                .child(icon_in(chevron, IconSize::Xs, Token::MutedForeground)),
        )
}

/// A filter or search hides every task of the place (`TasksNoMatch`): say so, how many it hides,
/// and offer the way out. Never "Nothing here".
pub fn no_match_view<S: TasksHost>(_t: &TasksUi, hidden: usize, filters: usize) -> El {
    let mut state = EmptyState::new("No tasks match");
    if let Some(d) = no_match_description(hidden, filters) {
        state = state.description(d);
    }
    rune::col()
        .key("filters-no-match")
        .label("No tasks match")
        .w_full()
        .h_full()
        .items_center()
        .justify_center()
        .child(state.build().h_fit())
        .child(
            Button::new("Clear filters")
                .key("filters-clear")
                .variant(ButtonVariant::Ghost)
                .size(ButtonSize::Sm)
                .on_press_tx(lo_tx::<S>(|t| t.list.clear_filters(&t.ctx)))
                .build(),
        )
}

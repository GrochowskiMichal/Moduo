//! What a row carries beyond its facts while it is the cursor's: a picker a key opened (⇧S, b, s,
//! d) and a late row's Move (`LateFixes`). Apart from the List host to keep it under 32 KB.

use std::cell::Cell;
use std::rc::Rc;
use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_tasks_store::store::Snapshot;
use moduo_ui::gpui::{div, prelude::*, SharedString};
use moduo_ui::primitives::{DropdownMenu, MenuModel, Row};

use crate::edit::OnEdit;
use crate::list::Picker;
use crate::words::Clock;

/// The row with the picker a key opened on it.
#[allow(clippy::too_many_arguments)]
pub(crate) fn with_picker(
    row: Row,
    id: &str,
    kind: Picker,
    task: Option<Task>,
    snap: Arc<Snapshot>,
    clock: Clock,
    on: Option<OnEdit>,
    request: Rc<Cell<bool>>,
) -> Row {
    let menu = DropdownMenu::new(format!("task-{id}-picker"), div(), move |_, _| {
        match (&task, on.clone()) {
            (Some(t), Some(on)) => match kind {
                Picker::Status => crate::pickers::status_menu(t, &snap, &on),
                Picker::Project => crate::pickers::project_menu(t, &snap, &on),
                Picker::Schedule => crate::date_pickers::schedule_menu(t, &clock, &on),
                Picker::Due => crate::date_pickers::due_menu(t, &clock, &on),
            },
            _ => MenuModel::new(Vec::new()),
        }
    })
    .toggle_on(request);
    row.column(menu)
}

/// A late row's fixes while selected (`LateFixes`): Move · Won't do · Break down, laid over the
/// row's quiet words on the row's own surface so nothing reflows. Break down selects the row: its
/// subtasks are added in the detail pane.
pub(crate) fn late_fixes(
    id: &str,
    task: Task,
    clock: Clock,
    on: Option<OnEdit>,
    cx: &moduo_ui::gpui::App,
) -> moduo_ui::gpui::AnyElement {
    use moduo_contracts::vocab::TaskStatusCategory;
    use moduo_tasks_core::statuses::StatusTarget;
    use moduo_tokens::Token;
    use moduo_ui::space::sp;
    use moduo_ui::theme;
    let muted = theme::color(cx, Token::MutedForeground);
    let fg = theme::color(cx, Token::Foreground);
    let fix = |key: &str, label: &'static str| {
        moduo_ui::findable(
            div()
                .id(SharedString::from(format!("task-{id}-{key}")))
                .aria_label(SharedString::from(label)),
        )
        .px(sp(1.))
        .rounded(theme::px(cx, Token::RadiusSm))
        .text_color(muted)
        .hover(move |s| s.text_color(fg))
        .child(moduo_ui::text::Label::new(label))
    };
    let dot = || {
        div()
            .text_color(theme::color(cx, Token::SubtleForeground))
            .child(moduo_ui::text::Label::new("·"))
    };
    let parent = task.parent_id.is_some();
    let (tid, won) = (task.id.clone(), on.clone());
    let move_on = on.clone();
    let mover = DropdownMenu::new(
        format!("task-{id}-move-menu"),
        fix("move", "Move"),
        move |_, _| match move_on.clone() {
            Some(on) => crate::date_pickers::move_menu(&task, &clock, &on),
            None => MenuModel::new(Vec::new()),
        },
    );
    let wont = fix("wontdo", "Won’t do").on_click(move |_, w, cx| {
        cx.stop_propagation();
        if let Some(on) = &won {
            on(
                crate::edit::TaskEdit::Status {
                    id: tid.clone(),
                    target: StatusTarget::Category(TaskStatusCategory::WontDo),
                },
                w,
                cx,
            );
        }
    });
    let fixes = moduo_ui::text::font(
        div().flex().items_center().gap(sp(0.5)).whitespace_nowrap(),
        moduo_ui::text::Family::Sans,
        Token::TextXs,
        Token::FontWeightRegular,
        cx,
    )
    .child(mover)
    .child(dot())
    .child(wont)
    .when(!parent, |el| {
        el.child(dot()).child(fix("breakdown", "Break down"))
    });
    // The row's surface under them: the card, then the selection's tint.
    div()
        .absolute()
        .top_0()
        .bottom_0()
        .left(sp(1.75))
        .flex()
        .bg(theme::color(cx, Token::Card))
        .child(
            div()
                .flex()
                .items_center()
                .h_full()
                .pl(sp(2.))
                .bg(theme::color(cx, Token::StateSelected))
                .child(fixes),
        )
        .into_any_element()
}

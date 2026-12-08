//! The full-page task (`task-full-page.tsx`, Tasks v3 call 32, NT-49, NT-55): the task fills the
//! centre. A header "← List · Acme rebrand" with "3 of 18" and ↑ ↓ for the previous and next task,
//! a hairline, the task's own actions (Focus, ⤡, ⋯), then the task's details. Back: "←", Esc or
//! ⌘[; ↑ k and ↓ j walk the view's order (every top-level task the place lists, a folded group's
//! too: the List's `page_order`, handed in by `TasksUi` on every change).
//!
//! The traps this file exists for:
//!   - **Its keys are its own scope** (`TaskPage`): bound minus fields, so typing in the details
//!     never closes the page or walks the list; an open menu or dialog takes Esc first.
//!   - **The page holds one task**: another selection, or its task gone, closes it (`sync`); after
//!     every settle it follows the cursor, so its header never names another task than its body.
//!   - **One detail state**: while the page shows the details the right pane shows the project.

use moduo_tasks_core::views::view_id_of;
use moduo_tasks_store::store::Snapshot;
use moduo_ui::primitives::{
    Button, ButtonSize, ButtonVariant, IconButton, IconButtonSize, Overlays, ToolbarSeparator,
};
use moduo_ui::rune::{self, El};
use moduo_ui::text::{font, Family};
use moduo_ui::{sp, theme, IconName, Token};

use crate::host::{on, on_key, TasksHost};
use crate::keys::{TaskKey, PAGE_SCOPES};
use crate::ui::{views_of, Ctx, Out, Surface, TasksUi, UiRequest};

/// The page's state (the old `TaskFullPage` entity and the app's `Opener` page fields).
#[derive(Default)]
pub struct PageState {
    /// The task the page shows, while open.
    pub task: Option<String>,
    /// The view's task ids, in its order (the List's page order).
    pub order: Vec<String>,
    /// "List · Acme rebrand": the back button's words.
    pub back_label: String,
    /// The rail's selection the page opened on: another closes it (`[selection]` effect).
    selection: String,
}

/// The place's name, for the back button and exports: a saved view's name, a place's word, a
/// project's name, else "Tasks" (the app's `place_title`).
pub fn place_title(selection: &str, place: &str, snap: &Snapshot) -> String {
    if let Some(id) = view_id_of(Some(selection)) {
        if let Some(v) = views_of(snap).into_iter().find(|v| v.id == id) {
            return v.name;
        }
    }
    match place {
        "inbox" => "Inbox".into(),
        "all" => "All".into(),
        "mine" => "My tasks".into(),
        "upcoming" => "Upcoming".into(),
        _ => snap
            .buckets
            .iter()
            .chain(snap.archived_buckets.iter())
            .find(|b| b.id == place)
            .map_or_else(|| "Tasks".into(), |b| b.name.clone()),
    }
}

impl PageState {
    /// Open the task as the full page (⏎ on the List's cursor, ↗ in the pane, a link).
    pub fn open(&mut self, id: &str, ctx: &Ctx) {
        self.task = Some(id.into());
        self.selection = (*ctx.selection).clone();
        self.back_label = format!(
            "List · {}",
            place_title(&ctx.selection, &ctx.place, &ctx.snapshot)
        );
    }

    /// Back to the view.
    pub fn close(&mut self) {
        self.task = None;
    }

    pub fn is_open(&self) -> bool {
        self.task.is_some()
    }

    /// The view's order to walk, as it is now.
    pub fn set_order(&mut self, order: Vec<String>) {
        self.order = order;
    }

    /// "3 of 18": the index and the total, when the task is in the view.
    pub fn position(&self) -> Option<(usize, usize)> {
        let current = self.task.as_deref()?;
        let i = self.order.iter().position(|id| id == current)?;
        Some((i, self.order.len()))
    }

    /// The position's words ("2 of 3"), its label too.
    pub fn position_label(&self) -> Option<String> {
        self.position().map(|(i, n)| format!("{} of {n}", i + 1))
    }

    /// The task `by` steps along the order, if there is one (↑ disabled at the first, ↓ at the
    /// last).
    pub fn neighbour(&self, by: isize) -> Option<String> {
        let (i, n) = self.position()?;
        let j = i as isize + by;
        (0..n as isize)
            .contains(&j)
            .then(|| self.order[j as usize].clone())
    }

    /// ↑ k (−1) or ↓ j (1): the page shows the neighbour, and the cursor follows it.
    pub fn step(&mut self, by: isize, out: &mut Out) {
        let Some(id) = self.neighbour(by) else {
            return;
        };
        self.task = Some(id.clone());
        out.cursor(Some(id));
    }

    /// "←", Esc, ⌘[: back to the view.
    pub fn back(&mut self, out: &mut Out) {
        out.request(UiRequest::ClosePage);
    }
}

impl Surface for PageState {
    /// Another selection, or the page's task gone from the workspace (deleted, out of reach),
    /// closes the page (`use-plan-panel-state.tsx`, the app's `check_page`).
    fn stale(&self, ctx: &Ctx) -> bool {
        self.task.as_deref().is_some_and(|id| {
            (ctx.snapshot.loaded && ctx.task(id).is_none()) || ctx.selection != self.selection
        })
    }

    fn sync(&mut self, ctx: &Ctx, _out: &mut Out) {
        let Some(id) = self.task.as_deref() else {
            return;
        };
        let gone = ctx.snapshot.loaded && ctx.task(id).is_none();
        if gone || ctx.selection != self.selection {
            self.close();
        }
    }

    /// The page follows the cursor's owner (`sync_page`).
    fn cursor_changed(&mut self, ctx: &Ctx) {
        if let (true, Some(id)) = (self.is_open(), (*ctx.cursor).clone()) {
            self.task = Some(id);
        }
    }

    fn key(&mut self, key: TaskKey, _ctx: &Ctx, out: &mut Out) -> bool {
        if !self.is_open() {
            return false;
        }
        match key {
            TaskKey::ClosePage => self.back(out),
            TaskKey::PagePrev => self.step(-1, out),
            TaskKey::PageNext => self.step(1, out),
            _ => return false,
        }
        true
    }
}

/// Draws the page: the header (back, position, ↑ ↓, hairline, `detail::page_actions_view`) over
/// `detail::panel_view(t, true)` (old `full_page.rs` `Render for TaskFullPage`). Its keys are
/// the page's own scope (`keys::PAGE_SCOPES`).
pub fn full_page_view<S: TasksHost>(t: &TasksUi, o: &mut Overlays) -> El {
    let p = &t.page;
    let back = rune::row().ml(-sp(2.)).min_w(0.0).shrink().child(
        Button::new(p.back_label.clone())
            .key("task-page-back")
            .variant(ButtonVariant::Ghost)
            .size(ButtonSize::Sm)
            .leading(IconName::ArrowLeft)
            .on_press(on::<S>(|t| t.page.back(&mut t.out)))
            .build(),
    );
    let position = p.position_label().map(|words| {
        rune::text(words.clone())
            .key("task-page-position")
            .label(words)
            .font(font(Family::Sans, Token::TextXs, Token::FontWeightRegular).features("'tnum' 1"))
            .color(theme::c(Token::MutedForeground))
    });
    let step = |key: &str, icon: IconName, label: &str, by: isize| {
        IconButton::new(icon, label)
            .key(key)
            .size(IconButtonSize::Sm)
            .disabled(p.neighbour(by).is_none())
            .on_press(on::<S>(move |t| t.page.step(by, &mut t.out)))
            .build()
    };
    let header = rune::row()
        .key("task-page-header")
        .items_center()
        .gap(sp(1.))
        .min_h(theme::px(Token::CtrlH))
        .child(back)
        .child(rune::el().grow(1.0))
        .children(position)
        .child(step(
            "task-page-prev",
            IconName::ChevronUp,
            "Previous task",
            -1,
        ))
        .child(step(
            "task-page-next",
            IconName::ChevronDown,
            "Next task",
            1,
        ))
        .child(ToolbarSeparator::new("task-page-rule").build())
        .child(crate::detail::page_actions_view::<S>(t, o));
    rune::col()
        .key("task-full-page")
        .label("Task")
        .focusable(true)
        .on_key(on_key::<S>(PAGE_SCOPES))
        .w_full()
        .h_full()
        .min_h(0.0)
        .gap(sp(2.))
        .px(sp(4.))
        .pt(sp(2.))
        .child(header)
        .child(
            rune::col()
                .w_full()
                .grow(1.0)
                .min_h(0.0)
                .child(crate::detail::panel_view::<S>(t, true, o)),
        )
}

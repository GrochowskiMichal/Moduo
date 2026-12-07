//! The full-page task (`task-full-page.tsx`, Tasks v3 call 32): the task fills the centre. A header
//! "← List · Acme rebrand" with "3 of 18" and ↑ ↓ for the previous and next task, then the task's
//! details (the owner's view). Back: "←", Esc or ⌘[; ↑ k and ↓ j walk the view's order.
//!
//! The traps this file exists for:
//!   - **Its keys are its own scope** (`TaskPage`): bound minus fields, so typing in the details
//!     never closes the page or walks the list.
//!   - **An open menu or dialog takes Esc first**: it handles Esc before the page's binding.

use std::rc::Rc;

use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{
    div, prelude::*, AnyElement, AnyView, App, Context, FocusHandle, SharedString, Window,
};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{Button, ButtonSize, ButtonVariant, IconButton, ToolbarSeparator};
use moduo_ui::space::sp;
use moduo_ui::theme;

use crate::keys::{ClosePage, PageNext, PagePrev, TASK_PAGE_CONTEXT};

/// What the page asks its owner for.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PageIntent {
    /// Back to the view.
    Close,
    /// The page now shows this task (↑ k or ↓ j): open its details.
    Show(String),
}

pub type OnPageIntent = Rc<dyn Fn(PageIntent, &mut Window, &mut App)>;

/// The header's right end: the task's own actions (`full-page-actions`, filled by the details).
pub type PageActions = Rc<dyn Fn(&mut Window, &mut App) -> AnyElement>;

pub struct TaskFullPage {
    back_label: String,
    order: Vec<String>,
    current: String,
    body: Option<AnyView>,
    focus: Option<FocusHandle>,
    on_intent: Option<OnPageIntent>,
    actions: Option<PageActions>,
}

impl TaskFullPage {
    /// `back_label`: "List · Acme rebrand"; `order`: the view's task ids, in its order.
    pub fn new(
        back_label: impl Into<String>,
        order: Vec<String>,
        current: impl Into<String>,
    ) -> Self {
        Self {
            back_label: back_label.into(),
            order,
            current: current.into(),
            body: None,
            focus: None,
            on_intent: None,
            actions: None,
        }
    }

    pub fn on_intent(&mut self, f: impl Fn(PageIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }

    /// What the header shows after its separator (the task's ⤡ and ⋯).
    pub fn set_actions(&mut self, actions: Option<PageActions>) {
        self.actions = actions;
    }

    /// The task's details, drawn at page width.
    pub fn set_body(&mut self, body: Option<AnyView>, cx: &mut Context<Self>) {
        self.body = body;
        cx.notify();
    }

    pub fn set_order(&mut self, order: Vec<String>, cx: &mut Context<Self>) {
        if self.order != order {
            self.order = order;
            cx.notify();
        }
    }

    /// The task the page shows, when its owner's cursor moved (a snapshot settled it elsewhere).
    pub fn set_current(&mut self, id: impl Into<String>, cx: &mut Context<Self>) {
        let id = id.into();
        if self.current != id {
            self.current = id;
            cx.notify();
        }
    }

    pub fn current(&self) -> &str {
        &self.current
    }

    /// "3 of 18": the index and the total, when the task is in the view.
    pub fn position(&self) -> Option<(usize, usize)> {
        let i = self.order.iter().position(|id| *id == self.current)?;
        Some((i, self.order.len()))
    }

    pub fn focus_handle(&mut self, cx: &mut App) -> FocusHandle {
        self.focus.get_or_insert_with(|| cx.focus_handle()).clone()
    }

    fn say(&self, intent: PageIntent, window: &mut Window, cx: &mut App) {
        if let Some(f) = self.on_intent.clone() {
            window.defer(cx, move |w, cx| f(intent, w, cx));
        }
    }

    fn neighbour(&self, by: isize) -> Option<String> {
        let (i, n) = self.position()?;
        let j = i as isize + by;
        (0..n as isize)
            .contains(&j)
            .then(|| self.order[j as usize].clone())
    }

    fn step(&mut self, by: isize, window: &mut Window, cx: &mut Context<Self>) {
        let Some(id) = self.neighbour(by) else {
            return;
        };
        self.current = id.clone();
        self.say(PageIntent::Show(id), window, cx);
        cx.notify();
    }
}

impl Render for TaskFullPage {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let focus = self.focus_handle(cx);
        let me = cx.entity().downgrade();
        let (m1, m2, m3) = (me.clone(), me.clone(), me.clone());
        // `task-full-page.tsx`: a ghost "← List · Website" pulled 8 px left, the position, ↑ ↓,
        // a hairline rule, then the task's actions.
        let mut header = div()
            .flex()
            .flex_none()
            .items_center()
            .gap(sp(1.))
            .min_h(theme::px(cx, Token::CtrlH))
            .child(
                div().flex().min_w_0().ml(-sp(2.)).child(
                    Button::new(
                        "task-page-back",
                        SharedString::from(self.back_label.clone()),
                    )
                    .variant(ButtonVariant::Ghost)
                    .size(ButtonSize::Sm)
                    .leading(IconName::ArrowLeft)
                    .on_click(move |w, cx| {
                        m1.update(cx, |p, cx| p.say(PageIntent::Close, w, cx)).ok();
                    }),
                ),
            )
            .child(div().flex_1());
        if let Some((i, n)) = self.position() {
            let words = format!("{} of {n}", i + 1);
            header = header.child(
                moduo_ui::text::tabular(moduo_ui::text::font(
                    findable(
                        div()
                            .id("task-page-position")
                            .aria_label(SharedString::from(words.clone())),
                    ),
                    moduo_ui::text::Family::Sans,
                    Token::TextXs,
                    Token::FontWeightRegular,
                    cx,
                ))
                .text_color(muted)
                .child(moduo_ui::text::Label::new(words)),
            );
        }
        header = header
            .child(
                IconButton::new("task-page-prev", IconName::ChevronUp, "Previous task")
                    .size(moduo_ui::primitives::IconButtonSize::Sm)
                    .disabled(self.neighbour(-1).is_none())
                    .on_click(move |w, cx| {
                        m2.update(cx, |p, cx| p.step(-1, w, cx)).ok();
                    }),
            )
            .child(
                IconButton::new("task-page-next", IconName::ChevronDown, "Next task")
                    .size(moduo_ui::primitives::IconButtonSize::Sm)
                    .disabled(self.neighbour(1).is_none())
                    .on_click(move |w, cx| {
                        m3.update(cx, |p, cx| p.step(1, w, cx)).ok();
                    }),
            )
            .child(ToolbarSeparator::new("task-page-rule"))
            .child(
                div()
                    .flex()
                    .flex_none()
                    .items_center()
                    .gap(sp(1.))
                    .children(self.actions.clone().map(|a| a(window, cx))),
            );
        findable(div().id("task-full-page").aria_label("Task"))
            .key_context(TASK_PAGE_CONTEXT)
            .track_focus(&focus)
            .on_click(cx.listener(|p, _, w, cx| p.focus_handle(cx).focus(w, cx)))
            .on_action(cx.listener(|p, _: &ClosePage, w, cx| p.say(PageIntent::Close, w, cx)))
            .on_action(cx.listener(|p, _: &PagePrev, w, cx| p.step(-1, w, cx)))
            .on_action(cx.listener(|p, _: &PageNext, w, cx| p.step(1, w, cx)))
            .flex()
            .flex_col()
            .size_full()
            .gap(sp(2.))
            .px(sp(4.))
            .pt(sp(2.))
            .child(header)
            .child(div().flex_1().min_h_0().children(self.body.clone()))
    }
}

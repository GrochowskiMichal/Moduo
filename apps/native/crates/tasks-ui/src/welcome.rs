//! Tasks' welcome (`tasks-welcome-dialog.tsx`, `use-tasks-welcome.ts`, TV-U17): the role question
//! once per person, then the basics with "Learn more" / "Explore on your own", then three steps
//! with Back / Next and progress dots. Quiet: no celebration, no forced steps. The app hosts it in a
//! dialog when `moduo_tasks_core::onboarding::should_show_welcome` says so, and stamps the seen
//! flag the moment it shows.
//!
//! The traps: closing the role question skips it (it's asked once), and the step clips are the
//! web app's recorded frames, not ported here: the words carry each step, as when a clip fails.

use std::rc::Rc;

use moduo_contracts::vocab::TasksRole;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Context, SharedString, Window};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{Button, ButtonVariant, IconButton};
use moduo_ui::space::sp;
use moduo_ui::theme;

/// The dialog's pages (`WelcomeStep`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WelcomeStep {
    Role,
    Basics,
    Learn(u8),
}

/// What the dialog asks its owner for.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum WelcomeIntent {
    /// The role answer (None: Skip). The owner stores it and opens its first view.
    ChooseRole(Option<TasksRole>),
    /// Close the dialog.
    Close,
}

pub type OnWelcomeIntent = Rc<dyn Fn(WelcomeIntent, &mut Window, &mut App)>;

/// A role's words (`ROLE_DEFAULTS[role].label`, `.hint`).
pub fn role_words(role: TasksRole) -> (&'static str, &'static str) {
    match role {
        TasksRole::Student => ("School or study", "Courses, assignments, exams"),
        TasksRole::Developer => ("Software", "Issues, bugs, releases"),
        TasksRole::Pm => ("Projects for a team", "Plans, milestones, who does what"),
        TasksRole::Founder => (
            "A company or its operations",
            "Everything that keeps it running",
        ),
        TasksRole::ClientWork => ("Client work", "Clients, deliverables, time"),
        TasksRole::Creator => ("Content", "Ideas, episodes, publishing"),
    }
}

const STEP_TITLES: [&str; 3] = [
    "Above the line is yours",
    "Line things up in Focus",
    "@, # and / work everywhere",
];

fn step_lines(step: u8) -> &'static [&'static str] {
    match step {
        1 => &["Inbox, Focus, Upcoming and My tasks are yours alone. Below the line, All and your projects hold the work you share. File a task from your Inbox into a project, or assign it, and it moves there."],
        2 => &[
            "Focus shows one task at a time, with the rest waiting in Up next. The timer is yours to use or turn off.",
            "Press Q on any task to add it to Focus.",
            "Press ⇧F on a task to focus on it alone.",
        ],
        _ => &[
            "Type them in a task’s name or in capture. They work the same everywhere in Moduo.",
            "@ assigns, files and links",
            "# tags",
            "/ runs commands, like /tomorrow",
        ],
    }
}

pub struct TasksWelcomeDialog {
    step: WelcomeStep,
    starter_name: Option<String>,
    capture_keys: String,
    on_intent: Option<OnWelcomeIntent>,
}

impl TasksWelcomeDialog {
    /// Opens at the role question unless it was answered (`role_answered`), then at the basics.
    pub fn new(role_answered: bool) -> Self {
        Self {
            step: if role_answered {
                WelcomeStep::Basics
            } else {
                WelcomeStep::Role
            },
            starter_name: None,
            capture_keys: "⌘⇧K".into(),
            on_intent: None,
        }
    }

    pub fn on_intent(&mut self, f: impl Fn(WelcomeIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }

    pub fn step(&self) -> WelcomeStep {
        self.step
    }

    /// The starter template a role answer added, to say where it is.
    pub fn set_starter_name(&mut self, name: Option<String>, cx: &mut Context<Self>) {
        self.starter_name = name;
        cx.notify();
    }

    fn say(&self, intent: WelcomeIntent, window: &mut Window, cx: &mut App) {
        if let Some(f) = self.on_intent.clone() {
            window.defer(cx, move |w, cx| f(intent, w, cx));
        }
    }

    fn go(&mut self, step: WelcomeStep, cx: &mut Context<Self>) {
        self.step = step;
        cx.notify();
    }

    /// The close (×) or Esc: at the role question it skips it, then closes.
    pub fn dismiss(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.step == WelcomeStep::Role {
            self.say(WelcomeIntent::ChooseRole(None), window, cx);
            self.step = WelcomeStep::Basics;
        }
        self.say(WelcomeIntent::Close, window, cx);
    }

    fn choose(&mut self, role: Option<TasksRole>, window: &mut Window, cx: &mut Context<Self>) {
        self.say(WelcomeIntent::ChooseRole(role), window, cx);
        self.go(WelcomeStep::Basics, cx);
    }

    fn button(
        &self,
        id: &'static str,
        label: &'static str,
        ghost: bool,
        cx: &mut Context<Self>,
        f: impl Fn(&mut Self, &mut Window, &mut Context<Self>) + 'static,
    ) -> AnyElement {
        let me = cx.entity().downgrade();
        let f = Rc::new(f);
        let mut b = Button::new(id, label);
        if ghost {
            b = b.variant(ButtonVariant::Ghost);
        }
        b.on_click(move |w, cx| {
            let f = f.clone();
            me.update(cx, |v, cx| f(v, w, cx)).ok();
        })
        .into_any_element()
    }

    fn body(&mut self, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let fg = theme::color(cx, Token::Foreground);
        let muted = theme::color(cx, Token::MutedForeground);
        let text = |s: String, c| div().text_color(c).child(s).into_any_element();
        match self.step {
            WelcomeStep::Role => {
                let mut roles = div().flex().flex_wrap().gap(sp(2.));
                for &role in TasksRole::ALL {
                    let (label, hint) = role_words(role);
                    let me = cx.entity().downgrade();
                    roles = roles.child(
                        findable(
                            div()
                                .id(SharedString::from(format!(
                                    "welcome-role-{}",
                                    role.as_str()
                                )))
                                .aria_label(label),
                        )
                        .flex()
                        .flex_col()
                        .px(sp(3.))
                        .py(sp(2.))
                        .on_click(move |_, w, cx| {
                            me.update(cx, |v, cx| v.choose(Some(role), w, cx)).ok();
                        })
                        .child(div().text_color(fg).child(label))
                        .child(div().text_color(muted).child(hint)),
                    );
                }
                vec![
                    text("Welcome to Moduo".into(), muted),
                    text("What will you run in Moduo?".into(), fg),
                    text("Your answer sets a few defaults, like where Tasks opens. Nothing is turned on or off.".into(), muted),
                    roles.into_any_element(),
                    self.button("welcome-skip", "Skip", true, cx, |v, w, cx| v.choose(None, w, cx)),
                ]
            }
            WelcomeStep::Basics => {
                let mut out = vec![
                    text("Welcome to Tasks".into(), fg),
                    text("Everything you and your team need to do, from a quick note to a whole project.".into(), muted),
                    text(format!("{} captures a task from anywhere in Moduo. It lands in your Inbox.", self.capture_keys), fg),
                    text("Click a task, or press ⏎, to open it beside the list.".into(), fg),
                    text("Focus lines up what you’ll do next and works through it, one task at a time.".into(), fg),
                ];
                if let Some(name) = &self.starter_name {
                    out.push(text(format!("{name} is in your templates: the sidebar’s ⋯, then New project from template…"), muted));
                }
                out.push(
                    div()
                        .flex()
                        .justify_end()
                        .gap(sp(2.))
                        .child(self.button(
                            "welcome-explore",
                            "Explore on your own",
                            true,
                            cx,
                            |v, w, cx| v.dismiss(w, cx),
                        ))
                        .child(
                            self.button("welcome-learn", "Learn more", false, cx, |v, _, cx| {
                                v.go(WelcomeStep::Learn(1), cx)
                            }),
                        )
                        .into_any_element(),
                );
                out
            }
            WelcomeStep::Learn(step) => {
                let mut out = vec![text(STEP_TITLES[usize::from(step - 1)].into(), fg)];
                for (i, line) in step_lines(step).iter().enumerate() {
                    out.push(text((*line).into(), if i == 0 { muted } else { fg }));
                }
                let progress = format!("Step {step} of 3");
                let last = step == 3;
                out.push(
                    div()
                        .flex()
                        .justify_between()
                        .child(
                            findable(
                                div()
                                    .id("welcome-progress")
                                    .aria_label(SharedString::from(progress.clone())),
                            )
                            .text_color(muted)
                            .child(progress),
                        )
                        .child(
                            div()
                                .flex()
                                .gap(sp(2.))
                                .child(self.button(
                                    "welcome-back",
                                    "Back",
                                    true,
                                    cx,
                                    move |v, _, cx| {
                                        v.go(
                                            if step == 1 {
                                                WelcomeStep::Basics
                                            } else {
                                                WelcomeStep::Learn(step - 1)
                                            },
                                            cx,
                                        )
                                    },
                                ))
                                .child(self.button(
                                    "welcome-next",
                                    if last { "Done" } else { "Next" },
                                    false,
                                    cx,
                                    move |v, w, cx| {
                                        if last {
                                            v.dismiss(w, cx)
                                        } else {
                                            v.go(WelcomeStep::Learn(step + 1), cx)
                                        }
                                    },
                                )),
                        )
                        .into_any_element(),
                );
                out
            }
        }
    }
}

impl Render for TasksWelcomeDialog {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let me = cx.entity().downgrade();
        let body = self.body(cx);
        findable(div().id("tasks-welcome").aria_label("Welcome to Tasks"))
            .flex()
            .flex_col()
            .gap(sp(3.))
            .p(sp(4.))
            .child(div().flex().justify_end().child(
                IconButton::new("welcome-close", IconName::X, "Close").on_click(move |w, cx| {
                    me.update(cx, |v, cx| v.dismiss(w, cx)).ok();
                }),
            ))
            .children(body)
    }
}

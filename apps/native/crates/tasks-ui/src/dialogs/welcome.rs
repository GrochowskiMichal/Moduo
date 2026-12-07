//! Tasks' welcome (`tasks-welcome-dialog.tsx`, `use-tasks-welcome.ts`, TV-U17; old `welcome.rs`
//! and the app's `tasks_welcome.rs`): the role question once per person, then the basics with
//! "Learn more" / "Explore on your own", then three steps with Back / Next and progress dots. The
//! app decides when (`moduo_tasks_core::onboarding::welcome_decision`), stamps the seen flag and
//! opens it with `OpenDialog::Welcome`; the role answer goes out as `WelcomeIntent::ChooseRole`.
//!
//! The traps: closing the role question skips it (it's asked once), and the step clips are the
//! web app's recorded frames, not ported here: the words carry each step.

use moduo_contracts::vocab::TasksRole;
use moduo_ui::rune::{self, El};

use crate::host::TasksHost;
use crate::intent::{TasksIntent, WelcomeIntent};
use crate::ui::{Out, TasksUi};

/// The dialog's pages (`WelcomeStep`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum WelcomeStep {
    #[default]
    Role,
    Basics,
    Learn(u8),
}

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

/// The three steps' titles.
pub const STEP_TITLES: [&str; 3] = [
    "Above the line is yours",
    "Line things up in Focus",
    "@, # and / work everywhere",
];

/// A step's lines: the first muted, the rest plain.
pub fn step_lines(step: u8) -> &'static [&'static str] {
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

/// The welcome's state.
#[derive(Clone, Debug)]
pub struct WelcomeState {
    pub open: bool,
    pub step: WelcomeStep,
    /// The starter template a role answer added, to say where it is (`Reply::StarterTemplate`).
    pub starter_name: Option<String>,
    /// The capture shortcut, as the basics say it.
    pub capture_keys: String,
}

impl Default for WelcomeState {
    fn default() -> Self {
        Self {
            open: false,
            step: WelcomeStep::Role,
            starter_name: None,
            capture_keys: "⌘⇧K".into(),
        }
    }
}

impl WelcomeState {
    /// Opens at the role question unless it was answered, then at the basics.
    pub fn open(&mut self, role_answered: bool) {
        self.open = true;
        self.step = if role_answered {
            WelcomeStep::Basics
        } else {
            WelcomeStep::Role
        };
    }

    pub fn set_starter_name(&mut self, name: Option<String>) {
        self.starter_name = name;
    }

    fn say(out: &mut Out, intent: WelcomeIntent) {
        out.push(TasksIntent::Welcome(intent));
    }

    /// A role card, or Skip (None): the answer goes out, the basics follow.
    pub fn choose(&mut self, role: Option<TasksRole>, out: &mut Out) {
        Self::say(out, WelcomeIntent::ChooseRole(role));
        self.step = WelcomeStep::Basics;
    }

    /// The close (×), Esc, "Explore on your own" or the last step's Done: at the role question
    /// it skips it, then closes.
    pub fn dismiss(&mut self, out: &mut Out) {
        if !self.open {
            return;
        }
        if self.step == WelcomeStep::Role {
            Self::say(out, WelcomeIntent::ChooseRole(None));
            self.step = WelcomeStep::Basics;
        }
        self.open = false;
        Self::say(out, WelcomeIntent::Close);
    }

    /// "Learn more": the first step.
    pub fn learn(&mut self) {
        self.step = WelcomeStep::Learn(1);
    }

    /// Back: the step before, the basics before the first.
    pub fn back(&mut self) {
        self.step = match self.step {
            WelcomeStep::Learn(1) => WelcomeStep::Basics,
            WelcomeStep::Learn(n) => WelcomeStep::Learn(n - 1),
            other => other,
        };
    }

    /// Next, or Done on the last step.
    pub fn next(&mut self, out: &mut Out) {
        match self.step {
            WelcomeStep::Learn(n) if n >= 3 => self.dismiss(out),
            WelcomeStep::Learn(n) => self.step = WelcomeStep::Learn(n + 1),
            _ => {}
        }
    }

    /// "Step 1 of 3", on a step.
    pub fn progress(&self) -> Option<String> {
        match self.step {
            WelcomeStep::Learn(n) => Some(format!("Step {n} of 3")),
            _ => None,
        }
    }

    /// The Next button's label.
    pub fn next_label(&self) -> &'static str {
        match self.step {
            WelcomeStep::Learn(n) if n >= 3 => "Done",
            _ => "Next",
        }
    }

    /// The basics' lines: (text, muted).
    pub fn basics_lines(&self) -> Vec<(String, bool)> {
        let mut out = vec![
            ("Welcome to Tasks".to_string(), false),
            (
                "Everything you and your team need to do, from a quick note to a whole project."
                    .into(),
                true,
            ),
            (
                format!(
                    "{} captures a task from anywhere in Moduo. It lands in your Inbox.",
                    self.capture_keys
                ),
                false,
            ),
            (
                "Click a task, or press ⏎, to open it beside the list.".into(),
                false,
            ),
            (
                "Focus lines up what you’ll do next and works through it, one task at a time."
                    .into(),
                false,
            ),
        ];
        if let Some(name) = &self.starter_name {
            out.push((
                format!(
                    "{name} is in your templates: the sidebar’s ⋯, then New project from template…"
                ),
                true,
            ));
        }
        out
    }

    /// The role question's lines: (text, muted).
    pub fn role_lines() -> [(&'static str, bool); 3] {
        [
            ("Welcome to Moduo", true),
            ("What will you run in Moduo?", false),
            ("Your answer sets a few defaults, like where Tasks opens. Nothing is turned on or off.", true),
        ]
    }
}

/// The welcome dialog.
pub fn welcome_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `welcome.rs` `Render for TasksWelcomeDialog`, `body`).
    rune::text("welcome")
}

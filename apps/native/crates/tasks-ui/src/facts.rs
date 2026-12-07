//! A row's facts (`row-facts.ts`): everything a task row draws, worked out once per task from
//! the snapshot. The trap: a row that reads the store or the project list redraws with every
//! change; a row that takes facts redraws only when its facts change (`.claude/rules/ui-react.md`,
//! "Long lists").

use moduo_contracts::model::Task;
use moduo_contracts::vocab::TaskStatusCategory;
use moduo_ui::gpui::SharedString;

use crate::words::{handle_label, row_date, Clock, RowDate};

/// The status glyph a row leads with (`StatusIcon`, by category).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Glyph {
    Backlog,
    Todo,
    InProgress,
    Done,
    WontDo,
}

impl Glyph {
    pub fn of(category: TaskStatusCategory) -> Self {
        match category {
            TaskStatusCategory::Backlog => Glyph::Backlog,
            TaskStatusCategory::Todo => Glyph::Todo,
            TaskStatusCategory::InProgress => Glyph::InProgress,
            TaskStatusCategory::Done => Glyph::Done,
            TaskStatusCategory::WontDo => Glyph::WontDo,
        }
    }

    /// The default status names (`statusNameOf` without a project's own).
    pub fn name(self) -> &'static str {
        match self {
            Glyph::Backlog => "Backlog",
            Glyph::Todo => "To do",
            Glyph::InProgress => "In progress",
            Glyph::Done => "Done",
            Glyph::WontDo => "Won’t do",
        }
    }
}

/// What a row draws.
#[derive(Clone, Debug, PartialEq)]
pub struct RowFacts {
    pub id: SharedString,
    pub title: SharedString,
    pub glyph: Glyph,
    /// The status as the glyph names it ("In review" when the project has its own).
    pub status_name: SharedString,
    /// Closed: the row fades and strikes its title through.
    pub done: bool,
    pub handle: Option<String>,
    /// "Acme rebrand", or "Acme rebrand › Design".
    pub project: Option<String>,
    pub date: Option<RowDate>,
    /// Subtasks done of all.
    pub progress: Option<(usize, usize)>,
    pub comments: usize,
    pub attachments: usize,
    /// An open blocker holds it.
    pub blocked: bool,
    /// An agent working on it, or needing you ("Claude · working", NT-55).
    pub agent: Option<String>,
    /// Its tags' names, in order (the tag count's tooltip and name).
    pub tags: Vec<String>,
    pub repeats: bool,
    /// Someone or something it waits on.
    pub waiting: bool,
    /// In my Focus.
    pub queued: bool,
    /// Where an Inbox task came from ("from Ana").
    pub source: Option<String>,
    /// The assignee's id and name ("" when nobody knows it).
    pub assignee: Option<(String, String)>,
    /// Priority bars filled (0 unset).
    pub priority: u8,
    /// The project is the Inbox (its mark is the tray, not a dot).
    pub inbox: bool,
}

/// What a row's facts are read from, besides its task. A changed input rebuilds the facts.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct FactsInput {
    pub task_key: Option<String>,
    pub project: Option<String>,
    pub status_name: Option<String>,
    pub progress: Option<(usize, usize)>,
    pub comments: usize,
    pub attachments: usize,
    pub blocked: bool,
    pub agent: Option<String>,
    pub tags: Vec<String>,
    pub waiting: bool,
    pub queued: bool,
    pub source: Option<String>,
    pub assignee: Option<(String, String)>,
    pub inbox: bool,
    /// What the date column says in this view, when the view words it its own way (Upcoming's
    /// "due 5:00 PM", "missed 2:00 PM"; `RowFacts.when`). None: the List's own date.
    pub when: Option<String>,
}

pub fn row_facts(task: &Task, input: &FactsInput, clock: &Clock) -> RowFacts {
    let glyph = Glyph::of(task.category());
    let title = if task.title.trim().is_empty() {
        "Untitled".to_string()
    } else {
        task.title.clone()
    };
    RowFacts {
        id: task.id.clone().into(),
        title: title.into(),
        glyph,
        status_name: input
            .status_name
            .clone()
            .unwrap_or_else(|| glyph.name().to_string())
            .into(),
        done: task.category().is_closed(),
        handle: handle_label(input.task_key.as_deref(), task.number),
        project: input.project.clone(),
        date: row_date(task, clock).map(|mut d| {
            if let Some(w) = &input.when {
                d.label = w.clone();
            }
            d
        }),
        progress: input.progress.filter(|(_, total)| *total > 0),
        comments: input.comments,
        attachments: input.attachments,
        blocked: input.blocked,
        agent: input.agent.clone(),
        tags: input.tags.clone(),
        repeats: task.recurrence.as_ref().is_some_and(|r| !r.is_null()),
        waiting: input.waiting,
        queued: input.queued,
        source: input.source.clone(),
        assignee: input.assignee.clone(),
        priority: match task.priority {
            Some(moduo_contracts::vocab::PriorityLevel::High) => 3,
            Some(moduo_contracts::vocab::PriorityLevel::Medium) => 2,
            Some(moduo_contracts::vocab::PriorityLevel::Low) => 1,
            None => 0,
        },
        inbox: input.inbox,
    }
}

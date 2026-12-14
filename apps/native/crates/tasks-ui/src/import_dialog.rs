//! "Import tasks…" (`importers/ui/import-dialog.tsx`, `use-task-import.tsx`, TV-U18): one dialog.
//!   1. Pick a file — the dialog asks its owner to pick one (`ImportIntent::PickFile`) and is handed
//!      the file's name and text (`file_picked`); it's read here. Your earlier imports are listed
//!      with "Undo this import".
//!   2. The preview — "12 tasks, 1 project, 3 skipped": each project, the statuses with their
//!      categories to confirm, the people in the file mapped to members, what won't come across,
//!      and the two choices.
//!   3. Importing — a progress strip and Stop. The run is the owner's (`ImportIntent::Run`, the
//!      commands' `start_import`), so closing the dialog never stops it.
//!   4. Done — what the server says it made, what it refused, Undo.
//!
//! The traps: the preview reads people only from what the member list shows (no lookups), and Undo
//! is offered once.

use std::collections::HashMap;
use std::rc::Rc;

use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_core::importers::outcome::{
    done_lines, failed_line, past_import_line, progress_line, PastImport,
};
use moduo_tasks_core::importers::plan::{ImportPlan, Member, IMPORT_MAX_BYTES, IMPORT_MAX_TASKS};
use moduo_tasks_core::importers::read::{read_import_text, size_problem};
use moduo_tasks_core::importers::run::{ImportContext, ImportOutcome, ImportPeople};
use moduo_tasks_core::importers::sources::{source_label, IMPORT_SOURCES};
use moduo_tasks_core::importers::{count_words, plural};
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Context, SharedString, Window};
use moduo_ui::gpui::{HighlightStyle, StyledText};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::primitives::{dialog_heading, Button, ButtonVariant, Progress};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

/// What the dialog asks its owner for.
#[derive(Clone, Debug, PartialEq)]
pub enum ImportIntent {
    /// Pick an export file (CSV or JSON), then call `file_picked`.
    PickFile,
    /// Run this chosen plan with these picks (the commands' `start_import`); report with
    /// `set_progress` and `finished`.
    Run {
        plan: ImportPlan,
        people: ImportPeople,
    },
    /// Stop the run between tasks.
    Stop,
    /// Undo a whole run (`undo_import`); report with `undone`.
    Undo {
        import_id: String,
    },
    OpenProject(String),
    Close,
}

pub type OnImportIntent = Rc<dyn Fn(ImportIntent, &mut Window, &mut App)>;

/// What the dialog reads from its owner when it opens.
#[derive(Clone, Debug, PartialEq)]
pub struct ImportSetup {
    pub user_id: String,
    pub user_email: Option<String>,
    /// The workspace's people as the assignee pickers show them (names; no emails).
    pub members: Vec<Member>,
    /// Time & region's zone: moments in a file land in it.
    pub zone: String,
    /// What's in the workspace now (re-read by the run when it starts).
    pub context: ImportContext,
}

/// The preview's choices.
#[derive(Clone, Debug, PartialEq)]
pub struct PreviewState {
    pub plan: ImportPlan,
    pub file_name: String,
    pub include_finished: bool,
    pub assign_nobody_to_me: bool,
    pub categories: HashMap<String, HashMap<String, TaskStatusCategory>>,
    /// The importer's own picks, per person in the file (over the suggestions).
    pub picked: HashMap<String, Option<String>>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum ImportStep {
    Pick {
        error: Option<String>,
    },
    Preview(Box<PreviewState>),
    Running {
        done: usize,
        total: usize,
    },
    Done {
        lines: Vec<String>,
        failed: Option<String>,
        import_id: String,
        project: Option<String>,
        undone: Option<String>,
        busy: bool,
    },
}

pub struct TaskImportDialog {
    pub(crate) setup: ImportSetup,
    pub(crate) step: ImportStep,
    past: Vec<(PastImport, String)>,
    undoing: Option<String>,
    on_intent: Option<OnImportIntent>,
}

/// "Oct 6" from an ISO time.
fn short_day(iso: &str) -> String {
    const MONTHS: [&str; 12] = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    iso.get(..10)
        .and_then(|d| d.parse::<jiff::civil::Date>().ok())
        .map(|d| format!("{} {}", MONTHS[(d.month() - 1) as usize], d.day()))
        .unwrap_or_default()
}

impl TaskImportDialog {
    pub fn new(setup: ImportSetup) -> Self {
        Self {
            setup,
            step: ImportStep::Pick { error: None },
            past: Vec::new(),
            undoing: None,
            on_intent: None,
        }
    }

    pub fn on_intent(&mut self, f: impl Fn(ImportIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }

    pub fn step(&self) -> &ImportStep {
        &self.step
    }

    pub(crate) fn say(&self, intent: ImportIntent, window: &mut Window, cx: &mut App) {
        if let Some(f) = self.on_intent.clone() {
            window.defer(cx, move |w, cx| f(intent, w, cx));
        }
    }

    /// What's in the workspace changed (the preview re-matches keys).
    pub fn set_context(&mut self, context: ImportContext, cx: &mut Context<Self>) {
        self.setup.context = context;
        cx.notify();
    }

    /// Your earlier runs (the commands' `list_imports`).
    pub fn set_past_imports(&mut self, runs: Vec<PastImport>, cx: &mut Context<Self>) {
        self.past = runs
            .into_iter()
            .map(|r| {
                let d = short_day(&r.started_at);
                (r, d)
            })
            .collect();
        cx.notify();
    }

    /// A file too big to read: said before reading it.
    pub fn file_too_big(&mut self, bytes: usize, cx: &mut Context<Self>) {
        self.step = ImportStep::Pick {
            error: size_problem(bytes),
        };
        cx.notify();
    }

    /// The picked file's name and text: read here, into the preview or a plain problem.
    pub fn file_picked(&mut self, name: &str, text: &str, cx: &mut Context<Self>) {
        self.step = match read_import_text(name, text, &self.setup.zone, None) {
            Ok(plan) => ImportStep::Preview(Box::new(PreviewState {
                assign_nobody_to_me: plan.source.as_str() == "todoist",
                plan,
                file_name: name.into(),
                include_finished: true,
                categories: HashMap::new(),
                picked: HashMap::new(),
            })),
            Err(message) => ImportStep::Pick {
                error: Some(message),
            },
        };
        cx.notify();
    }

    pub fn set_progress(&mut self, done: usize, total: usize, cx: &mut Context<Self>) {
        self.step = ImportStep::Running { done, total };
        cx.notify();
    }

    /// The run's outcome. `names`: the projects it made or filled (the server's names).
    pub fn finished(&mut self, outcome: ImportOutcome, names: Vec<String>, cx: &mut Context<Self>) {
        self.step = match outcome {
            Ok(done) => ImportStep::Done {
                lines: done_lines(&done, &names),
                failed: failed_line(&done),
                project: done.projects.first().map(|p| p.id.clone()),
                import_id: done.import_id,
                undone: None,
                busy: false,
            },
            Err(message) => ImportStep::Pick {
                error: Some(message),
            },
        };
        cx.notify();
    }

    /// Undo went through (the sentence it said), or not (None: Undo is offered again).
    pub fn undone(&mut self, said: Option<String>, cx: &mut Context<Self>) {
        if let ImportStep::Done { undone, busy, .. } = &mut self.step {
            *busy = false;
            *undone = said;
        }
        if let Some(id) = self.undoing.take() {
            self.past.retain(|(r, _)| r.id != id);
        }
        cx.notify();
    }

    pub(crate) fn button(
        &self,
        id: impl Into<SharedString>,
        label: impl Into<SharedString>,
        ghost: bool,
        cx: &mut Context<Self>,
        f: impl Fn(&mut Self, &mut Window, &mut Context<Self>) + 'static,
    ) -> AnyElement {
        let me = cx.entity().downgrade();
        let f = Rc::new(f);
        let id: SharedString = id.into();
        let mut b = Button::new(id, label.into());
        if ghost {
            b = b.variant(ButtonVariant::Ghost);
        }
        b.on_click(move |w, cx| {
            let f = f.clone();
            me.update(cx, |v, cx| f(v, w, cx)).ok();
        })
        .into_any_element()
    }

    pub(crate) fn line(
        id: impl Into<SharedString>,
        text: String,
        color: moduo_ui::gpui::Hsla,
    ) -> AnyElement {
        let id: SharedString = id.into();
        findable(div().id(id).aria_label(SharedString::from(text.clone())))
            .text_color(color)
            .child(text)
            .into_any_element()
    }

    fn pick(&mut self, error: Option<String>, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let (fg, muted, bad) = (
            theme::color(cx, Token::Foreground),
            theme::color(cx, Token::MutedForeground),
            theme::color(cx, Token::Destructive),
        );
        let hover = theme::color_alpha(cx, Token::Muted, 70.0);
        let me = cx.entity().downgrade();
        let limits = format!(
            "CSV or JSON · up to {} MB · {} tasks at a time",
            IMPORT_MAX_BYTES / (1024 * 1024),
            count_words(IMPORT_MAX_TASKS)
        );
        // `font-sans text-sm`, at Chromium's exact line height.
        let mut out = vec![text::font(
            findable(div().id("import-pick").aria_label("Export file")),
            Family::Sans,
            Token::TextSm,
            Token::FontWeightRegular,
            cx,
        )
        .flex()
        .flex_col()
        .items_center()
        .gap(sp(2.))
        .px(sp(4.))
        .py(sp(8.))
        .border_1()
        .border_dashed()
        .border_color(theme::color(cx, Token::Border))
        .rounded(theme::px(cx, Token::RadiusLg))
        .bg(theme::color_alpha(cx, Token::Muted, 40.0))
        .hover(move |s| s.bg(hover))
        .cursor_pointer()
        .text_color(muted)
        .on_click(move |_, w, cx| {
            me.update(cx, |v, cx| v.say(ImportIntent::PickFile, w, cx))
                .ok();
        })
        .child(Icon::new(IconName::FileUp).size(IconSize::Lg))
        // One line at Chromium's 1/64 px line height (GPUI's text box takes 18.57 up to 19).
        .child(
            div()
                .h(text::exact_line(Token::TextSm, cx))
                .text_color(fg)
                .child(text::Text::new(
                    "Drop an export file here, or click to choose",
                )),
        )
        .child(small(div(), cx).child(limits))
        .into_any_element()];
        if let Some(e) = error {
            out.push(Self::line("import-error", e, bad));
        }
        // `<ul className="flex flex-col gap-1 text-xs text-muted-foreground">`, the name in fg.
        out.push(
            small(div(), cx)
                .flex()
                .flex_col()
                .gap(sp(1.))
                .text_color(muted)
                .children(IMPORT_SOURCES.iter().map(|s| {
                    div().child(
                        StyledText::new(format!("{} · {}", s.label, s.file)).with_highlights([(
                            0..s.label.len(),
                            HighlightStyle {
                                color: Some(fg),
                                ..Default::default()
                            },
                        )]),
                    )
                }))
                .into_any_element(),
        );
        if !self.past.is_empty() {
            out.push(
                div()
                    .text_color(muted)
                    .child(text::Text::new("Your imports"))
                    .into_any_element(),
            );
            let busy = self.undoing.is_some();
            for (i, (run, day)) in self.past.iter().enumerate() {
                let mut row = div().flex().items_center().gap(sp(2.)).child(Self::line(
                    SharedString::from(format!("import-past-{i}")),
                    past_import_line(run, day),
                    fg,
                ));
                row = if run.undone_at.is_some() {
                    row.child(div().text_color(muted).child(text::Text::new("Undone")))
                } else if !busy {
                    let id = run.id.clone();
                    row.child(self.button(
                        format!("import-past-undo-{i}"),
                        "Undo this import",
                        true,
                        cx,
                        move |v, w, cx| {
                            v.undoing = Some(id.clone());
                            v.say(
                                ImportIntent::Undo {
                                    import_id: id.clone(),
                                },
                                w,
                                cx,
                            );
                            cx.notify();
                        },
                    ))
                } else if self.undoing.as_deref() == Some(run.id.as_str()) {
                    row.child(div().text_color(muted).child(text::Text::new("Undoing…")))
                } else {
                    row
                };
                out.push(row.into_any_element());
            }
        }
        out
    }

    fn running(&mut self, done: usize, total: usize, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let muted = theme::color(cx, Token::MutedForeground);
        vec![
            Progress::new(
                done as f32,
                total.max(1) as f32,
                format!("Importing {total} tasks"),
            )
            .into_any_element(),
            Self::line("import-progress", progress_line(done, total), muted),
            div()
                .flex()
                .justify_end()
                .child(self.button("import-stop", "Stop", true, cx, |v, w, cx| {
                    v.say(ImportIntent::Stop, w, cx)
                }))
                .into_any_element(),
        ]
    }

    fn done(&mut self, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let ImportStep::Done {
            lines,
            failed,
            import_id,
            project,
            undone,
            busy,
        } = self.step.clone()
        else {
            return vec![];
        };
        let (fg, muted, bad) = (
            theme::color(cx, Token::Foreground),
            theme::color(cx, Token::MutedForeground),
            theme::color(cx, Token::Destructive),
        );
        let mut out: Vec<AnyElement> = lines
            .into_iter()
            .enumerate()
            .map(|(i, l)| Self::line(SharedString::from(format!("import-done-{i}")), l, fg))
            .collect();
        if let Some(f) = failed {
            out.push(Self::line("import-failed", f, bad));
        }
        let mut footer = div().flex().justify_end().gap(sp(2.));
        match &undone {
            Some(said) => out.push(Self::line("import-undone", said.clone(), muted)),
            None => {
                let label = if busy {
                    "Undoing…"
                } else {
                    "Undo this import"
                };
                footer =
                    footer.child(
                        self.button("import-undo", label, true, cx, move |v, w, cx| {
                            if let ImportStep::Done { busy, .. } = &mut v.step {
                                if *busy {
                                    return;
                                }
                                *busy = true;
                            }
                            v.say(
                                ImportIntent::Undo {
                                    import_id: import_id.clone(),
                                },
                                w,
                                cx,
                            );
                            cx.notify();
                        }),
                    );
                if let Some(p) = project {
                    footer = footer.child(self.button(
                        "import-open",
                        "Open project",
                        true,
                        cx,
                        move |v, w, cx| {
                            v.say(ImportIntent::OpenProject(p.clone()), w, cx);
                            v.say(ImportIntent::Close, w, cx);
                        },
                    ));
                }
            }
        }
        footer = footer.child(self.button("import-close", "Done", false, cx, |v, w, cx| {
            v.say(ImportIntent::Close, w, cx)
        }));
        out.push(footer.into_any_element());
        out
    }
}

impl Render for TaskImportDialog {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let description = match &self.step {
            ImportStep::Preview(p) => format!("From {} · {}", source_label(p.plan.source), p.file_name),
            _ => "Bring a project over from Todoist, Trello, Linear, Jira or Asana. The file is read here; nothing is saved until you press Import.".into(),
        };
        let body = match self.step.clone() {
            ImportStep::Pick { error } => self.pick(error, cx),
            ImportStep::Preview(_) => self.preview(cx),
            ImportStep::Running { done, total } => self.running(done, total, cx),
            ImportStep::Done { .. } => self.done(cx),
        };
        // `DialogContent` is gap-4 around the header and the step; each step is its own gap-3
        // column. The text is the dialog's sm.
        findable(div().id("task-import-dialog").aria_label("Import tasks"))
            .flex()
            .flex_col()
            .gap(sp(4.))
            .children(dialog_heading(
                Some("Import tasks".into()),
                Some(description.into()),
                cx,
            ))
            .child(
                text::font(
                    div().flex().flex_col().gap(sp(3.)),
                    Family::Sans,
                    Token::TextSm,
                    Token::FontWeightRegular,
                    cx,
                )
                .children(body),
            )
    }
}

/// The pick step's xs lines.
fn small<E: Styled>(el: E, cx: &App) -> E {
    text::font(
        el,
        Family::Sans,
        Token::TextXs,
        Token::FontWeightRegular,
        cx,
    )
}

/// "12 tasks, 1 project, 3 skipped".
pub fn preview_line(tasks: usize, projects: usize, skipped: usize) -> String {
    format!(
        "{}, {}, {} skipped",
        plural(tasks, "task"),
        plural(projects, "project"),
        count_words(skipped)
    )
}

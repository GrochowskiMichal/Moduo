//! The small dialogs of templates and "Duplicate project…" (NT-48; `template-dialogs.tsx`): Save as
//! template, New project from template / Duplicate project, and New task from a template. Each
//! emits a `TemplateIntent`; the owner runs the command and closes it.
//!
//! The traps: a copy needs Edit on its source (D15-11), so without it the dialog says why and offers
//! only Close; the name is trimmed and capped at 120; "Starts on" shows only when there are dates.

use std::rc::Rc;

use moduo_contracts::model::Bucket;
use moduo_contracts::vocab::TemplateKind;
use moduo_tasks_store::templates::{copy_name, template_size, Template};
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, App, Context, Entity, SharedString, Subscription, Window};
use moduo_ui::primitives::{
    Button, Checkbox, DateField, DateFieldVariant, TextField, TextFieldEvent,
};
use moduo_ui::space::sp;
use moduo_ui::theme;

use crate::templates_view::{say, OnTemplateIntent, TemplateIntent};

const NAME_CAP: usize = 120;

/// Why a copy isn't offered (D15-11).
pub fn no_copy_reason(kind: TemplateKind) -> &'static str {
    match kind {
        TemplateKind::Task => "You need edit access to this task to save it as a template.",
        TemplateKind::Project => "You need edit access to this project to copy it.",
    }
}

fn capped(s: &str) -> String {
    s.trim().chars().take(NAME_CAP).collect()
}

/// An outline date field ("No dates" when empty), starting on `day` (YYYY-MM-DD) when it reads.
fn date_field(id: &str, day: &str, window: &mut Window, cx: &mut App) -> Entity<DateField> {
    let (id, value) = (id.to_string(), day.parse::<jiff::civil::Date>().ok());
    cx.new(|cx| {
        DateField::new(SharedString::from(id), window, cx)
            .variant(DateFieldVariant::Outline)
            .placeholder("No dates")
            .value(value)
    })
}

fn day_of(f: &Entity<DateField>, cx: &App) -> Option<String> {
    f.read(cx).get().map(|d| d.to_string())
}

/// The share confirm for a template saved from a private project (`use-template-actions.tsx`):
/// its title and what it says.
pub fn share_confirm_text(t: &Template) -> (String, String) {
    let n = t.facts.tasks;
    let tasks = format!("{n} {}", if n == 1 { "task" } else { "tasks" });
    (
        format!("Share “{}”?", t.name),
        format!(
            "This includes {tasks} from a private project. Everyone in the workspace who uses Tasks will see them."
        ),
    )
}

fn field(
    id: &str,
    value: &str,
    placeholder: Option<&str>,
    window: &mut Window,
    cx: &mut App,
) -> Entity<TextField> {
    let (id, value, placeholder) = (
        id.to_string(),
        value.to_string(),
        placeholder.map(str::to_string),
    );
    cx.new(|cx| {
        let mut f = TextField::single_line(SharedString::from(id), window, cx);
        if let Some(p) = placeholder {
            f = f.placeholder(p);
        }
        f.set_value(value, window, cx);
        f
    })
}

/// The dialog redraws as a field changes (its buttons read the value).
fn redraw<V: 'static>(
    f: &Entity<TextField>,
    window: &mut Window,
    cx: &mut Context<V>,
) -> Subscription {
    cx.subscribe_in(f, window, |_, _, _: &TextFieldEvent, _, cx| cx.notify())
}

fn title(id: &'static str, text: String, cx: &App) -> impl IntoElement {
    findable(div().id(id).aria_label(SharedString::from(text.clone())))
        .text_color(theme::color(cx, Token::Foreground))
        .child(text)
}

// ── Save as template ─────────────────────────────────────────────────────────

pub struct SaveTemplateDialog {
    kind: TemplateKind,
    source_id: String,
    /// May you copy it (Edit on it)?
    access: bool,
    name: Entity<TextField>,
    on_intent: Option<OnTemplateIntent>,
    _subs: Vec<Subscription>,
}

impl SaveTemplateDialog {
    pub fn new(
        kind: TemplateKind,
        source_id: &str,
        default_name: &str,
        access: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let name = field(
            "template-save-name",
            &capped(default_name),
            None,
            window,
            cx,
        );
        let subs = vec![redraw(&name, window, cx)];
        Self {
            kind,
            source_id: source_id.into(),
            access,
            name,
            on_intent: None,
            _subs: subs,
        }
    }

    pub fn on_intent_rc(&mut self, f: OnTemplateIntent) {
        self.on_intent = Some(f);
    }

    pub fn on_intent(&mut self, f: impl Fn(TemplateIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }

    fn save(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let name = capped(&self.name.read(cx).value(cx));
        if name.is_empty() || !self.access {
            return;
        }
        let intent = TemplateIntent::SaveAs {
            kind: self.kind,
            source_id: self.source_id.clone(),
            name,
        };
        say(&self.on_intent, intent, window, cx);
    }
}

impl Render for SaveTemplateDialog {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let fg = theme::color(cx, Token::Foreground);
        let hint = match self.kind {
            TemplateKind::Task => "Keeps the task and its subtasks, tags, priority, estimate and dates (as days from the start). Comments, time and done states stay here.",
            TemplateKind::Project => "Keeps the statuses, sections and open tasks, with their dates as days from the start. Nothing done, commented or tracked.",
        };
        let me = cx.entity().downgrade();
        let mut root = div()
            .flex()
            .flex_col()
            .gap(sp(3.))
            .p(sp(4.))
            .child(title("template-save-title", "Save as template".into(), cx))
            .child(div().text_color(muted).child(hint));
        let close = {
            let me = me.clone();
            Button::new(
                "template-save-cancel",
                if self.access { "Cancel" } else { "Close" },
            )
            .on_click(move |w, cx| {
                me.update(cx, |d, cx| say(&d.on_intent, TemplateIntent::Close, w, cx))
                    .ok();
            })
        };
        if !self.access {
            return root
                .child(div().text_color(fg).child(no_copy_reason(self.kind)))
                .child(div().flex().gap(sp(2.)).child(close));
        }
        let empty = self.name.read(cx).value(cx).trim().is_empty();
        root = root
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(sp(1.5))
                    .child(
                        div()
                            .text_color(muted)
                            .child(moduo_ui::text::Text::new("Name")),
                    )
                    .child(self.name.clone()),
            )
            .child(div().text_color(muted).child(moduo_ui::text::Text::new(
                "Only you can use it until you share it with the workspace.",
            )))
            .child(
                div().flex().gap(sp(2.)).child(close).child(
                    Button::new("template-save", "Save template")
                        .disabled(empty)
                        .on_click(move |w, cx| {
                            me.update(cx, |d, cx| d.save(w, cx)).ok();
                        }),
                ),
            );
        root
    }
}

// ── Duplicate project… / New project from template… ─────────────────────────

pub struct ProjectCopyDialog {
    /// Duplicate: the source project's id and name.
    source: Option<(String, String)>,
    /// From template: the project templates to pick from.
    templates: Vec<Template>,
    picked: Option<String>,
    access: bool,
    dated: bool,
    people: bool,
    keep_people: bool,
    name: Entity<TextField>,
    start: Entity<DateField>,
    on_intent: Option<OnTemplateIntent>,
    _subs: Vec<Subscription>,
}

impl ProjectCopyDialog {
    /// "Duplicate project…": the name starts as "… (copy)"; `today` is the default start.
    pub fn duplicate(
        project_id: &str,
        project_name: &str,
        dated: bool,
        people: bool,
        today: String,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let mut d = Self {
            source: Some((project_id.into(), project_name.into())),
            templates: vec![],
            picked: None,
            access: true,
            dated,
            people,
            keep_people: true,
            name: field(
                "project-copy-name",
                &copy_name(project_name),
                None,
                window,
                cx,
            ),
            start: date_field("project-copy-start-date", &today, window, cx),
            on_intent: None,
            _subs: vec![],
        };
        d._subs = vec![redraw(&d.name, window, cx)];
        d
    }

    /// "New project from template…": the project templates to pick from.
    pub fn from_template(
        templates: Vec<Template>,
        picked: Option<String>,
        today: String,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let templates: Vec<Template> = templates
            .into_iter()
            .filter(|t| t.kind == TemplateKind::Project)
            .collect();
        let first = picked
            .and_then(|p| templates.iter().find(|t| t.id == p))
            .map(|t| (t.id.clone(), t.name.clone(), t.facts.dated, t.facts.people));
        let mut d = Self {
            source: None,
            templates,
            picked: None,
            access: true,
            dated: false,
            people: false,
            keep_people: true,
            name: field("project-copy-name", "", None, window, cx),
            start: date_field("project-copy-start-date", &today, window, cx),
            on_intent: None,
            _subs: vec![],
        };
        if let Some((id, name, dated, people)) = first {
            d.picked = Some(id);
            d.dated = dated;
            d.people = people;
            d.name.update(cx, |f, cx| f.set_value(name, window, cx));
        }
        d._subs = vec![redraw(&d.name, window, cx)];
        d
    }

    pub fn set_access(&mut self, access: bool, cx: &mut Context<Self>) {
        self.access = access;
        cx.notify();
    }

    pub fn on_intent_rc(&mut self, f: OnTemplateIntent) {
        self.on_intent = Some(f);
    }

    fn pick(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        let Some(t) = self.templates.iter().find(|t| t.id == id).cloned() else {
            return;
        };
        self.picked = Some(t.id);
        self.dated = t.facts.dated;
        self.people = t.facts.people;
        self.name
            .update(cx, |f, cx| f.set_value(t.name, window, cx));
        cx.notify();
    }

    fn create(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let name = capped(&self.name.read(cx).value(cx));
        let ready = !name.is_empty()
            && match &self.source {
                Some(_) => self.access,
                None => self.picked.is_some(),
            };
        if !ready {
            return;
        }
        let start = day_of(&self.start, cx);
        let intent = TemplateIntent::CopyProject {
            template_id: self.source.is_none().then(|| self.picked.clone()).flatten(),
            project_id: self.source.as_ref().map(|s| s.0.clone()),
            name,
            starts_on: start.filter(|_| self.dated),
            keep_people: if self.people { self.keep_people } else { true },
        };
        say(&self.on_intent, intent, window, cx);
    }
}

impl Render for ProjectCopyDialog {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let fg = theme::color(cx, Token::Foreground);
        let me = cx.entity().downgrade();
        let blocked = self.source.is_some() && !self.access;
        let (head, hint) = match &self.source {
            Some((_, n)) => (
                format!("Duplicate “{n}”"),
                "Copies its statuses, sections and open tasks. Nothing done, commented or tracked.",
            ),
            None => (
                "New project from template".to_string(),
                "Makes a project with the template's statuses, sections and tasks.",
            ),
        };
        let mut root = div()
            .flex()
            .flex_col()
            .gap(sp(3.))
            .p(sp(4.))
            .child(title("project-copy-title", head, cx))
            .child(div().text_color(muted).child(hint));
        let m = me.clone();
        let close = Button::new(
            "project-copy-cancel",
            if blocked { "Close" } else { "Cancel" },
        )
        .on_click(move |w, cx| {
            m.update(cx, |d, cx| say(&d.on_intent, TemplateIntent::Close, w, cx))
                .ok();
        });
        if blocked {
            return root
                .child(
                    div()
                        .text_color(fg)
                        .child(no_copy_reason(TemplateKind::Project)),
                )
                .child(div().flex().gap(sp(2.)).child(close));
        }
        if self.source.is_none() {
            if self.templates.is_empty() {
                root = root.child(div().text_color(muted).child(
                    "No project templates yet. Save one from a project's ⋯ → Save as template.",
                ));
            } else {
                let mut list = div().flex().flex_col().gap(sp(1.)).child(
                    div()
                        .text_color(muted)
                        .child(moduo_ui::text::Text::new("Template")),
                );
                for t in &self.templates {
                    let (m, id) = (me.clone(), t.id.clone());
                    list = list.child(
                        Button::new(
                            SharedString::from(format!("project-copy-template-{}", t.id)),
                            format!("{} · {}", t.name, template_size(t)),
                        )
                        .pressed(self.picked.as_deref() == Some(t.id.as_str()))
                        .on_click(move |w, cx| {
                            m.update(cx, |d, cx| d.pick(&id, w, cx)).ok();
                        }),
                    );
                }
                root = root.child(list);
            }
        }
        root = root.child(
            div()
                .flex()
                .flex_col()
                .gap(sp(1.5))
                .child(
                    div()
                        .text_color(muted)
                        .child(moduo_ui::text::Text::new("Name")),
                )
                .child(self.name.clone()),
        );
        if self.dated {
            root = root.child(
                div()
                    .flex()
                    .flex_col()
                    .gap(sp(1.5))
                    .child(
                        div()
                            .text_color(muted)
                            .child(moduo_ui::text::Text::new("Starts on")),
                    )
                    .child(findable(div().id("project-copy-start")).child(self.start.clone()))
                    .child(div().text_color(muted).child(moduo_ui::text::Text::new(
                        "Every date moves with the start.",
                    ))),
            );
        }
        if self.people {
            let m = me.clone();
            root = root.child(
                div()
                    .flex()
                    .items_center()
                    .gap(sp(2.))
                    .child(
                        Checkbox::new("project-copy-keep-people", self.keep_people).on_change(
                            move |v, _, cx| {
                                m.update(cx, |d, cx| {
                                    d.keep_people = v;
                                    cx.notify();
                                })
                                .ok();
                            },
                        ),
                    )
                    .child(
                        div()
                            .text_color(fg)
                            .child(moduo_ui::text::Text::new("Keep who's assigned")),
                    ),
            );
        }
        let ready = !self.name.read(cx).value(cx).trim().is_empty()
            && (self.source.is_some() || self.picked.is_some());
        let label = if self.source.is_some() {
            "Duplicate"
        } else {
            "Create project"
        };
        root.child(
            div().flex().gap(sp(2.)).child(close).child(
                Button::new("project-copy-create", label)
                    .disabled(!ready)
                    .on_click(move |w, cx| {
                        me.update(cx, |d, cx| d.create(w, cx)).ok();
                    }),
            ),
        )
    }
}

// ── New task from a template ────────────────────────────────────────────────

pub struct TaskFromTemplateDialog {
    template: Template,
    /// The template's own project, when you can still add tasks there.
    default_project: Option<String>,
    projects: Vec<Bucket>,
    project: Option<String>,
    title: Entity<TextField>,
    date: Entity<DateField>,
    on_intent: Option<OnTemplateIntent>,
    _subs: Vec<Subscription>,
}

impl TaskFromTemplateDialog {
    pub fn new(
        template: Template,
        default_project: Option<String>,
        projects: Vec<Bucket>,
        today: String,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let first = template
            .facts
            .title
            .clone()
            .unwrap_or_else(|| template.name.clone());
        let date = if template.facts.dated {
            today
        } else {
            String::new()
        };
        let mut d = Self {
            project: default_project.clone(),
            default_project,
            projects: projects
                .into_iter()
                .filter(|p| !p.is_system && p.archived_at.is_none() && p.deleted_at.is_none())
                .collect(),
            title: field("template-apply-title", &first, None, window, cx),
            date: date_field("template-apply-date-field", &date, window, cx),
            template,
            on_intent: None,
            _subs: vec![],
        };
        d._subs = vec![redraw(&d.title, window, cx)];
        d
    }

    pub fn on_intent_rc(&mut self, f: OnTemplateIntent) {
        self.on_intent = Some(f);
    }

    fn create(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let title = self.title.read(cx).value(cx).trim().to_string();
        if title.is_empty() {
            return;
        }
        let date = day_of(&self.date, cx);
        let intent = TemplateIntent::ApplyTask {
            template_id: self.template.id.clone(),
            title,
            // The template's own project keeps its section too (the server's default).
            project_id: (self.project != self.default_project).then(|| self.project.clone()),
            date: date.filter(|_| self.template.facts.dated),
        };
        say(&self.on_intent, intent, window, cx);
    }
}

impl Render for TaskFromTemplateDialog {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let me = cx.entity().downgrade();
        let from_due = self.template.facts.anchor.as_deref() == Some("due");
        let mut places = div().flex().flex_col().gap(sp(1.)).child(
            div()
                .text_color(muted)
                .child(moduo_ui::text::Text::new("Project")),
        );
        let inbox = std::iter::once((None, "Inbox".to_string())).chain(
            self.projects
                .iter()
                .map(|p| (Some(p.id.clone()), p.name.clone())),
        );
        for (id, name) in inbox {
            let m = me.clone();
            let key = id.clone().unwrap_or_else(|| "inbox".into());
            places = places.child(
                Button::new(
                    SharedString::from(format!("template-apply-project-{key}")),
                    name,
                )
                .pressed(self.project == id)
                .on_click(move |_, cx| {
                    let id = id.clone();
                    m.update(cx, |d, cx| {
                        d.project = id;
                        cx.notify();
                    })
                    .ok();
                }),
            );
        }
        let mut root = div()
            .flex()
            .flex_col()
            .gap(sp(3.))
            .p(sp(4.))
            .child(title(
                "template-apply-heading",
                format!("New task from “{}”", self.template.name),
                cx,
            ))
            .child(div().text_color(muted).child(template_size(&self.template)))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(sp(1.5))
                    .child(
                        div()
                            .text_color(muted)
                            .child(moduo_ui::text::Text::new("Title")),
                    )
                    .child(self.title.clone()),
            )
            .child(places);
        if self.template.facts.dated {
            root = root.child(
                div()
                    .flex()
                    .flex_col()
                    .gap(sp(1.5))
                    .child(div().text_color(muted).child(if from_due {
                        "Due"
                    } else {
                        "Starts on"
                    }))
                    .child(findable(div().id("template-apply-date")).child(self.date.clone()))
                    .child(div().text_color(muted).child(moduo_ui::text::Text::new(
                        "Its subtasks' dates count from this one.",
                    ))),
            );
        }
        let m = me.clone();
        let ready = !self.title.read(cx).value(cx).trim().is_empty();
        root.child(
            div()
                .flex()
                .gap(sp(2.))
                .child(
                    Button::new("template-apply-cancel", "Cancel").on_click(move |w, cx| {
                        m.update(cx, |d, cx| say(&d.on_intent, TemplateIntent::Close, w, cx))
                            .ok();
                    }),
                )
                .child(
                    Button::new("template-apply-create", "Create")
                        .disabled(!ready)
                        .on_click(move |w, cx| {
                            me.update(cx, |d, cx| d.create(w, cx)).ok();
                        }),
                ),
        )
    }
}

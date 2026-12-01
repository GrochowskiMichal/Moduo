//! The template as its own editor (NT-48; `template-editor.tsx`): marked *Template*, its name, and for a
//! project template its sections and tasks (a task template its task and subtasks). Changes are
//! kept here until Save; untitled tasks are left out on Save. Editing a template never changes what
//! was made from it.
//!
//! The trap: Save sends only what changed (`TemplatePatch`: the name, the body or both), and the body
//! is the server's own JSON with the edits applied, so fields this build doesn't edit survive.

use std::collections::HashMap;
use std::rc::Rc;

use moduo_contracts::vocab::TemplateKind;
use moduo_tasks_store::templates::{TemplateBody, TemplatePatch, TemplateWithBody};
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{
    div, prelude::*, AnyElement, App, Context, Entity, SharedString, Subscription, Window,
};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{
    Badge, Button, CollectionHeader, EmptyState, IconButton, TextField, TextFieldEvent,
};
use moduo_ui::space::sp;
use moduo_ui::theme;

use crate::templates_view::{say, OnTemplateIntent, TemplateIntent};

type Field = (Entity<TextField>, Subscription);

pub struct TemplateEditor {
    template: Option<TemplateWithBody>,
    can_edit: bool,
    draft: Option<TemplateBody>,
    name: Option<Field>,
    tasks: HashMap<usize, Field>,
    sections: HashMap<usize, Field>,
    on_intent: Option<OnTemplateIntent>,
}

impl TemplateEditor {
    /// `can_edit`: its owner, with edit access to Tasks.
    pub fn new(
        template: Option<TemplateWithBody>,
        can_edit: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let mut e = Self {
            template: None,
            can_edit,
            draft: None,
            name: None,
            tasks: HashMap::new(),
            sections: HashMap::new(),
            on_intent: None,
        };
        e.set_template(template, window, cx);
        e
    }

    /// A newly opened (or freshly saved) template replaces the draft.
    pub fn set_template(
        &mut self,
        template: Option<TemplateWithBody>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.draft = template.as_ref().map(|t| t.body.clone());
        self.tasks.clear();
        self.sections.clear();
        self.name = template.as_ref().map(|t| {
            let value = t.template.name.clone();
            let can_edit = self.can_edit;
            let f = cx.new(|cx| {
                let mut f = TextField::single_line("template-name", window, cx);
                f.set_value(value, window, cx);
                f.set_disabled(!can_edit, cx);
                f
            });
            let sub = cx.subscribe_in(&f, window, |_, _, _: &TextFieldEvent, _, cx| cx.notify());
            (f, sub)
        });
        self.template = template;
        cx.notify();
    }

    pub fn on_intent(&mut self, f: impl Fn(TemplateIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }

    pub fn on_intent_rc(&mut self, f: OnTemplateIntent) {
        self.on_intent = Some(f);
    }

    fn name_value(&self, cx: &App) -> String {
        self.name
            .as_ref()
            .map(|(f, _)| f.read(cx).value(cx).trim().to_string())
            .unwrap_or_default()
    }

    fn dirty(&self, cx: &App) -> bool {
        let Some(t) = &self.template else {
            return false;
        };
        self.name_value(cx) != t.template.name || self.draft.as_ref() != Some(&t.body)
    }

    fn edit(&mut self, cx: &mut Context<Self>, f: impl FnOnce(&mut TemplateBody)) {
        if let Some(d) = self.draft.as_mut() {
            f(d);
            // Positions moved: the fields are made again from the draft.
            self.tasks.clear();
            self.sections.clear();
            cx.notify();
        }
    }

    fn save(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let (Some(t), Some(draft)) = (&self.template, &self.draft) else {
            return;
        };
        if !self.dirty(cx) {
            return;
        }
        let cleaned = draft.without_blank_tasks();
        let name = self.name_value(cx);
        let patch = TemplatePatch {
            name: (!name.is_empty() && name != t.template.name).then_some(name),
            body: (cleaned != t.body).then(|| cleaned.clone()),
            ..TemplatePatch::default()
        };
        let intent = TemplateIntent::Save {
            id: t.template.id.clone(),
            kind: t.template.kind,
            patch,
        };
        self.draft = Some(cleaned);
        self.tasks.clear();
        say(&self.on_intent, intent, window, cx);
        cx.notify();
    }

    fn line_field(
        &mut self,
        section: bool,
        index: usize,
        value: String,
        placeholder: &str,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Entity<TextField> {
        let map = if section { &self.sections } else { &self.tasks };
        if let Some((f, _)) = map.get(&index) {
            return f.clone();
        }
        let id = if section {
            format!("template-section-{index}-name")
        } else {
            format!("template-task-{index}-title")
        };
        let (placeholder, can_edit) = (placeholder.to_string(), self.can_edit);
        let f = cx.new(|cx| {
            let mut f =
                TextField::single_line(SharedString::from(id), window, cx).placeholder(placeholder);
            f.set_value(value, window, cx);
            f.set_disabled(!can_edit, cx);
            f
        });
        let sub = cx.subscribe_in(&f, window, move |e, _, ev: &TextFieldEvent, _, cx| {
            let v = match ev {
                TextFieldEvent::Change(v) | TextFieldEvent::Commit(v) => v.to_string(),
                TextFieldEvent::Cancel => return,
            };
            if let Some(d) = e.draft.as_mut() {
                if section {
                    d.rename_section(index, &v);
                } else {
                    d.set_task_title(index, &v);
                }
            }
            cx.notify();
        });
        let map = if section {
            &mut self.sections
        } else {
            &mut self.tasks
        };
        map.insert(index, (f.clone(), sub));
        f
    }

    fn icon(
        &self,
        id: String,
        icon: IconName,
        label: &str,
        cx: &mut Context<Self>,
        f: impl Fn(&mut TemplateBody) + 'static,
    ) -> AnyElement {
        let me = cx.entity().downgrade();
        let f = Rc::new(f);
        IconButton::new(SharedString::from(id), icon, label.to_string())
            .on_click(move |_, cx| {
                let f = f.clone();
                me.update(cx, |e, cx| e.edit(cx, |b| f(b))).ok();
            })
            .into_any_element()
    }

    fn body_view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let Some(body) = self.draft.clone() else {
            return div().into_any_element();
        };
        let project = body.kind() == TemplateKind::Project;
        let mut out = div().flex().flex_col().gap(sp(4.));
        if project {
            let names = body.sections();
            let mut head = CollectionHeader::new("Sections").count(names.len().to_string());
            if self.can_edit {
                head = head.action(self.icon(
                    "template-add-section".into(),
                    IconName::Plus,
                    "Add a section",
                    cx,
                    |b| b.add_section("New section"),
                ));
            }
            let mut list = div().flex().flex_col().gap(sp(1.)).child(head);
            for (i, n) in names.into_iter().enumerate() {
                let f = self.line_field(true, i, n, "Untitled section", window, cx);
                list = list.child(
                    div()
                        .flex()
                        .items_center()
                        .gap(sp(2.))
                        .child(div().flex_1().child(f)),
                );
            }
            out = out.child(list);
        }
        let outline = body.outline();
        let (label, add) = if project {
            ("Tasks", "Add a task")
        } else {
            ("Subtasks", "Add a subtask")
        };
        let mut head = CollectionHeader::new(label).count(body.tasks().len().to_string());
        if self.can_edit {
            let parent = (!project).then_some(0);
            head = head.action(self.icon(
                "template-add-task".into(),
                IconName::Plus,
                add,
                cx,
                move |b| {
                    b.add_task("", parent);
                },
            ));
        }
        let mut list = div().flex().flex_col().gap(sp(1.)).child(head);
        if outline.is_empty() {
            list = list.child(div().text_color(muted).child("No tasks."));
        }
        for (line, depth) in outline {
            let placeholder = if depth == 0 {
                "Task title"
            } else {
                "Subtask title"
            };
            let f = self.line_field(
                false,
                line.index,
                line.title.clone(),
                placeholder,
                window,
                cx,
            );
            let mut row = div()
                .flex()
                .items_center()
                .gap(sp(2.))
                .pl(sp(4. * depth as f32))
                .child(div().flex_1().child(f));
            let removable = !(body.kind() == TemplateKind::Task && line.index == 0);
            if self.can_edit && removable {
                let i = line.index;
                row = row.child(self.icon(
                    format!("template-task-{i}-remove"),
                    IconName::X,
                    "Remove",
                    cx,
                    move |b| b.remove_task(i),
                ));
            }
            list = list.child(row);
        }
        out.child(list).into_any_element()
    }
}

impl Render for TemplateEditor {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let me = cx.entity().downgrade();
        let dirty = self.dirty(cx);
        let m = me.clone();
        let mut bar = div()
            .flex()
            .items_center()
            .gap(sp(2.))
            .child(
                Button::new("template-editor-back", "Templates").on_click(move |w, cx| {
                    m.update(cx, |e, cx| say(&e.on_intent, TemplateIntent::Close, w, cx))
                        .ok();
                }),
            )
            .child(div().flex_1());
        if dirty {
            bar = bar.child(
                findable(div().id("template-dirty"))
                    .text_color(muted)
                    .child("Not saved yet"),
            );
        }
        if let Some(t) = &self.template {
            let m = me.clone();
            let use_it = TemplateIntent::Use {
                id: t.template.id.clone(),
                kind: t.template.kind,
            };
            bar = bar.child(
                Button::new("template-editor-use", "Use…")
                    .disabled(dirty)
                    .on_click(move |w, cx| {
                        let i = use_it.clone();
                        m.update(cx, |e, cx| say(&e.on_intent, i, w, cx)).ok();
                    }),
            );
        }
        if self.can_edit {
            bar = bar.child(
                Button::new("template-editor-save", "Save")
                    .disabled(!dirty)
                    .on_click(move |w, cx| {
                        me.update(cx, |e, cx| e.save(w, cx)).ok();
                    }),
            );
        }
        let root = findable(div().id("template-editor").aria_label("Template"))
            .flex()
            .flex_col()
            .gap(sp(2.))
            .px(sp(4.))
            .pt(sp(2.))
            .child(bar);
        let (Some(t), Some(body), Some(name)) = (
            self.template.clone(),
            self.draft.clone(),
            self.name.as_ref().map(|(f, _)| f.clone()),
        ) else {
            return root.child(
                EmptyState::new("Template not found")
                    .description("It was deleted, or it's no longer shared."),
            );
        };
        let what = format!(
            "{}{} · Dates are days from {}",
            if t.template.kind == TemplateKind::Task {
                "Task"
            } else {
                "Project"
            },
            if t.template.shared {
                " · Shared with the workspace"
            } else {
                " · Only you"
            },
            if body.anchor() == "due" {
                "the due date"
            } else {
                "the start"
            },
        );
        root.child(
            div()
                .flex()
                .flex_col()
                .gap(sp(1.))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(sp(2.))
                        .child(Badge::new("Template"))
                        .child(div().text_color(muted).child(what)),
                )
                .child(name)
                .child(
                    div()
                        .text_color(muted)
                        .child("Editing a template never changes what was made from it."),
                ),
        )
        .child(self.body_view(window, cx))
    }
}

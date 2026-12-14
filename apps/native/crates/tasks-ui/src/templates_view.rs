//! The Templates place (NT-48; `templates-view.tsx`): your templates and the ones shared with the
//! workspace, Projects then Tasks. A row opens the template as its own editor; Use… makes something
//! from it; its ⋯ edits, shares or stops sharing, and deletes.
//!
//! The trap: the view reports what the person asked for (`TemplateIntent`); the owner runs the
//! commands and hands the view the list back.

use std::rc::Rc;

use crate::template_dialogs::share_confirm_text;
use moduo_contracts::vocab::TemplateKind;
use moduo_tasks_store::templates::{template_size, Template, TemplatePatch};
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Context, SharedString, Window};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{
    Badge, Button, ButtonSize, ButtonVariant, CollectionHeader, EmptyState, IconButton,
};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

/// What the person asked for in the Templates place, its editor and its dialogs.
#[derive(Clone, Debug, PartialEq)]
pub enum TemplateIntent {
    Open {
        id: String,
        kind: TemplateKind,
    },
    Use {
        id: String,
        kind: TemplateKind,
    },
    NewProjectFromTemplate,
    Share {
        id: String,
        kind: TemplateKind,
        shared: bool,
    },
    Delete {
        id: String,
        kind: TemplateKind,
    },
    /// "Save as template" on a task or a project.
    SaveAs {
        kind: TemplateKind,
        source_id: String,
        name: String,
    },
    /// A task from a task template. `project_id`: None keeps the template's, Some(None) is the
    /// Inbox.
    ApplyTask {
        template_id: String,
        title: String,
        project_id: Option<Option<String>>,
        date: Option<String>,
    },
    /// A project from a template, or a duplicate of a project.
    CopyProject {
        template_id: Option<String>,
        project_id: Option<String>,
        name: String,
        starts_on: Option<String>,
        keep_people: bool,
    },
    /// The editor's Save: only what changed.
    Save {
        id: String,
        kind: TemplateKind,
        patch: TemplatePatch,
    },
    Close,
}

pub type OnTemplateIntent = Rc<dyn Fn(TemplateIntent, &mut Window, &mut App)>;

pub(crate) fn say(
    f: &Option<OnTemplateIntent>,
    intent: TemplateIntent,
    window: &mut Window,
    cx: &mut App,
) {
    if let Some(f) = f.clone() {
        window.defer(cx, move |w, cx| f(intent, w, cx));
    }
}

pub struct TemplatesView {
    templates: Vec<Template>,
    loaded: bool,
    user_id: Option<String>,
    can_edit: bool,
    /// The workspace's owner or an admin: may stop sharing or delete a shared one.
    is_admin: bool,
    menu_open: Option<String>,
    /// The template whose share waits on "Share “X”?".
    confirming: Option<String>,
    on_intent: Option<OnTemplateIntent>,
}

impl TemplatesView {
    pub fn new(
        templates: Vec<Template>,
        loaded: bool,
        user_id: Option<String>,
        can_edit: bool,
        is_admin: bool,
    ) -> Self {
        Self {
            templates,
            loaded,
            user_id,
            can_edit,
            is_admin,
            menu_open: None,
            confirming: None,
            on_intent: None,
        }
    }

    pub fn set_templates(&mut self, templates: Vec<Template>, cx: &mut Context<Self>) {
        self.templates = templates;
        self.loaded = true;
        self.menu_open = None;
        cx.notify();
    }

    pub fn on_intent(&mut self, f: impl Fn(TemplateIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }

    pub fn on_intent_rc(&mut self, f: OnTemplateIntent) {
        self.on_intent = Some(f);
    }

    fn row(&self, t: &Template, cx: &mut Context<Self>) -> AnyElement {
        let fg = theme::color(cx, Token::Foreground);
        let muted = theme::color(cx, Token::MutedForeground);
        let mine = self.user_id.as_deref() == Some(t.owner_id.as_str());
        let can_share = mine && self.can_edit;
        let can_stop = t.shared && (mine || self.is_admin);
        let can_delete = mine || (t.shared && self.is_admin);
        let me = cx.entity().downgrade();
        let (id, kind) = (t.id.clone(), t.kind);
        let intent_button = |suffix: &str, label: String, intent: TemplateIntent| {
            let me = me.clone();
            Button::new(SharedString::from(format!("template-{id}-{suffix}")), label).on_click(
                move |w, cx| {
                    let intent = intent.clone();
                    me.update(cx, |v, cx| {
                        v.menu_open = None;
                        say(&v.on_intent, intent, w, cx);
                        cx.notify();
                    })
                    .ok();
                },
            )
        };
        let mut open = div()
            .id(SharedString::from(format!("template-{id}")))
            .flex()
            .flex_1()
            .items_center()
            .gap(sp(2.5))
            .child(div().text_color(fg).child(t.name.clone()))
            .child(div().text_color(muted).child(template_size(t)));
        if t.shared {
            open = open.child(Badge::new("Shared"));
        }
        let open_intent = TemplateIntent::Open {
            id: id.clone(),
            kind,
        };
        let m = me.clone();
        let open = open.on_click(move |_, w, cx| {
            let intent = open_intent.clone();
            m.update(cx, |v, cx| say(&v.on_intent, intent, w, cx)).ok();
        });
        let mut row = div()
            .flex()
            .items_center()
            .gap(sp(2.5))
            .px(sp(2.))
            .child(open);
        if self.can_edit {
            row = row.child(intent_button(
                "use",
                "Use…".into(),
                TemplateIntent::Use {
                    id: id.clone(),
                    kind,
                },
            ));
        }
        if can_share || can_stop || can_delete {
            let m = me.clone();
            let toggle = id.clone();
            row = row.child(
                IconButton::new(
                    SharedString::from(format!("template-{id}-more")),
                    IconName::Ellipsis,
                    format!("More for {}", t.name),
                )
                .on_click(move |_, cx| {
                    let toggle = toggle.clone();
                    m.update(cx, |v, cx| {
                        v.menu_open = (v.menu_open.as_deref() != Some(&toggle)).then_some(toggle);
                        cx.notify();
                    })
                    .ok();
                }),
            );
        }
        let mut out = div().flex().flex_col().child(row);
        if self.menu_open.as_deref() == Some(id.as_str()) {
            let mut menu = div()
                .flex()
                .flex_col()
                .gap(sp(1.))
                .pl(sp(4.))
                .child(intent_button(
                    "open",
                    if mine { "Edit" } else { "Open" }.into(),
                    TemplateIntent::Open {
                        id: id.clone(),
                        kind,
                    },
                ));
            if !t.shared && can_share {
                if t.private_source {
                    // From a private project: ask first (use-template-actions.tsx requestShare).
                    let (m, ask) = (me.clone(), id.clone());
                    menu = menu.child(
                        Button::new(
                            SharedString::from(format!("template-{id}-share")),
                            "Share with the workspace…",
                        )
                        .on_click(move |_, cx| {
                            let ask = ask.clone();
                            m.update(cx, |v, cx| {
                                v.menu_open = None;
                                v.confirming = Some(ask);
                                cx.notify();
                            })
                            .ok();
                        }),
                    );
                } else {
                    menu = menu.child(intent_button(
                        "share",
                        "Share with the workspace…".into(),
                        TemplateIntent::Share {
                            id: id.clone(),
                            kind,
                            shared: true,
                        },
                    ));
                }
            }
            if can_stop {
                menu = menu.child(intent_button(
                    "unshare",
                    "Stop sharing".into(),
                    TemplateIntent::Share {
                        id: id.clone(),
                        kind,
                        shared: false,
                    },
                ));
            }
            if can_delete {
                menu = menu.child(intent_button(
                    "delete",
                    "Delete template".into(),
                    TemplateIntent::Delete {
                        id: id.clone(),
                        kind,
                    },
                ));
            }
            out = out.child(menu);
        }
        if self.confirming.as_deref() == Some(id.as_str()) {
            out = out.child(self.share_confirm(t, cx));
        }
        out.into_any_element()
    }

    /// "Share “X”?" for a template saved from a private project: Cancel or Share.
    fn share_confirm(&self, t: &Template, cx: &mut Context<Self>) -> AnyElement {
        let fg = theme::color(cx, Token::Foreground);
        let muted = theme::color(cx, Token::MutedForeground);
        let (title, says) = share_confirm_text(t);
        let me = cx.entity().downgrade();
        let m = me.clone();
        let share = TemplateIntent::Share {
            id: t.id.clone(),
            kind: t.kind,
            shared: true,
        };
        div()
            .flex()
            .flex_col()
            .gap(sp(2.))
            .p(sp(3.))
            .child(
                findable(div().id("template-share-confirm-title"))
                    .text_color(fg)
                    .child(title),
            )
            .child(div().text_color(muted).child(says))
            .child(
                div()
                    .flex()
                    .gap(sp(2.))
                    .child(
                        Button::new("template-share-cancel", "Cancel").on_click(move |_, cx| {
                            m.update(cx, |v, cx| {
                                v.confirming = None;
                                cx.notify();
                            })
                            .ok();
                        }),
                    )
                    .child(Button::new("template-share-confirm", "Share").on_click(
                        move |w, cx| {
                            let share = share.clone();
                            me.update(cx, |v, cx| {
                                v.confirming = None;
                                say(&v.on_intent, share, w, cx);
                                cx.notify();
                            })
                            .ok();
                        },
                    )),
            )
            .into_any_element()
    }

    fn section(
        &self,
        id: &'static str,
        label: &str,
        list: &[&Template],
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let mut s = findable(div().id(id))
            .flex()
            .flex_col()
            .child(CollectionHeader::new(label.to_string()).count(list.len().to_string()));
        for t in list {
            s = s.child(self.row(t, cx));
        }
        s.into_any_element()
    }
}

impl Render for TemplatesView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let fg = theme::color(cx, Token::Foreground);
        let muted = theme::color(cx, Token::MutedForeground);
        // `templates-view.tsx`: a Toolbar row (the title, a spacer, an outline sm button), then
        // the line under it, mb-3 space-y-1.
        let mut head = div()
            .flex()
            .items_center()
            .gap(sp(2.))
            .child(
                text::font(
                    findable(div().id("templates-title")),
                    Family::Display,
                    Token::TextLg,
                    Token::FontWeightRegular,
                    cx,
                )
                .min_w_0()
                .truncate()
                .text_color(fg)
                .child("Templates"),
            )
            .child(div().flex_1());
        if self.can_edit {
            let me = cx.entity().downgrade();
            head = head.child(
                Button::new("templates-new-project", "New project from template…")
                    .variant(ButtonVariant::Outline)
                    .size(ButtonSize::Sm)
                    .on_click(move |w, cx| {
                        me.update(cx, |v, cx| {
                            say(&v.on_intent, TemplateIntent::NewProjectFromTemplate, w, cx)
                        })
                        .ok();
                    }),
            );
        }
        let top = div().flex_none().flex().flex_col().gap(sp(1.)).mb(sp(3.)).child(head).child(
            text::font(
                div().text_color(muted),
                Family::Sans,
                Token::TextXs,
                Token::FontWeightRegular,
                cx,
            )
            .child(
                "Yours, and the ones shared with the workspace. Save one from a task's or a project's ⋯.",
            ),
        );
        let mut root = div()
            .size_full()
            .min_h_0()
            .flex()
            .flex_col()
            .px(sp(4.))
            .pt(sp(3.))
            .pb(sp(4.))
            .child(top);
        if self.loaded && self.templates.is_empty() {
            return root.child(
                div().flex_1().min_h_0().child(
                    EmptyState::new("No templates yet")
                        .icon(IconName::FileStack)
                        .description(
                            "Save a task or a project as a template from its ⋯. Its dates are kept as days from the start.",
                        ),
                ),
            );
        }
        let mut body = div()
            .id("templates-scroll")
            .flex_1()
            .min_h_0()
            .flex()
            .flex_col()
            .gap(sp(4.))
            .overflow_y_scroll();
        let all = self.templates.clone();
        let projects: Vec<&Template> = all
            .iter()
            .filter(|t| t.kind == TemplateKind::Project)
            .collect();
        let tasks: Vec<&Template> = all
            .iter()
            .filter(|t| t.kind == TemplateKind::Task)
            .collect();
        if !projects.is_empty() {
            body = body.child(self.section("templates-projects", "Projects", &projects, cx));
        }
        if !tasks.is_empty() {
            body = body.child(self.section("templates-tasks", "Tasks", &tasks, cx));
        }
        root = root.child(body);
        root
    }
}

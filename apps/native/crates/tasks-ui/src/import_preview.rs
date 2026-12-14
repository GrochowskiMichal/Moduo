//! The import dialog's preview step (`import-dialog.tsx` PreviewStep): the counts line, each
//! project (new, or the one an earlier run filled), the statuses with their categories to confirm,
//! the people in the file mapped to members, the two choices, and what changes on the way in.

use std::collections::HashMap;

use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_core::importers::plan::{
    choose_plan, describe_notes, describe_skips, finished_count, plan_people, plan_tasks,
    skipped_total, suggest_assignees, Me, PlanChoice,
};
use moduo_tasks_core::importers::plural;
use moduo_tasks_core::importers::run::{resolve_plan, ImportPeople, ProjectTarget};
use moduo_tasks_core::statuses::category_label;
use moduo_tokens::Token;
use moduo_ui::gpui::{div, prelude::*, AnyElement, Context, SharedString};
use moduo_ui::primitives::{Checkbox, Select};
use moduo_ui::space::sp;
use moduo_ui::theme;

use crate::import_dialog::{
    preview_line, ImportIntent, ImportStep, PreviewState, TaskImportDialog,
};

const UNASSIGNED: &str = "unassigned";

impl TaskImportDialog {
    fn preview_state(&mut self) -> Option<&mut PreviewState> {
        match &mut self.step {
            ImportStep::Preview(p) => Some(p),
            _ => None,
        }
    }

    pub(crate) fn preview(&mut self, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let ImportStep::Preview(p) = self.step.clone() else {
            return vec![];
        };
        let (fg, muted) = (
            theme::color(cx, Token::Foreground),
            theme::color(cx, Token::MutedForeground),
        );
        let finished = finished_count(&p.plan);
        let chosen = choose_plan(
            &p.plan,
            &PlanChoice {
                include_finished: p.include_finished,
                categories: p.categories.clone(),
            },
        );
        let resolved = resolve_plan(chosen.clone(), &self.setup.context);
        let is_new = |t: &moduo_tasks_core::importers::plan::PlanTask| {
            !resolved.existing.contains_key(&t.key)
        };
        let people = plan_people(&chosen, Some(&is_new));
        let takers: Vec<_> = self
            .setup
            .members
            .iter()
            .filter(|m| m.can_take_tasks)
            .cloned()
            .collect();
        let me = Me {
            user_id: self.setup.user_id.clone(),
            email: self.setup.user_email.clone(),
        };
        let pairs: Vec<_> = people
            .iter()
            .map(|x| (x.key.clone(), x.person.clone()))
            .collect();
        let suggested = suggest_assignees(&pairs, &takers, &me);
        let assignee_of: HashMap<String, Option<String>> = people
            .iter()
            .map(|x| {
                let pick = p
                    .picked
                    .get(&x.key)
                    .cloned()
                    .unwrap_or_else(|| suggested.get(&x.key).cloned().flatten());
                (
                    x.key.clone(),
                    pick.filter(|id| takers.iter().any(|t| &t.user_id == id)),
                )
            })
            .collect();
        let task_count = plan_tasks(&chosen).len();
        let skipped = skipped_total(&chosen.skipped);
        let mut out = vec![Self::line(
            "import-preview-line",
            preview_line(task_count, chosen.projects.len(), skipped),
            fg,
        )];

        for (i, project) in chosen.projects.iter().enumerate() {
            let target = match resolved.targets.get(i) {
                Some(ProjectTarget::Existing { name, .. }) => {
                    format!("into “{name}”, imported before")
                }
                _ => "new project".into(),
            };
            let sections = if project.sections.is_empty() {
                String::new()
            } else {
                format!(" · {}", plural(project.sections.len(), "section"))
            };
            let words = format!(
                "{} · {}{sections}",
                target,
                plural(project.tasks.len(), "task")
            );
            out.push(
                div()
                    .flex()
                    .gap(sp(2.))
                    .child(div().text_color(fg).child(project.name.clone()))
                    .child(div().text_color(muted).child(words))
                    .into_any_element(),
            );
        }
        if resolved.counts.updated_tasks > 0 {
            out.push(div().text_color(muted).child(format!(
                "{} came in before: their text and dates are updated; where they are and their status stay as they are. Nothing is duplicated.",
                plural(resolved.counts.updated_tasks, "task")
            )).into_any_element());
        }

        let status_projects: Vec<_> = p
            .plan
            .projects
            .iter()
            .filter(|x| !x.statuses.is_empty())
            .collect();
        if !status_projects.is_empty() {
            let head = if p.plan.source.as_str() == "trello" {
                "Each list becomes a status. Check where it belongs:"
            } else {
                "Statuses:"
            };
            out.push(div().text_color(muted).child(head).into_any_element());
            let many = status_projects.len() > 1;
            let mut n = 0;
            for project in &status_projects {
                for s in &project.statuses {
                    let value = p
                        .categories
                        .get(&project.name)
                        .and_then(|c| c.get(&s.name))
                        .copied()
                        .unwrap_or(s.category);
                    let mut select = Select::new(
                        SharedString::from(format!("import-category-{n}")),
                        value.as_str(),
                    );
                    for c in TaskStatusCategory::ALL {
                        select = select.option(c.as_str(), category_label(*c));
                    }
                    let (pname, sname) = (project.name.clone(), s.name.clone());
                    let me = cx.entity().downgrade();
                    let select = select.on_change(move |v, _, cx| {
                        let Some(c) = TaskStatusCategory::parse(v) else {
                            return;
                        };
                        let (pname, sname) = (pname.clone(), sname.clone());
                        me.update(cx, |d, cx| {
                            if let Some(st) = d.preview_state() {
                                st.categories.entry(pname).or_default().insert(sname, c);
                            }
                            cx.notify();
                        })
                        .ok();
                    });
                    let name = if many {
                        format!("{} · {}", s.name, project.name)
                    } else {
                        s.name.clone()
                    };
                    out.push(
                        div()
                            .flex()
                            .items_center()
                            .gap(sp(2.))
                            .child(div().flex_1().text_color(fg).child(name))
                            .child(select)
                            .into_any_element(),
                    );
                    n += 1;
                }
            }
        }

        if !people.is_empty() {
            out.push(
                div()
                    .text_color(muted)
                    .child(moduo_ui::text::Text::new(
                        "People in the file. Pick who each one is here:",
                    ))
                    .into_any_element(),
            );
            for (i, person) in people.iter().enumerate() {
                let value = assignee_of
                    .get(&person.key)
                    .cloned()
                    .flatten()
                    .unwrap_or_else(|| UNASSIGNED.into());
                let mut select =
                    Select::new(SharedString::from(format!("import-assignee-{i}")), value)
                        .option(UNASSIGNED, "Unassigned");
                for t in &takers {
                    let name = if t.user_id == self.setup.user_id {
                        format!("{} (you)", t.full_name)
                    } else {
                        t.full_name.clone()
                    };
                    select = select.option(t.user_id.clone(), name);
                }
                let key = person.key.clone();
                let me = cx.entity().downgrade();
                let select = select.on_change(move |v, _, cx| {
                    let pick = (v != UNASSIGNED).then(|| v.to_string());
                    let key = key.clone();
                    me.update(cx, |d, cx| {
                        if let Some(st) = d.preview_state() {
                            st.picked.insert(key, pick);
                        }
                        cx.notify();
                    })
                    .ok();
                });
                let words = format!("{} · {}", person.label, plural(person.tasks, "task"));
                out.push(
                    div()
                        .flex()
                        .items_center()
                        .gap(sp(2.))
                        .child(div().flex_1().child(Self::line(
                            SharedString::from(format!("import-person-{i}")),
                            words,
                            fg,
                        )))
                        .child(select)
                        .into_any_element(),
                );
            }
        }

        let mut choices = div().flex().flex_col().gap(sp(1.5));
        if finished > 0 {
            let me = cx.entity().downgrade();
            choices = choices.child(
                div()
                    .flex()
                    .items_center()
                    .gap(sp(2.))
                    .child(
                        Checkbox::new("import-include-finished", p.include_finished).on_change(
                            move |on, _, cx| {
                                me.update(cx, |d, cx| {
                                    if let Some(st) = d.preview_state() {
                                        st.include_finished = on;
                                    }
                                    cx.notify();
                                })
                                .ok();
                            },
                        ),
                    )
                    .child(div().text_color(fg).child(format!(
                        "Include finished tasks ({})",
                        moduo_tasks_core::importers::count_words(finished)
                    ))),
            );
        }
        if resolved.counts.nobody_on_it > 0 {
            let me = cx.entity().downgrade();
            choices = choices.child(
                div()
                    .flex()
                    .items_center()
                    .gap(sp(2.))
                    .child(
                        Checkbox::new("import-nobody-to-me", p.assign_nobody_to_me).on_change(
                            move |on, _, cx| {
                                me.update(cx, |d, cx| {
                                    if let Some(st) = d.preview_state() {
                                        st.assign_nobody_to_me = on;
                                    }
                                    cx.notify();
                                })
                                .ok();
                            },
                        ),
                        // "to you", never "to me" (MOD-137).
                    )
                    .child(div().text_color(fg).child(format!(
                        "Assign the {} nobody is on to you",
                        plural(resolved.counts.nobody_on_it, "task")
                    ))),
            );
        }
        out.push(choices.into_any_element());

        let notes = describe_notes(&p.plan.notes);
        if !notes.is_empty() || skipped > 0 {
            out.push(
                div()
                    .text_color(muted)
                    .child(moduo_ui::text::Text::new("On the way in"))
                    .into_any_element(),
            );
            if skipped > 0 {
                out.push(
                    div()
                        .text_color(muted)
                        .child(format!(
                            "Skipped: {}",
                            describe_skips(&chosen.skipped).join(" · ")
                        ))
                        .into_any_element(),
                );
            }
            for n in notes {
                out.push(div().text_color(muted).child(n).into_any_element());
            }
        }

        let people_picks = ImportPeople {
            assign_nobody_to_me: p.assign_nobody_to_me,
            assignee_of,
        };
        let mut footer = div().flex().justify_end().gap(sp(2.)).child(self.button(
            "import-back",
            "Choose another file",
            true,
            cx,
            |d, _, cx| {
                d.step = ImportStep::Pick { error: None };
                cx.notify();
            },
        ));
        if task_count > 0 {
            footer = footer.child(self.button(
                "import-run",
                format!("Import {}", plural(task_count, "task")),
                false,
                cx,
                move |d, w, cx| {
                    let total = plan_tasks(&chosen).len();
                    d.say(
                        ImportIntent::Run {
                            plan: chosen.clone(),
                            people: people_picks.clone(),
                        },
                        w,
                        cx,
                    );
                    d.step = ImportStep::Running { done: 0, total };
                    cx.notify();
                },
            ));
        }
        out.push(footer.into_any_element());
        out
    }
}

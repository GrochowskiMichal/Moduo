//! The import dialog's preview step (`import-dialog.tsx` PreviewStep): the counts line, each
//! project (new, or the one an earlier run filled), the statuses with their categories to confirm,
//! the people in the file mapped to members, the two choices, and what changes on the way in.
//!
//! [`PreviewFacts::of`] works it all out once per change of choices (the old view did it in
//! `render`); the choice methods on `ImportState` change the choices and work it out again.

use std::collections::HashMap;

use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_core::importers::plan::{
    choose_plan, describe_notes, describe_skips, finished_count, plan_people, plan_tasks,
    skipped_total, suggest_assignees, ImportPlan, Me, Member, PlanChoice, PlanTask,
};
use moduo_tasks_core::importers::run::{resolve_plan, ImportContext, ImportPeople, ProjectTarget};
use moduo_tasks_core::importers::{count_words, plural};
use moduo_tasks_core::statuses::category_label;

use super::{ImportState, PreviewState};
use crate::choices::{Choice, Choices};
use crate::ui::Ctx;

/// The assignee pickers' "Unassigned" row id.
pub const UNASSIGNED: &str = "unassigned";

/// "12 tasks, 1 project, 3 skipped".
pub fn preview_line(tasks: usize, projects: usize, skipped: usize) -> String {
    format!(
        "{}, {}, {} skipped",
        plural(tasks, "task"),
        plural(projects, "project"),
        count_words(skipped)
    )
}

/// A project of the file: its name and "new project · 2 tasks · 1 section".
#[derive(Clone, Debug, PartialEq)]
pub struct ProjectRow {
    pub name: String,
    pub words: String,
}

/// A status of the file and the category it lands in.
#[derive(Clone, Debug, PartialEq)]
pub struct StatusRow {
    pub project: String,
    pub status: String,
    /// "Doing", or "Doing · Q4" when the file has more than one project with statuses.
    pub label: String,
    pub value: TaskStatusCategory,
}

/// A person in the file and who they are here.
#[derive(Clone, Debug, PartialEq)]
pub struct PersonRow {
    pub key: String,
    /// "Jan Novak · jan@acme.com · 1 task".
    pub words: String,
    /// The member picked or suggested (None: Unassigned).
    pub value: Option<String>,
    /// The picker's shown label ("Unassigned", "Maya Chen").
    pub value_label: String,
}

/// Everything the preview shows and what Import sends.
#[derive(Clone, Debug, PartialEq)]
pub struct PreviewFacts {
    pub line: String,
    pub projects: Vec<ProjectRow>,
    /// "3 tasks came in before: …", on a re-run.
    pub updated: Option<String>,
    /// The statuses' heading (Trello's lists say more), when the file has statuses.
    pub status_head: Option<&'static str>,
    pub statuses: Vec<StatusRow>,
    pub people: Vec<PersonRow>,
    /// The members who can take tasks: (user id, "Sam Student (you)").
    pub takers: Vec<(String, String)>,
    /// "Include finished tasks (three)", when the file has finished tasks; and its value.
    pub finished_label: Option<String>,
    pub include_finished: bool,
    /// "Assign the 2 tasks nobody is on to you", when there are some; and its value.
    pub nobody_label: Option<String>,
    pub assign_nobody_to_me: bool,
    /// "Skipped: …".
    pub skipped_line: Option<String>,
    pub notes: Vec<String>,
    /// "Import 2 tasks" (no button with nothing to import).
    pub run_label: Option<String>,
    pub task_count: usize,
    /// What Import sends.
    pub chosen: ImportPlan,
    pub people_picks: ImportPeople,
}

impl PreviewFacts {
    pub fn of(
        p: &PreviewState,
        context: &ImportContext,
        members: &[Member],
        user_id: &str,
        email: Option<&str>,
    ) -> Self {
        let finished = finished_count(&p.plan);
        let chosen = choose_plan(
            &p.plan,
            &PlanChoice {
                include_finished: p.include_finished,
                categories: p.categories.clone(),
            },
        );
        let resolved = resolve_plan(chosen.clone(), context);
        let is_new = |t: &PlanTask| !resolved.existing.contains_key(&t.key);
        let people = plan_people(&chosen, Some(&is_new));
        let takers: Vec<Member> = members
            .iter()
            .filter(|m| m.can_take_tasks)
            .cloned()
            .collect();
        let me = Me {
            user_id: user_id.to_string(),
            email: email.map(str::to_string),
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

        let projects = chosen
            .projects
            .iter()
            .enumerate()
            .map(|(i, project)| {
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
                ProjectRow {
                    name: project.name.clone(),
                    words: format!(
                        "{} · {}{sections}",
                        target,
                        plural(project.tasks.len(), "task")
                    ),
                }
            })
            .collect();
        let updated = (resolved.counts.updated_tasks > 0).then(|| {
            format!(
                "{} came in before: their text and dates are updated; where they are and their status stay as they are. Nothing is duplicated.",
                plural(resolved.counts.updated_tasks, "task")
            )
        });

        let with_statuses: Vec<_> = p
            .plan
            .projects
            .iter()
            .filter(|x| !x.statuses.is_empty())
            .collect();
        let status_head = (!with_statuses.is_empty()).then(|| {
            if p.plan.source.as_str() == "trello" {
                "Each list becomes a status. Check where it belongs:"
            } else {
                "Statuses:"
            }
        });
        let many = with_statuses.len() > 1;
        let statuses = with_statuses
            .iter()
            .flat_map(|project| {
                project.statuses.iter().map(move |s| StatusRow {
                    project: project.name.clone(),
                    status: s.name.clone(),
                    label: if many {
                        format!("{} · {}", s.name, project.name)
                    } else {
                        s.name.clone()
                    },
                    value: p
                        .categories
                        .get(&project.name)
                        .and_then(|c| c.get(&s.name))
                        .copied()
                        .unwrap_or(s.category),
                })
            })
            .collect();

        let taker_rows: Vec<(String, String)> = takers
            .iter()
            .map(|t| {
                let name = if t.user_id == user_id {
                    format!("{} (you)", t.full_name)
                } else {
                    t.full_name.clone()
                };
                (t.user_id.clone(), name)
            })
            .collect();
        let people_rows = people
            .iter()
            .map(|person| {
                let value = assignee_of.get(&person.key).cloned().flatten();
                let value_label = value
                    .as_ref()
                    .and_then(|v| taker_rows.iter().find(|(id, _)| id == v))
                    .map_or_else(|| "Unassigned".to_string(), |(_, n)| n.clone());
                PersonRow {
                    key: person.key.clone(),
                    words: format!("{} · {}", person.label, plural(person.tasks, "task")),
                    value,
                    value_label,
                }
            })
            .collect();

        let notes = describe_notes(&p.plan.notes);
        Self {
            line: preview_line(task_count, chosen.projects.len(), skipped),
            projects,
            updated,
            status_head,
            statuses,
            people: people_rows,
            takers: taker_rows,
            finished_label: (finished > 0)
                .then(|| format!("Include finished tasks ({})", count_words(finished))),
            include_finished: p.include_finished,
            // "to you", never "to me" (MOD-137).
            nobody_label: (resolved.counts.nobody_on_it > 0).then(|| {
                format!(
                    "Assign the {} nobody is on to you",
                    plural(resolved.counts.nobody_on_it, "task")
                )
            }),
            assign_nobody_to_me: p.assign_nobody_to_me,
            skipped_line: (skipped > 0)
                .then(|| format!("Skipped: {}", describe_skips(&chosen.skipped).join(" · "))),
            notes,
            run_label: (task_count > 0).then(|| format!("Import {}", plural(task_count, "task"))),
            task_count,
            people_picks: ImportPeople {
                assign_nobody_to_me: p.assign_nobody_to_me,
                assignee_of,
            },
            chosen,
        }
    }

    /// The "On the way in" block shows.
    pub fn has_way_in(&self) -> bool {
        self.skipped_line.is_some() || !self.notes.is_empty()
    }
}

impl ImportState {
    /// A status's category confirmed.
    pub fn set_category(
        &mut self,
        project: &str,
        status: &str,
        category: TaskStatusCategory,
        ctx: &Ctx,
    ) {
        if let Some(st) = self.preview_state() {
            st.categories
                .entry(project.to_string())
                .or_default()
                .insert(status.to_string(), category);
        }
        self.refresh(ctx);
    }

    /// Who a person in the file is here (None: Unassigned).
    pub fn pick_assignee(&mut self, key: &str, user_id: Option<String>, ctx: &Ctx) {
        if let Some(st) = self.preview_state() {
            st.picked.insert(key.to_string(), user_id);
        }
        self.refresh(ctx);
    }

    pub fn set_include_finished(&mut self, on: bool, ctx: &Ctx) {
        if let Some(st) = self.preview_state() {
            st.include_finished = on;
        }
        self.refresh(ctx);
    }

    pub fn set_assign_nobody_to_me(&mut self, on: bool, ctx: &Ctx) {
        if let Some(st) = self.preview_state() {
            st.assign_nobody_to_me = on;
        }
        self.refresh(ctx);
    }

    /// The `i`th person's picker: Unassigned, then each member who can take tasks.
    pub fn assignee_choices(&self, i: usize) -> Choices {
        let Some(f) = &self.preview else {
            return Choices::default();
        };
        let Some(person) = f.people.get(i) else {
            return Choices::default();
        };
        let rows = std::iter::once((UNASSIGNED.to_string(), "Unassigned".to_string()))
            .chain(f.takers.iter().cloned());
        let items = rows
            .map(|(id, label)| {
                let on = person.value.as_deref().unwrap_or(UNASSIGNED) == id;
                let key = person.key.clone();
                let pick = (id != UNASSIGNED).then(|| id.clone());
                Choice::radio(id, label, on)
                    .ui(move |t| t.import.pick_assignee(&key, pick.clone(), &t.ctx))
            })
            .collect();
        Choices::new(items).select_list()
    }

    /// The `i`th status's category picker.
    pub fn category_choices(&self, i: usize) -> Choices {
        let Some(row) = self.preview.as_ref().and_then(|f| f.statuses.get(i)) else {
            return Choices::default();
        };
        let items = TaskStatusCategory::ALL
            .iter()
            .map(|c| {
                let (p, s, c) = (row.project.clone(), row.status.clone(), *c);
                Choice::radio(c.as_str(), category_label(c), c == row.value)
                    .ui(move |t| t.import.set_category(&p, &s, c, &t.ctx))
            })
            .collect();
        Choices::new(items).select_list()
    }
}

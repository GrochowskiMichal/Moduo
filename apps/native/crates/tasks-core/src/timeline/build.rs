//! `buildTimelineRows`: every row a scope shows, in order (`timeline-rows.ts`, REPLAN 67).

use std::cmp::Ordering;
use std::collections::{BTreeSet, HashMap, HashSet};

use super::rows::*;
use super::scale::{day_num_of_instant, Day, Extent};
use crate::PRIVATE_PROJECT_LABEL;
use crate::{is_open_task, Bucket, Section, Task, TaskSession};
use moduo_contracts::vocab::{ProjectState, TaskStatusCategory};

struct Ctx<'a, 'i> {
    input: &'i TimelineRowsInput<'a>,
    sessions_by_task: HashMap<&'a str, Vec<TaskSession>>,
    section_by_id: HashMap<&'a str, &'a Section>,
    sections_by_project: HashMap<&'a str, Vec<&'a Section>>,
    tasks_by_project: HashMap<&'a str, Vec<&'a Task>>,
    all_by_project: HashMap<&'a str, Vec<&'a Task>>,
    scope_ids: HashSet<&'a str>,
    points: HashMap<&'a str, Option<TimelinePoint>>,
    extent: Option<Extent>,
    due_days: Vec<Day>,
    has_marks: bool,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Order {
    Manual,
    Date,
}

fn by_position(a: &Task, b: &Task) -> Ordering {
    a.position.cmp(&b.position)
}

impl<'a> Ctx<'a, '_> {
    fn widen(&mut self, day: Day) {
        self.has_marks = true;
        self.extent = Some(match self.extent {
            None => Extent { min: day, max: day },
            Some(e) => Extent {
                min: e.min.min(day),
                max: e.max.max(day),
            },
        });
    }

    fn point_for(&mut self, task: &'a Task) -> Option<TimelinePoint> {
        if let Some(p) = self.points.get(task.id.as_str()) {
            return *p;
        }
        let sessions = self
            .sessions_by_task
            .get(task.id.as_str())
            .map_or(&[][..], Vec::as_slice);
        let i = self.input;
        let p = point_of(task, sessions, i.today, i.now, i.tz);
        self.points.insert(&task.id, p);
        p
    }

    /// A subtask shown under its parent (or not at all) rather than on its own.
    fn parent_in_scope(&self, task: &Task) -> bool {
        parent_of(task).is_some_and(|p| self.scope_ids.contains(p))
    }

    fn shows(&mut self, task: &'a Task) -> bool {
        if (self.input.is_hidden)(task) {
            return false;
        }
        if self.point_for(task).is_some() {
            return true;
        }
        self.input.show_undated && !is_closed(task)
    }

    fn task_rows(
        &mut self,
        tasks: &[&'a Task],
        depth: usize,
        band: Option<DaySpan>,
        order: Order,
    ) -> Vec<TimelineRow<'a>> {
        let nested = self.input.subtasks == TimelineSubtasks::Nested;
        let in_group: HashSet<&str> = tasks.iter().map(|t| t.id.as_str()).collect();
        let mut tops: Vec<&'a Task> = Vec::new();
        let mut children: HashMap<&str, Vec<&'a Task>> = HashMap::new();
        for &task in tasks {
            if let Some(p) = parent_of(task).filter(|p| in_group.contains(p)) {
                children.entry(p).or_default().push(task);
                continue;
            }
            if !nested && self.parent_in_scope(task) {
                continue;
            }
            tops.push(task);
        }
        let sorted = self.sort_tasks(tops, order);
        let mut rows = Vec::new();
        for task in sorted {
            let shown = self.shows(task);
            if shown {
                rows.push(self.task_row(task, depth, band));
            }
            if !nested {
                continue;
            }
            let Some(kids) = children.get(task.id.as_str()) else {
                continue;
            };
            let mut kids = kids.clone();
            kids.sort_by(|a, b| by_position(a, b));
            for kid in kids {
                if self.shows(kid) {
                    let d = if shown { depth + 1 } else { depth };
                    rows.push(self.task_row(kid, d, band));
                }
            }
        }
        rows
    }

    fn sort_tasks(&mut self, mut tasks: Vec<&'a Task>, order: Order) -> Vec<&'a Task> {
        if order == Order::Manual {
            tasks.sort_by(|a, b| by_position(a, b));
            return tasks;
        }
        let days: HashMap<&str, Option<Day>> = tasks
            .iter()
            .map(|t| (t.id.as_str(), self.point_for(t).map(|p| p.day)))
            .collect();
        tasks.sort_by(|a, b| {
            let (x, y) = (days[a.id.as_str()], days[b.id.as_str()]);
            match (x, y) {
                (Some(x), Some(y)) if x != y => x.cmp(&y),
                (None, Some(_)) => Ordering::Greater,
                (Some(_), None) => Ordering::Less,
                _ => by_position(a, b),
            }
        });
        tasks
    }

    fn task_row(&mut self, task: &'a Task, depth: usize, band: Option<DaySpan>) -> TimelineRow<'a> {
        let point = self.point_for(task);
        if let Some(p) = point {
            self.widen(p.day);
        }
        let mut session_days = Vec::new();
        if self.input.show_sessions {
            let mut days = BTreeSet::new();
            for s in self
                .sessions_by_task
                .get(task.id.as_str())
                .into_iter()
                .flatten()
            {
                if let Some(d) = day_num_of_instant(Some(&s.starts_at), self.input.tz) {
                    if Some(d) != point.map(|p| p.day) {
                        days.insert(d);
                    }
                }
            }
            session_days = days.into_iter().collect();
            for d in &session_days {
                self.widen(*d);
            }
        }
        TimelineRow::Task {
            key: task_row_key(&task.id),
            task,
            depth,
            point,
            band,
            session_days,
        }
    }

    fn project_body(
        &mut self,
        project_id: &str,
        depth: usize,
        group: TimelineGroup,
    ) -> Vec<TimelineRow<'a>> {
        let tasks = self
            .tasks_by_project
            .get(project_id)
            .cloned()
            .unwrap_or_default();
        let sections = self
            .sections_by_project
            .get(project_id)
            .cloned()
            .unwrap_or_default();
        if group == TimelineGroup::Assignee {
            return self.assignee_groups(&tasks, depth, &format!("{project_id}:"));
        }
        if group != TimelineGroup::Section || sections.is_empty() {
            return self.task_rows(&tasks, depth, None, Order::Manual);
        }
        let mut rows = Vec::new();
        let mut by_section: HashMap<Option<&str>, Vec<&'a Task>> = HashMap::new();
        for &task in &tasks {
            let id = task
                .section_id
                .as_ref()
                .and_then(|s| s.as_deref())
                .filter(|s| !s.is_empty() && self.section_by_id.contains_key(s));
            by_section.entry(id).or_default().push(task);
        }
        let loose = by_section.get(&None).cloned().unwrap_or_default();
        if !loose.is_empty() {
            let key = section_row_key(project_id, None);
            let folded = self.input.folded.contains(&key);
            let c = progress_of(loose.iter().copied());
            rows.push(TimelineRow::Section {
                key,
                project_id: project_id.to_string(),
                section: None,
                depth,
                done: c.done,
                total: c.total,
                band: None,
                milestone: None,
                folded,
            });
            if !folded {
                rows.extend(self.task_rows(&loose, depth + 1, None, Order::Manual));
            }
        }
        for section in sections {
            let key = section_row_key(project_id, Some(&section.id));
            let folded = self.input.folded.contains(&key);
            let own = by_section
                .get(&Some(section.id.as_str()))
                .cloned()
                .unwrap_or_default();
            if self.input.filtering && own.is_empty() {
                continue;
            }
            let c = progress_of(own.iter().copied());
            let (band, milestone) = section_span(section);
            if let Some(b) = band {
                self.widen(b.start);
                self.widen(b.end);
            }
            if let Some(m) = milestone {
                self.widen(m);
            }
            rows.push(TimelineRow::Section {
                key,
                project_id: project_id.to_string(),
                section: Some(section),
                depth,
                done: c.done,
                total: c.total,
                band,
                milestone,
                folded,
            });
            if !folded {
                rows.extend(self.task_rows(&own, depth + 1, band, Order::Manual));
            }
        }
        rows
    }

    fn assignee_groups(
        &mut self,
        tasks: &[&'a Task],
        depth: usize,
        key_prefix: &str,
    ) -> Vec<TimelineRow<'a>> {
        let mut by_person: Vec<(Option<&'a str>, Vec<&'a Task>)> = Vec::new();
        for &task in tasks {
            let id = task.assignee_id.as_deref();
            match by_person.iter_mut().find(|(p, _)| *p == id) {
                Some((_, list)) => list.push(task),
                None => by_person.push((id, vec![task])),
            }
        }
        let name = self.input.person_name;
        by_person.sort_by(|(a, _), (b, _)| match (a, b) {
            (None, None) => Ordering::Equal,
            (None, _) => Ordering::Greater,
            (_, None) => Ordering::Less,
            (Some(a), Some(b)) => locale_cmp(&name(a), &name(b)),
        });
        let mut rows = Vec::new();
        for (person, list) in by_person {
            let own = self.task_rows(&list, depth, None, Order::Date);
            if own.is_empty() {
                continue;
            }
            rows.push(TimelineRow::Group {
                key: format!("group:{key_prefix}person:{}", person.unwrap_or("none")),
                label: person.map_or_else(|| "Unassigned".to_string(), name),
                color: None,
                count: count_tasks(&own),
            });
            rows.extend(own);
        }
        rows
    }

    fn project_row(
        &mut self,
        project: &'a Bucket,
        depth: usize,
        expandable: bool,
    ) -> TimelineRow<'a> {
        let all = self
            .all_by_project
            .get(project.id.as_str())
            .cloned()
            .unwrap_or_default();
        let sections = self
            .sections_by_project
            .get(project.id.as_str())
            .cloned()
            .unwrap_or_default();
        let mut open_days = Vec::new();
        for &task in &all {
            if is_closed(task) {
                continue;
            }
            if let Some(p) = self.point_for(task) {
                open_days.push(p.day);
            }
        }
        let bar = project_bar_of(
            project.starts_on.as_ref().and_then(|s| s.as_deref()),
            project.target_on.as_ref().and_then(|s| s.as_deref()),
            &sections,
            &open_days,
        );
        if let Some(b) = &bar {
            let (s, e) = (b.start, b.end);
            self.widen(s);
            self.widen(e);
        }
        let expanded = expandable && self.input.expanded.contains(&project.id);
        TimelineRow::Project {
            key: project_row_key(&project.id),
            project,
            depth,
            bar,
            progress: progress_of(top_level(&all)),
            expandable,
            expanded,
            muted: matches!(
                project.status,
                Some(ProjectState::OnHold | ProjectState::Done)
            ),
        }
    }

    fn workspace_rows(&mut self) -> Vec<TimelineRow<'a>> {
        let input = self.input;
        let projects: Vec<&'a Bucket> = input
            .projects
            .iter()
            .filter(|p| {
                Some(p.id.as_str()) != input.inbox_id
                    && !p.is_system
                    && (!input.filtering
                        || self
                            .tasks_by_project
                            .get(p.id.as_str())
                            .is_some_and(|t| !t.is_empty()))
            })
            .collect();
        if input.group == TimelineGroup::None {
            return self.project_rows(&projects);
        }
        let area_ids: HashSet<&str> = input.areas.iter().map(|a| a.id.as_str()).collect();
        let area_of = |p: &Bucket| p.area_id.clone().flatten();
        let loose: Vec<&'a Bucket> = projects
            .iter()
            .copied()
            .filter(|p| area_of(p).is_none_or(|a| !area_ids.contains(a.as_str())))
            .collect();
        let mut rows = self.project_rows(&loose);
        for area in input.areas {
            let own: Vec<&'a Bucket> = projects
                .iter()
                .copied()
                .filter(|p| area_of(p).as_deref() == Some(area.id.as_str()))
                .collect();
            if own.is_empty() {
                continue;
            }
            rows.push(TimelineRow::Area {
                key: area_row_key(&area.id),
                label: area.name.clone(),
            });
            rows.extend(self.project_rows(&own));
        }
        rows
    }

    fn project_rows(&mut self, list: &[&'a Bucket]) -> Vec<TimelineRow<'a>> {
        let mut rows = Vec::new();
        for &project in list {
            let has = self
                .tasks_by_project
                .get(project.id.as_str())
                .is_some_and(|t| !t.is_empty())
                || self
                    .sections_by_project
                    .get(project.id.as_str())
                    .is_some_and(|s| !s.is_empty());
            let row = self.project_row(project, 0, has);
            let expanded = matches!(row, TimelineRow::Project { expanded: true, .. });
            rows.push(row);
            if expanded {
                rows.extend(self.project_body(&project.id, 1, TimelineGroup::Section));
            }
        }
        rows
    }

    fn task_scope_rows(&mut self) -> Vec<TimelineRow<'a>> {
        let input = self.input;
        let all: Vec<&'a Task> = input.tasks.iter().map(|t| &**t).collect();
        match input.group {
            TimelineGroup::Assignee => return self.assignee_groups(&all, 0, ""),
            TimelineGroup::None => return self.task_rows(&all, 0, None, Order::Date),
            _ => {}
        }
        let mut order: Vec<&str> = input.inbox_id.into_iter().collect();
        order.extend(
            input
                .projects
                .iter()
                .map(|p| p.id.as_str())
                .filter(|id| Some(*id) != input.inbox_id),
        );
        // Unknown projects after, in first-seen order (as a JS Map's keys).
        for t in input.tasks {
            if !order.contains(&t.bucket_id.as_str()) {
                order.push(&t.bucket_id);
            }
        }
        let mut rows = Vec::new();
        for id in order {
            let Some(tasks) = self.tasks_by_project.get(id).cloned() else {
                continue;
            };
            if tasks.is_empty() {
                continue;
            }
            let own = self.task_rows(&tasks, 0, None, Order::Date);
            if own.is_empty() {
                continue;
            }
            let project = input.projects.iter().find(|p| p.id == id);
            let label = if Some(id) == input.inbox_id {
                "Inbox".to_string()
            } else {
                project.map_or_else(|| PRIVATE_PROJECT_LABEL.to_string(), |p| p.name.clone())
            };
            rows.push(TimelineRow::Group {
                key: format!("group:project:{id}"),
                label,
                color: project
                    .filter(|p| !p.is_system)
                    .and_then(|p| p.color.clone()),
                count: count_tasks(&own),
            });
            rows.extend(own);
        }
        rows
    }
}

fn locale_cmp(a: &str, b: &str) -> Ordering {
    a.to_lowercase()
        .cmp(&b.to_lowercase())
        .then_with(|| a.cmp(b))
}

fn count_tasks(rows: &[TimelineRow]) -> usize {
    rows.iter()
        .filter(|r| matches!(r, TimelineRow::Task { .. }))
        .count()
}

/// A project's own tasks, without the subtasks of its tasks.
fn top_level<'a>(tasks: &[&'a Task]) -> impl Iterator<Item = &'a Task> {
    let ids: HashSet<&str> = tasks.iter().map(|t| t.id.as_str()).collect();
    tasks
        .iter()
        .copied()
        .filter(|t| !parent_of(t).is_some_and(|p| ids.contains(p)))
        .collect::<Vec<_>>()
        .into_iter()
}

/// Done / all, each task once (Won't do sits out).
fn progress_of<'a>(tasks: impl Iterator<Item = &'a Task>) -> Progress {
    let mut p = Progress::default();
    for task in tasks {
        match task.category() {
            TaskStatusCategory::WontDo => {}
            TaskStatusCategory::Done => {
                p.done += 1;
                p.total += 1;
            }
            _ => p.total += 1,
        }
    }
    p
}

/// Every row a scope shows, in order, plus what the header and toolbar need.
pub fn build_timeline_rows<'a>(input: &TimelineRowsInput<'a>) -> TimelineRowsResult<'a> {
    let mut sessions_by_task: HashMap<&'a str, Vec<TaskSession>> = HashMap::new();
    for s in input.sessions {
        sessions_by_task
            .entry(&s.task_id)
            .or_default()
            .push(s.clone());
    }
    let mut section_by_id = HashMap::new();
    let mut sections_by_project: HashMap<&'a str, Vec<&'a Section>> = HashMap::new();
    for s in input.sections {
        section_by_id.insert(s.id.as_str(), s);
        sections_by_project
            .entry(&s.project_id)
            .or_default()
            .push(s);
    }
    for list in sections_by_project.values_mut() {
        list.sort_by(|a, b| {
            a.position
                .total_cmp(&b.position)
                .then(if a.created_at < b.created_at {
                    Ordering::Less
                } else {
                    Ordering::Greater
                })
        });
    }
    let mut tasks_by_project: HashMap<&'a str, Vec<&'a Task>> = HashMap::new();
    for t in input.tasks {
        tasks_by_project.entry(&t.bucket_id).or_default().push(t);
    }
    let mut all_by_project: HashMap<&'a str, Vec<&'a Task>> = HashMap::new();
    for t in input.all_tasks.unwrap_or(input.tasks) {
        if t.deleted_at.is_none() {
            all_by_project.entry(&t.bucket_id).or_default().push(t);
        }
    }
    let mut ctx = Ctx {
        input,
        sessions_by_task,
        section_by_id,
        sections_by_project,
        tasks_by_project,
        all_by_project,
        scope_ids: input.tasks.iter().map(|t| t.id.as_str()).collect(),
        points: HashMap::new(),
        extent: None,
        due_days: Vec::new(),
        has_marks: false,
    };
    let rows = match &input.scope {
        TimelineScope::Workspace => ctx.workspace_rows(),
        TimelineScope::Project(project_id) => {
            let mut rows = Vec::new();
            if let Some(p) = input.projects.iter().find(|p| &p.id == project_id) {
                rows.push(ctx.project_row(p, 0, false));
            }
            let group = match input.group {
                g @ (TimelineGroup::Assignee | TimelineGroup::None) => g,
                _ => TimelineGroup::Section,
            };
            let has_sections = ctx
                .sections_by_project
                .get(project_id.as_str())
                .is_some_and(|s| !s.is_empty());
            // Sections and people are headers at the project's level; bare tasks go a level in.
            let depth = match group {
                TimelineGroup::Assignee => 0,
                TimelineGroup::Section if has_sections => 0,
                _ => 1,
            };
            rows.extend(ctx.project_body(project_id, depth, group));
            rows
        }
        TimelineScope::Tasks => ctx.task_scope_rows(),
    };
    let mut undated = 0;
    for task in input.tasks {
        if !is_open_task(task) {
            continue;
        }
        let point = ctx.point_for(task);
        if let Some(p) = point.filter(|p| p.kind == PointKind::Due) {
            ctx.due_days.push(p.day);
        }
        if point.is_none() && !ctx.parent_in_scope(task) {
            undated += 1;
        }
    }
    TimelineRowsResult {
        rows,
        extent: ctx.extent,
        due_days: ctx.due_days,
        undated,
        has_marks: ctx.has_marks,
    }
}

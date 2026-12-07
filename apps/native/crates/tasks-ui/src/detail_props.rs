//! The detail pane's crumbs and property rows (`task-detail-header.tsx` :156-204,
//! `task-detail-properties.tsx` :166-248): each value leads with its icon (status glyph, assignee
//! avatar, priority and energy bars, the due calendar), tags are chips with a "+", and the quiet
//! "+ Scheduled · Reminder +3" line names what fits (`add-property-line.tsx` :98-123).

use moduo_contracts::model::Task;
use moduo_contracts::vocab::{EnergyLevel, PriorityLevel, TaskStatusCategory};
use moduo_tasks_core::sidebar::bucket_dot_color;
use moduo_tasks_store::store::Snapshot;
use moduo_tokens::Token;
use moduo_ui::gpui::{canvas, div, prelude::*, AnyElement, App, Context, Entity, Window};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::primitives::{
    AssigneeAvatar, AssigneeSize, AvatarHue, Breadcrumb, Crumb, DropdownMenu, EnergyIcon,
    MenuModel, PriorityIcon, PropertyAlign, PropertyRow, StatusGlyph, StatusIcon, TagAddButton,
    TagChip, TagChipSize, TextField,
};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

use super::{
    energy_word, labelled, level_word, picker, set_properties, value_text, TaskDetail,
    OPTIONAL_PROPERTIES,
};
use crate::date_pickers::{
    add_session_menu, due_menu, due_time_menu, estimate_menu, is_paused, reminder_label,
    reminder_menu, schedule_menu, session_menu,
};
use crate::edit::{OnEdit, TaskEdit};
use crate::pickers::{
    assignee_menu, energy_menu, priority_menu, project_menu, section_menu, shown_status,
    status_menu, tag_menu, team_menu,
};
use crate::rail::label_hue;
use crate::words::{due_label, format_short_date, handle_label, Clock};

fn status_glyph(c: TaskStatusCategory) -> StatusGlyph {
    match c {
        TaskStatusCategory::Backlog => StatusGlyph::Backlog,
        TaskStatusCategory::Todo => StatusGlyph::Todo,
        TaskStatusCategory::InProgress => StatusGlyph::InProgress,
        TaskStatusCategory::Done => StatusGlyph::Done,
        TaskStatusCategory::WontDo => StatusGlyph::WontDo,
    }
}

fn level_bars(p: Option<PriorityLevel>) -> u8 {
    match p {
        Some(PriorityLevel::High) => 3,
        Some(PriorityLevel::Medium) => 2,
        Some(PriorityLevel::Low) => 1,
        None => 0,
    }
}

fn energy_bars(e: EnergyLevel) -> u8 {
    match e {
        EnergyLevel::High => 3,
        EnergyLevel::Medium => 2,
        EnergyLevel::Low => 1,
    }
}

/// The assignee's avatar: their initials from the workspace's people (yours too, never "?" for
/// "You"); a member nobody knows shows "?", nobody the ring.
fn assignee_avatar(
    t: &Task,
    people: &std::collections::HashMap<String, String>,
    cx: &App,
) -> AnyElement {
    let mut a = AssigneeAvatar::new("detail-assignee-face").size(AssigneeSize::Icon);
    if let Some(uid) = t.assignee_id.as_deref() {
        a = match people.get(uid).filter(|n| !n.is_empty()) {
            Some(name) => a.person(uid.to_string(), name.clone(), None),
            None => a.unknown(),
        };
    }
    // `PropertyValue`'s icon slot (`size-icon-sm`, centred): a wider avatar overflows it evenly.
    labelled("detail-assignee-avatar", "Assignee avatar")
        .flex_none()
        .flex()
        .justify_center()
        .items_center()
        .w(theme::px(cx, Token::IconSm))
        .child(a)
        .into_any_element()
}

/// A value led by its icon, opening its menu when the person may edit.
fn picker_lead(
    id: &str,
    lead: Option<AnyElement>,
    label: String,
    shown: String,
    editable: bool,
    model: impl Fn() -> MenuModel + 'static,
    cx: &App,
) -> AnyElement {
    let value = value_text(id, label, lead, shown, cx);
    if !editable {
        return value;
    }
    DropdownMenu::new(format!("{id}-menu"), value, move |_, _| model()).into_any_element()
}

/// How many of the quiet names fit `width` (all of them while nothing is measured). An estimate,
/// not React's measurement: text-sm's advance rounded up so the count errs towards "+N", which
/// lands on React's count at the panel's width.
fn fitting(names: &[&str], width: f32, cx: &App) -> usize {
    if width <= 0.0 || !width.is_finite() {
        return names.len();
    }
    let w =
        |s: &str| text::advance_width(cx, Family::Sans, Token::TextSm, Token::FontWeightRegular, s);
    // Each name with its " · " before it (`px-1` round the dot), "+n" after its `ps-1.5`.
    let gap = f32::from(sp(1.));
    let widths: Vec<f32> = names
        .iter()
        .enumerate()
        .map(|(i, n)| w(n) + if i > 0 { w("·") + 2. * gap } else { 0. })
        .collect();
    let more = w(&format!("+{}", names.len())) + f32::from(sp(1.5));
    // The plus, its gap and the button's padding (`chrome`).
    let chrome = f32::from(theme_icon_sm(cx) + sp(2.) + sp(3.));
    names_that_fit(width - chrome, &widths, more)
}

/// `namesThatFit` (`detail-properties.ts`, MOD-114): whole names, then "+n", never fewer than one.
fn names_that_fit(room: f32, widths: &[f32], more: f32) -> usize {
    let total: f32 = widths.iter().sum();
    if room <= 0. || total <= room {
        return widths.len();
    }
    let mut used = 0.;
    for (i, w) in widths.iter().enumerate() {
        if used + w + more > room {
            return i.max(1);
        }
        used += w;
    }
    widths.len()
}

fn theme_icon_sm(cx: &App) -> moduo_ui::gpui::Pixels {
    theme::px(cx, Token::IconSm)
}

/// The host's Tracked row for a task (NT-56), when it has one to show.
pub type TimeSlot = std::rc::Rc<dyn Fn(&Task, &mut App) -> Option<AnyElement>>;

impl TaskDetail {
    /// Where the title row's asks go (Focus, full page, ⋯).
    pub fn on_header(
        &mut self,
        f: impl Fn(crate::detail_header::HeaderIntent, &mut moduo_ui::gpui::Window, &mut App) + 'static,
    ) {
        self.on_header = Some(std::rc::Rc::new(f));
    }

    /// The workspace's task key: the crumb line ends in the task's handle ("MOD-142").
    pub fn set_task_key(&mut self, key: Option<String>, cx: &mut Context<Self>) {
        if key != self.task_key {
            self.task_key = key;
            cx.notify();
        }
    }

    /// The host's Tracked row, drawn among the properties.
    pub fn set_time_slot(&mut self, slot: Option<TimeSlot>) {
        self.time_slot = slot;
    }

    /// The crumb line and the property block, for `panel`.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn top_parts(
        &mut self,
        t: &Task,
        on: &OnEdit,
        editable: bool,
        mut repeat: Option<AnyElement>,
        tag_field: Option<Entity<TextField>>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> (AnyElement, AnyElement) {
        let on = on.clone();
        // The label column narrows under a 320 px panel (`property-row.tsx` @max-panel-narrow).
        let narrow = {
            let w = self.add_line_w.get();
            w > 0.0 && w.is_finite() && w < 312.0
        };
        let snap = self.snapshot.clone();
        let task = t.clone();
        let menu = |f: fn(&Task, &Snapshot, &OnEdit) -> MenuModel| {
            let (t, s, on) = (task.clone(), snap.clone(), on.clone());
            move || f(&t, &s, &on)
        };
        let clock = self.clock.clone();
        let dmenu = |f: fn(&Task, &Clock, &OnEdit) -> MenuModel| {
            let (t, c, on) = (task.clone(), clock.clone(), on.clone());
            move || f(&t, &c, &on)
        };
        let s = &self.snapshot;
        let bucket = s
            .buckets
            .iter()
            .chain(s.archived_buckets.iter())
            .find(|b| b.id == t.bucket_id);
        let project = bucket.map_or_else(
            || "Private project".to_string(),
            |b| {
                if b.is_system {
                    "Inbox".to_string()
                } else {
                    b.name.clone()
                }
            },
        );
        let has_sections = s.sections.iter().any(|x| x.project_id == t.bucket_id);
        let section = t
            .section_id
            .clone()
            .flatten()
            .and_then(|id| {
                s.sections
                    .iter()
                    .find(|x| x.id == id)
                    .map(|x| x.name.clone())
            })
            .unwrap_or_else(|| "No section".into());
        let muted = theme::color(cx, Token::MutedForeground);
        let crumb = |id: &str,
                     aria: String,
                     shown: String,
                     dot: Option<AvatarHue>,
                     lead: Option<IconName>| {
            let mut c = Crumb::new(id.to_string(), shown).aria_label(aria);
            if let Some(h) = dot {
                c = c.dot(h);
            }
            if let Some(i) = lead {
                c = c.icon(i);
            }
            Breadcrumb::new(format!("{id}-crumb")).crumb(c)
        };
        let in_menu =
            |id: &str, el: Breadcrumb, editable: bool, model: Box<dyn Fn() -> MenuModel>| {
                if editable {
                    DropdownMenu::new(format!("{id}-menu"), el, move |_, _| model())
                        .into_any_element()
                } else {
                    el.into_any_element()
                }
            };
        let hue = bucket
            .filter(|b| !b.is_system)
            .map(|b| label_hue(bucket_dot_color(b.color.as_deref())));
        let inbox = bucket.is_some_and(|b| b.is_system);
        let parent = t
            .parent_id
            .as_deref()
            .and_then(|p| s.tasks.iter().find(|x| x.id == p));
        let mut crumbs = vec![in_menu(
            "detail-project",
            crumb(
                "detail-project",
                format!("Project: {project}"),
                project.clone(),
                hue,
                inbox.then_some(IconName::Inbox),
            ),
            editable,
            Box::new(menu(project_menu)),
        )];
        if has_sections && parent.is_none() {
            crumbs.push(in_menu(
                "detail-section",
                crumb(
                    "detail-section",
                    format!("Section: {section}"),
                    section,
                    None,
                    None,
                ),
                editable,
                Box::new(menu(section_menu)),
            ));
        }
        if let Some(parent) = parent {
            let title = if parent.title.is_empty() {
                "Untitled".to_string()
            } else {
                parent.title.clone()
            };
            crumbs.push(
                crumb(
                    "detail-parent",
                    format!("Parent: {title}"),
                    title,
                    None,
                    Some(IconName::CornerDownRight),
                )
                .into_any_element(),
            );
        }
        let handle = handle_label(self.task_key.as_deref(), t.number);
        let crumbs = crate::detail_header::crumb_line(crumbs, handle, cx);

        let (_, status_name) = shown_status(t, s);
        let assignee = match t.assignee_id.as_deref() {
            None => "Unassigned".to_string(),
            Some(a) if a == s.user_id => "You".to_string(),
            Some(_) => "A member".to_string(),
        };
        let mut rows: Vec<AnyElement> = vec![
            PropertyRow::new("Status")
                .narrow(narrow)
                .child(picker_lead(
                    "detail-status",
                    Some(
                        StatusIcon::new(status_glyph(t.category()))
                            .id("detail-status-icon")
                            .color(muted)
                            .into_any_element(),
                    ),
                    format!("Status: {status_name}"),
                    status_name.clone(),
                    editable,
                    menu(status_menu),
                    cx,
                ))
                .into_any_element(),
            PropertyRow::new("Assignee")
                .narrow(narrow)
                .child(picker_lead(
                    "detail-assignee",
                    Some(assignee_avatar(t, &self.people, cx)),
                    format!("Assignee: {assignee}"),
                    assignee.clone(),
                    editable,
                    menu(assignee_menu),
                    cx,
                ))
                .children((!s.teams.is_empty()).then(|| {
                    let team =
                        t.team_id.clone().flatten().and_then(|id| {
                            s.teams.iter().find(|x| x.id == id).map(|x| x.name.clone())
                        });
                    let label = team
                        .as_ref()
                        .map_or("Route to a team".to_string(), |n| format!("Team: {n}"));
                    picker(
                        "detail-team",
                        label,
                        team.unwrap_or_else(|| "Team".into()),
                        editable,
                        menu(team_menu),
                        cx,
                    )
                }))
                .into_any_element(),
            PropertyRow::new("Priority")
                .narrow(narrow)
                .child(picker_lead(
                    "detail-priority",
                    Some(
                        PriorityIcon::new(level_bars(t.priority))
                            .id("detail-priority-icon")
                            .color(muted)
                            .into_any_element(),
                    ),
                    format!("Priority: {}", level_word(t.priority)),
                    if t.priority.is_some() {
                        level_word(t.priority).to_string()
                    } else {
                        // `Set ${name.toLowerCase()}` (LevelValue).
                        "Set priority".into()
                    },
                    editable,
                    menu(|t, _, on| priority_menu(t, on)),
                    cx,
                ))
                .into_any_element(),
            {
                let due = due_label(t, &self.clock);
                let time = t.due_time.clone();
                PropertyRow::new("Due")
                    .narrow(narrow)
                    .child(picker_lead(
                        "detail-due",
                        Some(
                            labelled("detail-due-icon", "Due date")
                                .flex_none()
                                .child(
                                    Icon::new(IconName::CalendarDays)
                                        .size(IconSize::Sm)
                                        .color(muted),
                                )
                                .into_any_element(),
                        ),
                        format!("Due: {}", due.clone().unwrap_or_else(|| "none".into())),
                        due.clone().unwrap_or_else(|| "Set date".into()),
                        editable,
                        dmenu(due_menu),
                        cx,
                    ))
                    // `DueTimeValue`: none without a due date, nor read-only without a time.
                    .when(
                        t.due_date.is_some() && (editable || time.is_some()),
                        |row| {
                            // `ml-0` over the value's own `-ml-1.5`: the two values' pads meet.
                            row.child(div().ml(sp(1.5)).child(picker(
                                "detail-due-time",
                                format!(
                                    "Due time: {}",
                                    time.clone().unwrap_or_else(|| "none".into())
                                ),
                                time.clone().unwrap_or_else(|| "Add time".into()),
                                editable,
                                dmenu(due_time_menu),
                                cx,
                            )))
                        },
                    )
                    .into_any_element()
            },
        ];
        let set = set_properties(t, s);
        let sessions: Vec<_> = s
            .sessions
            .iter()
            .filter(|x| x.task_id == t.id)
            .cloned()
            .collect();
        if let Some(e) = t.energy_level {
            rows.push(
                PropertyRow::new("Energy")
                    .narrow(narrow)
                    .child(picker_lead(
                        "detail-energy",
                        Some(
                            EnergyIcon::new(energy_bars(e))
                                .id("detail-energy-icon")
                                .color(muted)
                                .into_any_element(),
                        ),
                        format!("Energy: {}", energy_word(e)),
                        energy_word(e).into(),
                        editable,
                        menu(|t, _, on| energy_menu(t, on)),
                        cx,
                    ))
                    .into_any_element(),
            );
        }
        if set.contains(&"scheduled") {
            let when = t
                .scheduled_at
                .as_deref()
                .map(|at| format_short_date(at, &self.clock));
            rows.push(
                PropertyRow::new("Scheduled")
                    .narrow(narrow)
                    .child(picker(
                        "detail-scheduled",
                        format!("Scheduled: {}", when.clone().unwrap_or_default()),
                        when.unwrap_or_default(),
                        editable,
                        dmenu(schedule_menu),
                        cx,
                    ))
                    .children(sessions.iter().map(|ss| {
                        let when = format_short_date(&ss.starts_at, &self.clock);
                        let value =
                            labelled(format!("session-{}", ss.id), format!("Session: {when}"))
                                .text_color(theme::color(cx, Token::Foreground))
                                .child(when);
                        if !editable {
                            return value.into_any_element();
                        }
                        let (ss2, on, ck) = (ss.clone(), on.clone(), self.clock.clone());
                        DropdownMenu::new(format!("session-{}-menu", ss.id), value, move |_, _| {
                            session_menu(&ss2, &ck, &on)
                        })
                        .into_any_element()
                    }))
                    .children(editable.then(|| {
                        let open = dmenu(add_session_menu);
                        DropdownMenu::new(
                            "add-session-menu",
                            labelled("add-session", "Add session")
                                .text_color(muted)
                                .child("+ Session"),
                            move |_, _| open(),
                        )
                        .into_any_element()
                    }))
                    .into_any_element(),
            );
        }
        if set.contains(&"estimate") {
            let shown = moduo_tasks_core::estimate_of(t)
                .map(|m| format!("~{}", crate::words::format_duration(m)))
                .unwrap_or_else(|| "Tracked".into());
            rows.push(
                PropertyRow::new("Estimate")
                    .narrow(narrow)
                    .child(picker(
                        "detail-estimate",
                        format!("Estimate: {shown}"),
                        shown,
                        editable,
                        dmenu(estimate_menu),
                        cx,
                    ))
                    .into_any_element(),
            );
        }
        // NT-56's Tracked row sits where React's Time field is (the Estimate row's place).
        rows.extend(self.time_slot.clone().and_then(|f| f(t, cx)).map(|el| {
            // A press in its fields stays theirs (the pane's own press would blur them).
            div()
                .w_full()
                .on_mouse_down(moduo_ui::gpui::MouseButton::Left, |_, _, cx| {
                    cx.stop_propagation()
                })
                .child(el)
                .into_any_element()
        }));
        if set.contains(&"reminder") {
            let mine: Vec<_> = s
                .reminders
                .iter()
                .filter(|r| r.task_id == t.id && r.user_id == s.user_id)
                .cloned()
                .collect();
            let first = mine.first().map(|r| {
                format!(
                    "{}{}",
                    reminder_label(r, &self.clock),
                    if is_paused(r) { " · paused" } else { "" }
                )
            });
            let (tt, cc, on2, mine2) = (t.clone(), self.clock.clone(), on.clone(), mine.clone());
            rows.push(
                PropertyRow::new("Reminder")
                    .narrow(narrow)
                    .child(picker(
                        "detail-reminder",
                        format!(
                            "Reminder: {}",
                            first.clone().unwrap_or_else(|| "add one".into())
                        ),
                        first.unwrap_or_else(|| "Add reminder".into()),
                        // Anyone who can see the task keeps their own reminders (D10-10).
                        true,
                        move || reminder_menu(&tt, &mine2, &cc, &on2),
                        cx,
                    ))
                    .into_any_element(),
            );
        }
        {
            if let (true, Some(r)) = (set.contains(&"repeat"), repeat.take()) {
                rows.push(
                    PropertyRow::new("Repeat")
                        .narrow(narrow)
                        .child(r)
                        .into_any_element(),
                );
            }
        }
        let tags: Vec<String> = s
            .tag_links
            .iter()
            .filter(|l| l.entity_type == "task" && l.entity_id == t.id)
            .filter_map(|l| {
                s.tags
                    .iter()
                    .find(|tg| tg.id == l.tag_id)
                    .map(|tg| tg.name.clone())
            })
            .collect();
        let tags_label = if tags.is_empty() {
            "Tags: none".to_string()
        } else {
            format!("Tags: {}", tags.join(", "))
        };
        let mut tag_rows: Vec<&moduo_contracts::model::Tag> = s
            .tag_links
            .iter()
            .filter(|l| l.entity_type == "task" && l.entity_id == t.id)
            .filter_map(|l| s.tags.iter().find(|tg| tg.id == l.tag_id))
            .collect();
        tag_rows.sort_by_key(|tg| tg.name.to_lowercase());
        let chips = tag_rows.iter().map(|tg| {
            let mut chip = TagChip::new(
                format!("detail-tag-{}", tg.id),
                tg.name.clone(),
                label_hue(bucket_dot_color(tg.color.as_deref())),
            )
            .size(TagChipSize::Md);
            if editable {
                let (on, id, tag_id) = (on.clone(), t.id.clone(), tg.id.clone());
                chip = chip.on_remove(move |w, cx| {
                    on(
                        TaskEdit::ToggleTag {
                            id: id.clone(),
                            tag_id: tag_id.clone(),
                        },
                        w,
                        cx,
                    )
                });
            }
            chip.into_any_element()
        });
        let add = (editable && !tags.is_empty()).then(|| {
            DropdownMenu::new(
                "detail-tag-add-menu",
                TagAddButton::new("detail-tag-add").size(TagChipSize::Md),
                {
                    let open = menu(tag_menu);
                    move |_, _| open()
                },
            )
        });
        // With tags: the chips and a "+" (MOD-158). Without: "+" opens the picker and the field
        // beside it takes a name (NT-21).
        let list = if tags.is_empty() {
            let plus = labelled("detail-tags", tags_label)
                .flex_none()
                .flex()
                .items_center()
                .min_h(theme::px(cx, Token::CtrlHSm))
                .child(Icon::new(IconName::Plus).size(IconSize::Sm).color(muted));
            let plus = if editable {
                let open = menu(tag_menu);
                DropdownMenu::new("detail-tags-menu", plus, move |_, _| open()).into_any_element()
            } else {
                plus.into_any_element()
            };
            // `PropertyValue`'s icon and text: the gap every value has (gap-2).
            div()
                .w_full()
                .flex()
                .items_center()
                .gap(sp(2.))
                .child(plus)
                .children(tag_field.map(|f| {
                    div()
                        .flex_1()
                        .on_mouse_down(moduo_ui::gpui::MouseButton::Left, |_, _, cx| {
                            cx.stop_propagation()
                        })
                        .child(f)
                }))
                .into_any_element()
        } else {
            labelled("detail-tags", tags_label)
                .flex()
                .flex_wrap()
                .items_center()
                .gap_x(sp(1.5))
                .gap_y(sp(1.))
                .min_h(theme::px(cx, Token::CtrlHSm))
                .children(chips)
                .children(add)
                .into_any_element()
        };
        rows.push(
            PropertyRow::new("Tags")
                .narrow(narrow)
                .align(PropertyAlign::Start)
                .child(list)
                .into_any_element(),
        );
        let quiet: Vec<&str> = OPTIONAL_PROPERTIES
            .iter()
            .filter(|(k, _)| !set.contains(k))
            .map(|(_, n)| *n)
            .collect();
        let add_line = (!quiet.is_empty()).then(|| {
            // Names while they fit the measured width, then "+N" (`add-property-line.tsx`); with no
            // width measured yet, all of them (as React treats "no room measured").
            let width = self.add_line_w.get();
            let shown = fitting(&quiet, width, cx);
            let rest = quiet.len() - shown;
            let subtle = theme::color(cx, Token::SubtleForeground);
            let measure = self.add_line_w.clone();
            let me = cx.entity().downgrade();
            let me2 = me.clone();
            // Picking a name opens its editor (the row shows once set).
            // React's names are one inline run, painted at fractional x. GPUI rounds each box's
            // size, so boxes in a flex row drift right; each name sits at its own exact offset
            // instead, which rounds once (absolute), and the run's width is the exact sum.
            // The shaped (kerned) widths Chromium lays out, not the sum of advances.
            let mut adv = |s: &str| {
                text::line_width(
                    window,
                    Family::Sans,
                    Token::TextSm,
                    Token::FontWeightRegular,
                    s,
                    cx,
                )
            };
            let widths: Vec<f32> = quiet.iter().take(shown).map(|n| adv(n)).collect();
            let dot_w = adv("·") + 2. * f32::from(sp(1.));
            let mut x = 0.;
            let mut names = div().relative().flex_none().overflow_hidden();
            let at = |x: f32| {
                div()
                    .absolute()
                    .top_0()
                    .bottom_0()
                    .left(moduo_ui::gpui::px(x))
                    .flex()
                    .items_center()
                    .whitespace_nowrap()
            };
            for (n, name) in quiet.iter().take(shown).enumerate() {
                if n > 0 {
                    names = names.child(at(x + f32::from(sp(1.))).child("·"));
                    x += dot_w;
                }
                let open: Option<Box<dyn Fn() -> MenuModel>> = match *name {
                    "Energy" => Some(Box::new(menu(|t, _, on| energy_menu(t, on)))),
                    "Scheduled" => Some(Box::new(dmenu(schedule_menu))),
                    "Estimate" => Some(Box::new(dmenu(estimate_menu))),
                    "Reminder" => {
                        let (tt, cc, on2) = (task.clone(), clock.clone(), on.clone());
                        Some(Box::new(move || reminder_menu(&tt, &[], &cc, &on2)))
                    }
                    _ => None,
                };
                let key = name.to_lowercase().replace(' ', "-");
                // A reminder is your own: anyone who can see the task may set one.
                let allowed = editable || *name == "Reminder";
                let w = widths[n];
                let slot = at(x).w(moduo_ui::gpui::px(w));
                names = match open.filter(|_| allowed) {
                    Some(open) => names.child(
                        slot.child(DropdownMenu::new(
                            format!("add-{key}-menu"),
                            labelled(format!("add-{key}"), format!("Add {name}"))
                                .w_full()
                                .child(name.to_string()),
                            move |_, _| open(),
                        )),
                    ),
                    None => names.child(slot.child(name.to_string())),
                };
                x += w;
            }
            // One TextSm line tall (Chromium floors the line to 1/64 px).
            let lh = f32::from(theme::px(cx, Token::TextSm))
                * text::companion_leading(Token::TextSm, theme::tokens(cx));
            let names = names
                .w(moduo_ui::gpui::px(x))
                .h(moduo_ui::gpui::px((lh * 64.).floor() / 64.));
            let more = (rest > 0).then(|| {
                // `tabular-nums`, Chromium's baseline.
                text::tabular(moduo_ui::findable(
                    div().id("detail-add-more").aria_label(format!("+{rest}")),
                ))
                .flex_none()
                .pl(sp(1.5))
                .on_click(move |_, _, cx| {
                    // Shows every name (the line's own menu in React).
                    me.update(cx, |d, cx| {
                        d.add_line_w.set(f32::INFINITY);
                        cx.notify();
                    })
                    .ok();
                })
                .child(text::Label::new(format!("+{rest}")))
            });
            let line = text::font(
                labelled(
                    "detail-add-property",
                    format!("Add property: {}", quiet.join(" · ")),
                ),
                Family::Sans,
                Token::TextSm,
                Token::FontWeightRegular,
                cx,
            )
            .relative()
            .flex()
            .items_center()
            .gap(sp(2.))
            .min_h(theme::px(cx, Token::CtrlHSm))
            .ml(-sp(1.))
            .px(sp(1.5))
            .py(sp(0.5))
            .text_color(subtle)
            .child(Icon::new(IconName::Plus).size(IconSize::Sm).color(subtle))
            .child(
                div()
                    .flex()
                    .min_w_0()
                    .items_center()
                    .child(names)
                    .children(more),
            );
            div().relative().flex().min_w_0().child(line).child(
                canvas(
                    move |bounds, _, cx| {
                        let w = f32::from(bounds.size.width);
                        let old = measure.get();
                        if old.is_finite() && (old - w).abs() > 0.5 {
                            measure.set(w);
                            if let Some(d) = me2.upgrade() {
                                d.update(cx, |_, cx| cx.notify());
                            }
                        }
                    },
                    |_, _, _, _| {},
                )
                .absolute()
                .inset_0()
                .size_full(),
            )
        });

        let props = div()
            .flex()
            .flex_col()
            .gap(sp(0.25))
            .children(rows)
            .children(add_line)
            .into_any_element();
        (crumbs, props)
    }
}

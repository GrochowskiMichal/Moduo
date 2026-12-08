//! A task row's words and marks (old `row.rs`; `task-row.tsx`, `task-meta.tsx`): its element id,
//! its status glyph's tone, and the quiet marks after the title in their fixed order. Read from
//! `RowFacts`, so the List's rows and the Board's cards say the same; the drawing draws them.
//!
//! The trap: the counts give way whole from their start when short of room (React's
//! `COUNTS_FROM_END`, MOD-138), so their order here is the order they read in.

use std::collections::HashSet;
use std::rc::Rc;

use moduo_tokens::Token;
use moduo_ui::icon::{icon, icon_in, IconSize};
use moduo_ui::primitives::{
    AssigneeAvatar, AssigneeSize, AvatarHue, PriorityIcon, Row, StatusIcon,
};
use moduo_ui::rune::{self, El, PointerPress, Tx};
use moduo_ui::text::{self, Family};
use moduo_ui::{sp, theme, IconName};

use crate::columns::RowColumns;
use crate::facts::{Glyph, RowFacts};
use crate::host::TasksHost;
use crate::list::{lo, lo_tx, named, status_glyph, xs, Picker};
use crate::ui::TasksUi;
use crate::words::DateKind;

/// The row's element id: `task-<id>`, its parts `task-<id>-title`, `task-<id>-glyph`.
pub fn row_id(task_id: &str) -> String {
    format!("task-{task_id}")
}

/// A category glyph's tone (`glyphTone`: Done's check the accent's, Backlog and Won't do the
/// quietest).
pub fn status_tone(glyph: Glyph) -> Token {
    match glyph {
        Glyph::Backlog | Glyph::WontDo => Token::SubtleForeground,
        Glyph::Todo | Glyph::InProgress => Token::MutedForeground,
        Glyph::Done => Token::Primary,
    }
}

/// One quiet mark after the title (`MetaCount`): its id, accessible name, icon and figures.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RowMark {
    pub id: String,
    pub label: String,
    pub icon: IconName,
    pub value: Option<String>,
}

fn plural(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

/// The marks after the title, in their fixed order: tags, files, comments, subtasks, Blocked,
/// Waiting, Repeats. (The agent's mark comes first and is the agent surface's.)
pub fn row_marks(f: &RowFacts) -> Vec<RowMark> {
    let id = row_id(&f.id);
    let mark = |part: &str, label: String, icon: IconName, value: Option<String>| RowMark {
        id: format!("{id}-{part}"),
        label,
        icon,
        value,
    };
    let mut marks = Vec::new();
    if !f.tags.is_empty() {
        let n = f.tags.len();
        let label = format!("{}: {}", plural(n, "tag", "tags"), f.tags.join(", "));
        marks.push(mark("tags", label, IconName::Tag, Some(n.to_string())));
    }
    if f.attachments > 0 {
        let n = f.attachments;
        let label = plural(n, "file", "files");
        marks.push(mark(
            "files",
            label,
            IconName::Paperclip,
            Some(n.to_string()),
        ));
    }
    if f.comments > 0 {
        let n = f.comments;
        let label = plural(n, "comment", "comments");
        marks.push(mark(
            "comments",
            label,
            IconName::MessageSquare,
            Some(n.to_string()),
        ));
    }
    if let Some((done, total)) = f.progress {
        marks.push(mark(
            "subtasks",
            format!("{done} of {total} subtasks done"),
            IconName::ListTree,
            Some(format!("{done}/{total}")),
        ));
    }
    if f.blocked {
        marks.push(mark(
            "blocked",
            "Blocked".into(),
            IconName::CircleDashed,
            None,
        ));
    }
    if f.waiting {
        marks.push(mark("waiting", "Waiting".into(), IconName::Hourglass, None));
    }
    if f.repeats {
        marks.push(mark("repeats", "Repeats".into(), IconName::Repeat, None));
    }
    marks
}

/// Where a row's open picker hangs from: the menu's anchor (`row-picker-anchor`), the due date's
/// popover (`row-due`).
pub const PICKER_ANCHOR: &str = "row-picker-anchor";
pub const DUE_ANCHOR: &str = "row-due";

/// What the List hands every row besides its facts (worked out once per view pass, so the
/// virtual rows read no state of their own).
#[derive(Clone, Default)]
pub struct RowCx {
    pub columns: RowColumns,
    /// The scope nests subtasks: every top-level row keeps the chevron's gutter.
    pub expand_slot: bool,
    /// The date column's width (its widest label plus the clock's room).
    pub date_px: f32,
    pub can_edit: bool,
    /// The cursor's and the multi-selection's rows.
    pub selected: Rc<HashSet<String>>,
    /// The picker open on a row.
    pub picker: Option<(Picker, String)>,
}

impl RowCx {
    /// The row context the List draws with now.
    pub fn of(t: &TasksUi) -> Self {
        let l = &t.list;
        let chars = l.date_chars();
        let ch = text::ch_px(Family::Sans, Token::TextXs);
        let mut selected: HashSet<String> = l.selected().into_iter().collect();
        selected.extend((*t.ctx.cursor).clone());
        RowCx {
            columns: l.columns(),
            expand_slot: l.expand_slot(),
            // The widest label plus the clock's room (`CELL_EXTRA_CH`), and the cell's px-1 twice.
            date_px: if chars > 0 {
                (chars + 3) as f32 * ch // design-literal: CELL_EXTRA_CH, the clock's room
            } else {
                0.0
            },
            can_edit: *t.ctx.can_edit,
            selected: Rc::new(selected),
            picker: l.picker().map(|(k, id)| (k, id.to_string())),
        }
    }

    /// What of this context one row draws from (its memo's version, `list::view`).
    pub fn version_of(&self, id: &str) -> (RowColumns, bool, u32, bool, bool, Option<Picker>) {
        (
            self.columns,
            self.expand_slot,
            self.date_px.to_bits(),
            self.can_edit,
            self.selected.contains(id),
            self.picker_on(id),
        )
    }

    fn picker_on(&self, id: &str) -> Option<Picker> {
        self.picker
            .as_ref()
            .filter(|(_, p)| p == id)
            .map(|(k, _)| *k)
    }
}

/// One quiet mark: an icon and, when it counts, its figures (`MetaCount`).
fn mark_el(m: &RowMark) -> El {
    named(m.id.clone(), m.label.clone())
        .gap(sp(0.5))
        .child(icon_in(m.icon, IconSize::Xs, Token::MutedForeground))
        .children(m.value.clone().map(|v| xs(v, Token::MutedForeground)))
}

/// The agent's mark and the counts after the title, in their fixed order. `give_way`: a row's
/// counts give way whole from their start when short of room; a card's keep their line.
pub fn details_view(f: &RowFacts, give_way: bool) -> Option<El> {
    let marks = row_marks(f);
    let agent = f
        .agent
        .as_ref()
        .map(|mark| crate::detail::row_agent_mark_view::<NoHost>(&f.id, mark, None));
    if marks.is_empty() && agent.is_none() {
        return None;
    }
    let id = row_id(&f.id);
    if !give_way {
        return Some(
            rune::row()
                .items_center()
                .gap(sp(2.5))
                .children(agent)
                .children(marks.iter().map(mark_el)),
        );
    }
    // Laid out from the end in a reversed, wrapping row one line high: what doesn't fit wraps
    // onto a hidden second line, so the counts give way whole from their start (MOD-138).
    let counts = (!marks.is_empty()).then(|| {
        rune::row()
            .key(format!("{id}-counts"))
            .dir(rune::Direction::Rtl)
            .flex_wrap()
            .items_center()
            .grow(1.0)
            .shrink()
            .min_w(0.0)
            .h(sp(5.))
            .clip_soft(0.0)
            // Rune's order is (row, column): `gap-2.5` between marks, a wrapped line well apart.
            .gaps(sp(4.), sp(2.5))
            .children(
                marks
                    .iter()
                    .rev()
                    .map(|m| mark_el(m).dir(rune::Direction::Ltr)),
            )
    });
    Some(
        rune::row()
            .grow(1.0)
            .min_w(if agent.is_some() { sp(3.) } else { 0.0 })
            .items_center()
            .gap(sp(2.5))
            .clip_soft(0.0)
            .children(agent)
            .children(counts),
    )
}

/// A host type for drawing helpers that attach no handler.
struct NoHost;
impl TasksHost for NoHost {
    fn tasks(&mut self) -> &mut TasksUi {
        unreachable!("drawing only")
    }
    fn run(&mut self, _: Vec<crate::TasksIntent>) {}
}

/// One task row (glyph, title, marks, the columns' cells), in the List's context now.
pub fn task_row_view<S: TasksHost>(t: &TasksUi, facts: &RowFacts, depth: usize) -> El {
    let cx = RowCx::of(t);
    let parent = t.list.items().iter().find_map(|i| match i {
        crate::layout::Item::Task {
            facts: f, parent, ..
        } if f.id == facts.id => *parent,
        _ => None,
    });
    let fixes = t
        .list
        .late_fixes(&facts.id, &t.ctx)
        .map(|fx| late_fixes_view::<S>(&facts.id, fx.break_down));
    task_row::<S>(facts, parent, &cx, fixes, depth)
}

/// A late row's fixes while selected (`LateFixes`): Move · Won't do · Break down, laid over the
/// row's quiet words on the row's own surface so nothing reflows. Move opens the List's
/// `late-move` menu anchored here.
pub fn late_fixes_view<S: TasksHost>(id: &str, break_down: bool) -> El {
    let fix = |key: &str, label: &str| {
        named(format!("task-{id}-{key}"), label)
            .px(sp(1.))
            .radius(theme::px(Token::RadiusSm))
            .child(xs(label, Token::MutedForeground))
    };
    let dot = || xs("·", Token::SubtleForeground);
    let mover = rune::row()
        .key(crate::list::LATE_MOVE_ANCHOR)
        .child(fix("move", "Move").on_press(|s: &mut S| s.tasks().list.menus.late_move.toggle()));
    let wont = {
        let id = id.to_string();
        fix("wontdo", "Won\u{2019}t do").on_press(lo::<S>(move |t| {
            if let Some(fx) = t.list.late_fixes(&id, &t.ctx) {
                t.out.push(crate::TasksIntent::Edit(fx.wont_do));
            }
        }))
    };
    let mut fixes = rune::row()
        .items_center()
        .gap(sp(0.5))
        .child(mover)
        .child(dot())
        .child(wont);
    if break_down {
        let id = id.to_string();
        fixes = fixes.child(dot()).child(
            fix("breakdown", "Break down")
                .on_press(lo::<S>(move |t| t.list.break_down(&id, &mut t.out))),
        );
    }
    // The row's surface under them: the card, then the selection's tint.
    rune::row().h_full().fill(theme::c(Token::Card)).child(
        rune::row()
            .items_center()
            .h_full()
            .pl(sp(2.))
            .fill(theme::c(Token::StateSelected))
            .child(fixes),
    )
}

/// One task row from its facts: `[expand gutter] glyph · title · source · project … agent and
/// counts ……… priority · date · avatar · Focus mark`. Presses select (⇧ a range, ⌘ one more), a
/// double press renames, a right press on the glyph opens Status, a press on the date the due
/// panel.
pub fn task_row<S: TasksHost>(
    f: &RowFacts,
    parent: Option<bool>,
    cx: &RowCx,
    fixes: Option<El>,
    depth: usize,
) -> El {
    let id = row_id(&f.id);
    let tid = f.id.clone();
    let picker = cx.picker_on(&f.id);
    let tone = status_tone(f.glyph);
    let mut lead = named(format!("{id}-glyph"), f.status_name.clone())
        .justify_center()
        .child(
            StatusIcon::new(status_glyph(f.glyph))
                .color(theme::c(tone))
                .build(),
        );
    if cx.can_edit {
        let tid = tid.clone();
        lead = lead.on_secondary_press(move |s: &mut S, _: PointerPress, tx: &mut Tx| {
            let tid = tid.clone();
            lo_tx::<S>(move |t| t.list.open_picker_on(Picker::Status, &tid, &t.ctx))(s, tx)
        });
    }
    if picker == Some(Picker::Status) {
        // The web anchors to the glyph's `size-icon` box, a step larger than the glyph.
        lead = rune::row()
            .key(PICKER_ANCHOR)
            .size(theme::px(Token::Icon), theme::px(Token::Icon))
            .items_center()
            .justify_center()
            .child(lead);
    }
    let mut row = Row::<S>::new(id.clone())
        .selected(cx.selected.contains(&f.id))
        .done(f.done)
        .quiet_title(f.blocked)
        .meta_gives_way(true)
        .lead(lead)
        .title(f.title.clone());
    if cx.expand_slot && depth == 0 {
        let mut slot = rune::row()
            .size(sp(4.), sp(4.))
            .items_center()
            .justify_center();
        if let Some(open) = parent {
            let label = if open {
                "Collapse subtasks"
            } else {
                "Expand subtasks"
            };
            let tid = tid.clone();
            let mut chevron = named(format!("{id}-expand"), label)
                .child(icon_in(
                    if open {
                        IconName::ChevronDown
                    } else {
                        IconName::ChevronRight
                    },
                    IconSize::Xs,
                    Token::MutedForeground,
                ))
                .on_press(lo::<S>(move |t| t.list.toggle_expand(&tid, &t.ctx)));
            if f.done {
                chevron = chevron.opacity(0.4); // design-literal: opacity-40, a closed parent's chevron
            }
            slot = slot.child(chevron);
        }
        row = row.before(slot);
    }
    if let Some(source) = &f.source {
        row = row.inline(
            named(format!("{id}-source"), source.clone())
                .child(xs(source.clone(), Token::MutedForeground)),
        );
    }
    if let Some(project) = &f.project {
        let mark = if f.inbox {
            icon_in(IconName::Inbox, IconSize::Xs, Token::MutedForeground)
        } else {
            rune::el()
                .size(sp(1.5), sp(1.5))
                .radius(theme::px(Token::RadiusFull))
                .fill(AvatarHue::Gray.color())
        };
        row = row.inline(
            rune::row().h(sp(5.)).items_center().child(
                named(format!("{id}-project"), format!("Project: {project}"))
                    .px(sp(1.))
                    .gap(sp(1.5))
                    .child(mark)
                    .child(xs(project.clone(), Token::MutedForeground)),
            ),
        );
    }
    let d = details_view(f, true);
    match fixes {
        Some(fx) => {
            let over = if d.is_some() {
                rune::row().pin(None, Some(0.0), Some(sp(2.5)), Some(0.0))
            } else {
                rune::row().pin(None, Some(0.0), Some(0.0), Some(0.0))
            };
            row = row.meta(
                rune::row()
                    .min_w(0.0)
                    .min_h(sp(5.))
                    .items_center()
                    .children(d)
                    .child(over.child(fx)),
            );
        }
        None => {
            if let Some(d) = d {
                row = row.meta(d);
            }
        }
    }
    let cols = &cx.columns;
    if cols.priority {
        let mut cell = rune::row().w(theme::px(Token::IconSm)).justify_center();
        if f.priority > 0 {
            cell = cell.child(
                PriorityIcon::new(f.priority)
                    .color(theme::c(Token::MutedForeground))
                    .build(),
            );
        }
        row = row.column(cell);
    }
    if cols.date {
        let cell = f.date.as_ref().map(|d| {
            let tone = if d.drifted {
                Token::Foreground
            } else {
                Token::MutedForeground
            };
            let mut c = named(format!("{id}-date"), d.description.clone()).gap(sp(1.));
            if d.kind == DateKind::Scheduled {
                c = c.child(icon_in(IconName::Clock, IconSize::Xs, tone));
            }
            c = c.child(
                xs(d.label.clone(), tone)
                    .key(format!("{}-when", f.id))
                    .label(d.label.clone()),
            );
            if cx.can_edit {
                let tid = tid.clone();
                c = c.on_press(lo::<S>(move |t| {
                    t.list.open_picker_on(Picker::Due, &tid, &t.ctx)
                }));
            }
            c
        });
        let mut column = rune::row()
            .min_w(cx.date_px)
            .px(sp(1.))
            .justify_end()
            .children(cell);
        if picker == Some(Picker::Due) {
            column = column.key(DUE_ANCHOR);
        }
        row = row.column(column);
    }
    if cols.assignee {
        let face = f.assignee.as_ref().map(|(uid, name)| {
            let label = if name.is_empty() {
                "Assignee".to_string()
            } else {
                format!("Assignee: {name}")
            };
            let avatar = AssigneeAvatar::new(format!("{id}-face")).size(AssigneeSize::Icon);
            let avatar = if name.is_empty() {
                avatar.unknown()
            } else {
                avatar.person(uid.clone(), name.clone(), None)
            };
            named(format!("{id}-assignee"), label).child(avatar.build())
        });
        row = row.column(
            rune::row()
                .size(theme::px(Token::Icon), theme::px(Token::Icon))
                .items_center()
                .justify_center()
                .children(face),
        );
    }
    if cols.queue {
        let mut cell = rune::row()
            .w(theme::px(Token::Icon))
            .items_center()
            .justify_center();
        // Queued or selected: always; otherwise while the row is hovered (`group-hover`, the
        // Row's hover group), which is paint only and never touches state.
        let shown = f.queued || cx.selected.contains(&f.id);
        if !f.done && (cx.can_edit || f.queued) {
            let label = match (cx.can_edit, f.queued) {
                (true, true) => "Remove from Focus",
                (true, false) => "Add to Focus",
                _ => "In your Focus",
            };
            // Mine: the accent's; offered: the muted tone at 40% (`text-muted-foreground/40`).
            let ink = if f.queued {
                theme::c(Token::Primary)
            } else {
                theme::c_alpha(Token::MutedForeground, 40.0)
            };
            let mut mark = named(format!("{id}-queue"), label)
                .size(theme::px(Token::IconSm), theme::px(Token::IconSm));
            let glyph = icon(IconName::ListChecks, IconSize::Sm, ink);
            mark = mark.child(if shown {
                glyph
            } else {
                glyph.group_opacity(0.0, 1.0) // design-literal: hidden until the row is hovered
            });
            if cx.can_edit {
                let tid = tid.clone();
                mark = mark.on_press(lo::<S>(move |t| {
                    t.out.push(crate::TasksIntent::ToggleQueue(tid.clone()))
                }));
            }
            cell = cell.child(mark);
        }
        row = row.column(cell);
    }
    // A picker a key opened (Project, Schedule), or the due panel on a dateless view, hangs from
    // the row's end.
    match picker {
        Some(Picker::Project | Picker::Schedule) => {
            row = row.column(rune::el().key(PICKER_ANCHOR).w(0.0).h_full());
        }
        Some(Picker::Due) if !cols.date => {
            row = row.column(rune::el().key(DUE_ANCHOR).w(0.0).h_full());
        }
        _ => {}
    }
    let (click, edit) = (tid.clone(), tid);
    let built = row
        .on_press(|_: &mut S| {})
        .on_double_press(lo::<S>(move |t| {
            t.list.start_edit(&edit, &t.ctx, &mut t.out)
        }))
        .build();
    built.on_press_tx(move |s: &mut S, tx: &mut Tx| {
        let m = tx.mods();
        let mods = moduo_tasks_core::selection::select_mods_of(m.shift, m.cmd, m.ctrl);
        let id = click.clone();
        lo_tx::<S>(move |t| t.list.click(&id, mods, &t.ctx, &mut t.out))(s, tx)
    })
}

/// The title's face in a row (`text-md`, snug), for the in-place editor to match.
pub fn title_size() -> Token {
    Token::TextMd
}

/// The list's quiet face (`text-xs`), muted.
pub fn quiet(words: impl Into<String>) -> El {
    xs(words, Token::MutedForeground)
}

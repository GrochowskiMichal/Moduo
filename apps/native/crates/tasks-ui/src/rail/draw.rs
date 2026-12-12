//! The rail's drawing (old `rail.rs` `rail_with`, `project_row`, `drift_mark`, `hairline_line`;
//! `rail_view.rs` `render`, `hairline`, `views`, `area_header`, `new_project_row`,
//! `name_field_row`, `archived`, `footer`). Views read [`RailState`] and the context; every
//! handler goes through the host.
//!
//! Element keys (the GPUI ids): `tasks-rail` (the scrolling rows), `rail-<place>` and
//! `rail-<project id>` (rows, from `NavRow`: `-row`, `-count`, `-add`, `-more`, `-ctx`),
//! `rail-<id>-drift`, `rail-hairline` and `rail-hairline-more`, `views` (the Views header),
//! `rail-area-<id>`, `rail-new-project`, `rail-new-project-row`, `rail-new-project-field`,
//! `rail-rename-<id>`, `archived-<id>` and `archived-<id>-restore`, `rail-archived`,
//! `rail-trash`.
//!
//! The rows share one pair of menu states ([`RailState::more`], [`RailState::context`]): a menu
//! lens is a plain `fn`, so it can't name a row. A press or focus inside a row claims the pair
//! for it ([`RailState::claim_menus`]); the other rows draw theirs closed.

use moduo_ui::icon::{icon_in, IconName, IconSize};
use moduo_ui::primitives::{
    nav_row_dot, Button, ButtonSize, ButtonVariant, ContextMenu, DropdownMenu, IconButton,
    IconButtonSize, MenuState, NavRow, NavSectionHeader, Overlays, SidebarFooter,
    SidebarFooterItem,
};
use moduo_ui::rune::{
    self, Drag, El, Key, KeyEvent, Phase, PointerButton, PointerEvent, ScrollSpec, TextEdit,
    Tracked, Tx,
};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::{theme, Token};

use super::menu_model::menu_model;
use super::menus::{area_menu, hairline_menu, project_menu};
use super::model::{count, icon_of, label_hue, RailArea, RailProject, RAIL_PLACES};
use super::{area_key, RailState, VIEWS_GROUP};
use crate::host::{on, on_tx, TasksHost};
use crate::saved_views::{saved_views_view, view_rows_view};
use crate::ui::TasksUi;

fn more_lens<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut s.tasks().rail.more
}

fn context_lens<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut s.tasks().rail.context
}

fn hairline_lens<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut s.tasks().rail.hairline
}

fn body_lens<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut s.tasks().rail.body_menu
}

/// The shared row menus as row `row` draws them: open only when it holds them.
pub(crate) fn row_menus<'a>(
    rail: &'a RailState,
    row: &str,
    closed: &'a MenuState,
) -> (&'a MenuState, &'a MenuState) {
    if rail.menu_row.as_deref() == Some(row) {
        (&rail.more, &rail.context)
    } else {
        (closed, closed)
    }
}

/// Wraps a row so a press (any button) or focus inside it claims the shared menus for `row`.
pub(crate) fn claims<S: TasksHost>(el: El, row: String) -> El {
    let focus_row = row.clone();
    el.on_any_press(
        move |s: &mut S, _: PointerButton, p: PointerEvent, _: &mut Tx| {
            if p.x >= 0.0 && p.y >= 0.0 && p.x <= p.w && p.y <= p.h {
                s.tasks().rail.claim_menus(&row);
            }
        },
    )
    .on_focus_within_change(move |s: &mut S, focused: bool, _: &mut Tx| {
        if focused {
            s.tasks().rail.claim_menus(&focus_row);
        }
    })
}

/// A menu's state and the lens that reaches it from the app state.
type MenuArg<'a, S> = (&'a MenuState, fn(&mut S) -> &mut MenuState);

/// `(more, context)` menu arguments for a row's `.menu(..)`.
fn shared<'a, S: TasksHost>(
    pair: (&'a MenuState, &'a MenuState),
) -> (MenuArg<'a, S>, MenuArg<'a, S>) {
    (
        (pair.0, more_lens::<S> as fn(&mut S) -> &mut MenuState),
        (pair.1, context_lens::<S> as fn(&mut S) -> &mut MenuState),
    )
}

/// The rail row (a place or a project id) a drag would drop on now: the List's task drag over a
/// drop row, or the rail's own project drag.
fn drop_row(t: &TasksUi) -> Option<&str> {
    // The List read untracked: only its drag (a `Tracked` of its own) counts for the rail.
    if let Some(d) = Tracked::untracked(&t.list).dragging() {
        if d.rail.is_some() {
            return t.rail.row_at(d.x, d.y);
        }
        return None;
    }
    let (x, y) = t.rail.drag_at?;
    t.rail.dragging.as_ref()?;
    t.rail
        .row_at(x, y)
        .filter(|r| t.rail.model.projects().any(|p| p.id == *r))
}

/// Records a row's box under its row id, for drops.
fn zone<S: TasksHost>(el: El, row: &str) -> El {
    let row = row.to_string();
    el.on_layout_tx(move |s: &mut S, r: [f32; 4], tx: &mut Tx| {
        crate::ui::write_if(
            &mut s.tasks().rail,
            |rail| !rail.rects.iter().any(|(id, b)| *id == row && *b == r),
            |rail| rail.record_rect(&row, r),
        );
        tx.live_only();
    })
}

/// The rail, whole: rows, views, tail and footer (old `rail_view.rs` `Render for RailView`).
pub fn rail_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    let rail = &t.rail;
    let model = &rail.model;
    let selection = t.ctx.selection.as_str();
    let target = drop_row(t).map(str::to_string);
    let closed = MenuState::default();
    let mut col = rune::col().w_full().gap(sp(0.25));
    for (place, label) in RAIL_PLACES {
        let mut row = NavRow::<S>::new(format!("rail-{place}"), label)
            .icon(icon_in(
                icon_of(place),
                IconSize::Md,
                Token::MutedForeground,
            ))
            .current(selection == place)
            .drop_target(target.as_deref() == Some(place))
            .on_select(on::<S>(move |t| t.rail.pick(place, &mut t.out)));
        let n = model.place_count(place);
        if n > 0 {
            row = row.count(count(n));
        }
        if place == "inbox" && model.inbox_drift > 0 {
            row = row.indicator(drift_mark("rail-inbox-drift"));
        }
        let el = row.build(ov);
        col = col.child(match place {
            "inbox" | "today" | "mine" => zone::<S>(el, place),
            _ => el,
        });
    }
    col = col.child(hairline_view::<S>(t, ov));
    let mut all = NavRow::<S>::new("rail-all", "All")
        .icon(icon_in(
            icon_of("all"),
            IconSize::Md,
            Token::MutedForeground,
        ))
        .current(selection == "all")
        .on_select(on::<S>(|t| t.rail.pick("all", &mut t.out)));
    if model.all_open > 0 {
        all = all.count(count(model.all_open));
    }
    col = col.child(all.build(ov));
    col = col.children(views_group_view::<S>(t, ov));
    let group = || rune::col().w_full().mt(sp(2.)).gap(sp(0.25));
    if !model.loose.is_empty() {
        col = col.child(
            group().children(
                model
                    .loose
                    .iter()
                    .map(|p| project_row_in::<S>(t, p, &closed, target.as_deref(), ov)),
            ),
        );
    }
    for a in &model.areas {
        let mut g = group().child(area_header_view::<S>(t, a, ov));
        if !rail.is_collapsed(&area_key(&a.id)) {
            for p in &a.projects {
                g = g.child(project_row_in::<S>(t, p, &closed, target.as_deref(), ov));
            }
        }
        col = col.child(g);
    }
    col = col.child(new_project_row_view::<S>(t));
    col = col.child(archived_view::<S>(t));
    let scroll = rune::col()
        .key("tasks-rail")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .scroll(ScrollSpec::default())
        .child(col);
    // A right press on the rail's empty space opens the Inbox's menu (old `rail-inbox-ctx`).
    let body = ContextMenu::new(
        "rail-inbox-ctx",
        scroll,
        menu_model::<S>(&project_menu(t, "inbox")),
        &rail.body_menu,
        body_lens::<S>,
    )
    .build(ov)
    .w_full()
    .min_h(0.0);
    rune::col()
        .key("rail")
        .w_full()
        .h_full()
        .min_h(0.0)
        .gap(sp(3.))
        .child(body)
        .child(footer_view::<S>(t))
}

/// The hairline and its ⋯ ([`hairline_menu`]): above it is yours, below it is shared.
pub fn hairline_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    let trigger = IconButton::new(IconName::Ellipsis, "Sidebar options")
        .key("rail-hairline-more")
        .size(IconButtonSize::Sm)
        .build();
    let menu = DropdownMenu::new(
        "rail-hairline-more",
        trigger,
        menu_model::<S>(&hairline_menu(t)),
        &t.rail.hairline,
        hairline_lens::<S>,
    )
    .build(ov);
    // The ⋯ shows on the hairline's hover, and while its menu is open or it has focus.
    let shown = t.rail.hairline.is_open();
    let more = rune::row()
        .pin(None, None, Some(sp(1.5)), None)
        .items_center()
        .h_full();
    let more = if shown {
        more.child(menu)
    } else {
        more.group_opacity(0.0, 1.0).child(menu)
    };
    rune::row()
        .key("rail-hairline")
        .label("Sidebar hairline")
        .hover_group()
        .w_full()
        .my(sp(1.))
        .h(sp(3.))
        .items_center()
        .px(sp(2.))
        .child(
            rune::el()
                .h(sp(0.25))
                .grow(1.0)
                .fill(theme::c(Token::Hairline)),
        )
        .child(more)
}

/// The Views group (TV-U8): no header until there's a view; its + opens a new one.
pub fn views_group_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> Option<El> {
    let v = &t.views;
    // The List read untracked: only its filters (a `Tracked` of its own) count for the rail.
    let filters = Tracked::untracked(&t.list).filters_json();
    if !v.has_views(&t.ctx) && !v.has_extras(&filters, &t.ctx) {
        return None;
    }
    let folded = t.rail.is_collapsed(VIEWS_GROUP);
    let header = NavSectionHeader::<S>::new("views", "Views")
        .collapsed(folded)
        .on_toggle(on::<S>(|t| t.rail.toggle(VIEWS_GROUP)))
        .on_add("New view", on::<S>(super::menus::new_view))
        .build(ov);
    let mut g = rune::col().w_full().mt(sp(2.)).gap(sp(0.25)).child(header);
    if !folded {
        g = g.child(view_rows_view::<S>(t, ov));
    }
    // The name field and Save changes sit outside the rows' gap.
    Some(
        rune::col()
            .w_full()
            .child(g)
            .child(saved_views_view::<S>(t)),
    )
}

fn project_row_in<S: TasksHost>(
    t: &TasksUi,
    p: &RailProject,
    closed: &MenuState,
    target: Option<&str>,
    ov: &mut Overlays,
) -> El {
    let renaming = t.rail.renaming.as_ref().filter(|r| r.id == p.id);
    if let Some(r) = renaming {
        return rename_row::<S>(&r.key(), &r.edit);
    }
    project_row::<S>(t, p, closed, target, ov)
}

/// One project row: dot, name, count, drift mark, ⋯ and + slots, its context menu, its drag.
pub fn project_row_view<S: TasksHost>(t: &TasksUi, p: &RailProject, ov: &mut Overlays) -> El {
    let closed = MenuState::default();
    project_row_in::<S>(t, p, &closed, drop_row(t), ov)
}

fn project_row<S: TasksHost>(
    t: &TasksUi,
    p: &RailProject,
    closed: &MenuState,
    target: Option<&str>,
    ov: &mut Overlays,
) -> El {
    let row_id = format!("rail-{}", p.id);
    let id = p.id.clone();
    let pick = id.clone();
    let mut row = NavRow::<S>::new(row_id.clone(), p.name.clone())
        .icon(nav_row_dot(label_hue(p.color)))
        .current(t.ctx.selection == p.id)
        .drop_target(target == Some(p.id.as_str()))
        .dragging(t.rail.dragging.as_deref() == Some(p.id.as_str()))
        .on_select(on::<S>(move |t| t.rail.pick(&pick, &mut t.out)));
    if p.open > 0 {
        row = row.count(count(p.open));
    }
    if p.drift > 0 {
        row = row.indicator(drift_mark(&format!("rail-{}-drift", p.id)));
    }
    if *t.ctx.can_edit {
        let add = id.clone();
        let (more, context) = shared::<S>(row_menus(&t.rail, &row_id, closed));
        row = row
            .on_add(
                format!("New task in {}", p.name),
                on::<S>(move |t| t.rail.new_task_in(&add, &t.ctx, &mut t.out)),
            )
            .menu(menu_model::<S>(&project_menu(t, &p.id)), more, context);
    }
    let mut el = zone::<S>(
        claims::<S>(rune::col().w_full().child(row.build(ov)), row_id),
        &p.id,
    );
    if *t.ctx.can_edit {
        el = el.on_drag(move |s: &mut S, d: &mut Drag, _: &mut Tx| {
            let p = d.window_point();
            let at = (p[0], p[1]);
            let id = id.clone();
            match d.phase {
                Phase::Down => {}
                Phase::Move => on::<S>(move |t| t.rail.drag_move(&id, at))(s),
                Phase::Up if d.cancelled() => on::<S>(|t| t.rail.cancel_drag())(s),
                Phase::Up => on::<S>(move |t| {
                    let over = t.rail.row_at(at.0, at.1).map(str::to_string);
                    t.rail.drop_project(over.as_deref(), &t.ctx, &mut t.out);
                })(s),
            }
        });
        el = el.claims_drag_axis(false);
    }
    el
}

fn drift_mark(key: &str) -> El {
    rune::row()
        .key(key.to_string())
        .label("Drifting tasks")
        .size(sp(4.), sp(4.))
        .items_center()
        .justify_center()
        .child(
            rune::el()
                .size(sp(1.5), sp(1.5))
                .radius(sp(0.75))
                .fill(theme::c(Token::MutedForeground)),
        )
}

/// The drift mark (`DriftMark`): a 6 px muted dot in a 16 px box, keyed `rail-<id>-drift`.
pub fn drift_mark_view<S: TasksHost>(_t: &TasksUi, id: &str) -> El {
    drift_mark(&format!("rail-{id}-drift"))
}

/// An area's header: count, fold, menu, or its rename field.
pub fn area_header_view<S: TasksHost>(t: &TasksUi, a: &RailArea, ov: &mut Overlays) -> El {
    let key = area_key(&a.id);
    if let Some(r) = t.rail.renaming.as_ref().filter(|r| r.id == key) {
        return rename_row::<S>(&r.key(), &r.edit);
    }
    let id = format!("rail-area-{}", a.id);
    let fold = key.clone();
    let mut header = NavSectionHeader::<S>::new(id.clone(), a.name.clone())
        .count(count(a.open))
        .collapsed(t.rail.is_collapsed(&key))
        .on_toggle(on::<S>(move |t| t.rail.toggle(&fold)));
    let menu = area_menu(t, &a.id);
    if !menu.items.is_empty() {
        let closed = MenuState::default();
        let (more, context) = shared::<S>(row_menus(&t.rail, &id, &closed));
        header = header.menu(menu_model::<S>(&menu), more, context);
    }
    claims::<S>(rune::col().w_full().child(header.build(ov)), id)
}

/// Where the rail's name fields write: the draft being renamed or created, else a spare.
fn rail_edit(t: &mut TasksUi) -> &mut TextEdit {
    let rail = &mut t.rail;
    if let Some(r) = rail.renaming.as_mut() {
        return &mut r.edit;
    }
    if let Some(c) = rail.creating.as_mut() {
        return &mut c.edit;
    }
    &mut rail.spare
}

/// A name field on the row's own type (`NameInput`): Enter or leaving it commits, Esc cancels.
fn name_input<S: TasksHost>(
    key: &str,
    edit: &TextEdit,
    placeholder: &str,
    weight: Token,
    commit: fn(&mut TasksUi),
    cancel: fn(&mut TasksUi),
) -> El {
    let fg = theme::c(Token::Foreground);
    // Leaving the field commits only a changed draft (`TextField`'s blur), else it stays open.
    let changed = |t: &mut TasksUi| match (&t.rail.renaming, &t.rail.creating) {
        (Some(r), _) => r.edit.text.trim() != r.was,
        (None, Some(c)) => !c.edit.text.trim().is_empty(),
        _ => false,
    };
    let (submit, esc) = (on::<S>(commit), on::<S>(cancel));
    let blur = on::<S>(move |t| {
        if changed(t) {
            commit(t);
        }
    });
    let mut input = rune::text_input(edit, text::font(Family::Display, Token::TextBase, weight))
        .key(key.to_string())
        .single_line()
        .grow(1.0)
        .min_w(0.0)
        .color(fg)
        // A still capture (the parity harness) hides the caret, as the web capture does.
        .caret(theme::caret(fg), theme::c(Token::TextSelection))
        .on_edit(rune::edit_access(|s: &mut S| rail_edit(s.tasks())))
        .on_submit(move |s: &mut S, _: &mut Tx| submit(s))
        .on_input_key(move |s: &mut S, ev: &KeyEvent, _: &mut Tx| {
            if ev.key != Key::Escape {
                return false;
            }
            esc(s);
            true
        })
        .on_focus_change(move |s: &mut S, focused: bool, _: &mut Tx| {
            if !focused {
                blur(s);
            }
        });
    input = focus_on_mount::<S>(input);
    if !placeholder.is_empty() {
        input = input
            .placeholder(placeholder, theme::c(Token::MutedForeground))
            .label(placeholder);
    }
    input
}

/// The field edge (`FIELD_EDGE`): ring-1 just outside the row's box, the row's radius. Typing
/// never wears the keyboard's 2 px ring (themes call 22).
fn ringed(row: El) -> El {
    moduo_ui::focus::within_edge(row)
}

/// A field that a handler without a `Tx` opened (a `+`, a press) takes the focus it asked for
/// once it is mounted.
pub(crate) fn focus_on_mount<S: TasksHost>(field: El) -> El {
    field.on_mount(|s: &mut S, tx: &mut Tx| {
        if let Some(key) = s.tasks().take_focus() {
            tx.focus(key, false);
        }
    })
}

/// A project or area renamed in place: the row's height, type and ring.
fn rename_row<S: TasksHost>(key: &str, edit: &TextEdit) -> El {
    let field = name_input::<S>(
        key,
        edit,
        "",
        Token::FontWeightMedium,
        |t| t.rail.commit_rename(&t.ctx, &mut t.out),
        |t| t.rail.cancel_rename(),
    );
    ringed(
        rune::row()
            .key(format!("{key}-row"))
            .w_full()
            .min_w(0.0)
            .h(theme::px(Token::RowH))
            .items_center()
            .pl(sp(2.))
            .pr(sp(1.5))
            .radius(theme::px(Token::RadiusMd))
            .child(field),
    )
}

/// "+ New project" at the rows' end (`NewProjectRow`, a quiet row, not a button), or the name
/// field in its place (`NavRowField`). Nothing without edit rights.
pub fn new_project_row_view<S: TasksHost>(t: &TasksUi) -> El {
    let plus = || {
        rune::row()
            .w(theme::px(Token::Icon))
            .items_center()
            .justify_center()
            .child(icon_in(
                IconName::Plus,
                IconSize::Sm,
                Token::MutedForeground,
            ))
    };
    let row = || {
        rune::row()
            .w_full()
            .mt(sp(1.))
            .min_w(0.0)
            .h(theme::px(Token::RowH))
            .items_center()
            .gap(sp(2.5))
            .pl(sp(2.))
            .pr(sp(1.5))
            .radius(theme::px(Token::RadiusMd))
    };
    if let Some(c) = &t.rail.creating {
        let field = name_input::<S>(
            c.key(),
            &c.edit,
            c.placeholder(),
            Token::FontWeightMedium,
            |t| t.rail.commit_new(&t.ctx, &mut t.out),
            |t| t.rail.cancel_new(),
        );
        return ringed(row().key("rail-new-project-row").child(plus()).child(field));
    }
    if !*t.ctx.can_edit {
        return rune::el();
    }
    moduo_ui::style::ring(
        row()
            .key("rail-new-project")
            .role("button")
            .label("New project")
            .focusable(true)
            .press_on_return()
            .hover_group()
            .hover_fill(theme::c(Token::StateHover))
            .on_press_tx(on_tx::<S>(|t| t.rail.start_new_project(&t.ctx, &mut t.out)))
            .child(plus())
            .child(
                rune::text("New project")
                    .font(text::font(
                        Family::Display,
                        Token::TextBase,
                        Token::FontWeightRegular,
                    ))
                    .color(theme::c(Token::MutedForeground))
                    .group_color(theme::c(Token::Foreground))
                    .truncate(),
            ),
    )
}

/// The archived projects with Unarchive, opened from the footer's Archived.
pub fn archived_view<S: TasksHost>(t: &TasksUi) -> El {
    if !t.rail.archived_open {
        return rune::el();
    }
    let list = &t.ctx.snapshot.archived_buckets;
    let mut col = rune::col().key("rail-archived-list").w_full().gap(sp(1.));
    if list.is_empty() {
        col = col.child(rune::row().px(sp(2.)).child(text::styled(
            "No archived projects",
            text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
            Token::MutedForeground,
        )));
    }
    for b in list.iter() {
        let id = b.id.clone();
        col = col.child(
            rune::row()
                .key(format!("archived-{}", b.id))
                .label(b.name.clone())
                .w_full()
                .items_center()
                .gap(sp(2.))
                .px(sp(2.))
                .child(
                    text::styled(
                        b.name.clone(),
                        text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
                        Token::Foreground,
                    )
                    .truncate()
                    .grow(1.0)
                    .min_w(0.0),
                )
                .child(
                    Button::new("Unarchive")
                        .key(format!("archived-{}-restore", b.id))
                        .variant(ButtonVariant::Outline)
                        .size(ButtonSize::Sm)
                        .disabled(!*t.ctx.can_edit)
                        .on_press(on::<S>(move |t| t.rail.unarchive(&id, &t.ctx, &mut t.out)))
                        .build(),
                ),
        );
    }
    col
}

/// Archived · Recently deleted, pinned under the rows (`SidebarFooter`, MOD-140).
pub fn footer_view<S: TasksHost>(t: &TasksUi) -> El {
    SidebarFooter::<S>::new(vec![
        SidebarFooterItem::new("rail-archived", IconName::Archive, "Archived")
            .active(t.rail.archived_open)
            .on_select(on::<S>(|t| t.rail.toggle_archived())),
        SidebarFooterItem::new("rail-trash", IconName::Trash2, "Recently deleted")
            .active(*t.ctx.selection == "trash")
            .on_select(on::<S>(|t| t.rail.pick("trash", &mut t.out))),
    ])
    .build()
}

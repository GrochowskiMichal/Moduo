//! The pane's frame (old `detail.rs` `Render for TaskDetail`, `panel`, `detail_header.rs`,
//! `detail_bulk.rs`, `detail_attachments.rs`, `agent_session.rs`): what it shows, the title row,
//! the crumb line, the title block and the layout of the parts the other drawing files make.

use moduo_ui::icon::{icon, icon_in, IconSize};
use moduo_ui::primitives::{
    Breadcrumb, ButtonVariant, CompleteToggle, Crumb, DetailTitle, DetailTitleSize, EmptyState,
    IconButton, IconButtonSize, Overlays, PropertyRow, Separator,
};
use moduo_ui::rune::{self, El, ScrollSpec};
use moduo_ui::text::{font, Family};
use moduo_ui::{sp, style, theme, IconName, Token};

use super::agent_session::{pane_agent_lines, row_agent_words};
use super::attachments::tiles;
use super::bulk::bulk_facts;
use super::draw_menu::detail_menu;
use super::header::{focus_label, handle_label, page_button, page_intent};
use super::{DetailMenu, DetailState, Shown};
use crate::host::{on, TasksHost};
use crate::intent::{HeaderIntent, TasksIntent};
use crate::ui::TasksUi;

fn txt(s: impl Into<String>, size: Token, weight: Token, color: Token) -> El {
    rune::text(s.into())
        .font(font(Family::Sans, size, weight))
        .color(theme::c(color))
}

/// Draws the right pane: bulk, task, project panel or the empty hint (old `detail.rs` `Render for TaskDetail`).
pub fn detail_view<S: TasksHost>(t: &TasksUi, o: &mut Overlays) -> El {
    let body = match t.detail.shown(&t.ctx) {
        Shown::Bulk => bulk_panel_view::<S>(t),
        Shown::Nothing if t.project.project_id.is_some() => {
            crate::project_panel::project_panel_view::<S>(t, o)
        }
        Shown::Nothing => empty_view::<S>(t),
        Shown::Task(_) if t.page.is_open() => crate::project_panel::project_panel_view::<S>(t, o),
        Shown::Task(_) => panel_view::<S>(t, false, o),
        Shown::Loading => rune::el(),
        Shown::Private => private_view::<S>(t),
    };
    rune::col()
        .key("detail")
        .w_full()
        .h_full()
        .min_h(0.0)
        .child(body.grow(1.0).min_h(0.0))
}

/// Draws "Select a task" and `DetailState::empty_hint` (old `detail.rs` `empty`).
pub fn empty_view<S: TasksHost>(t: &TasksUi) -> El {
    rune::col()
        .key("detail-empty")
        .label("Select a task")
        .w_full()
        .h_full()
        .items_center()
        .justify_center()
        .child(
            EmptyState::new("Select a task")
                .hint(DetailState::empty_hint(&t.ctx))
                .build(),
        )
}

/// Draws "Private item" with its lock (old `detail.rs` `private`).
pub fn private_view<S: TasksHost>(_t: &TasksUi) -> El {
    rune::col()
        .key("detail-private")
        .label("Private item")
        .w_full()
        .h_full()
        .items_center()
        .justify_center()
        .gap(sp(2.))
        .px(sp(2.))
        .child(icon_in(
            IconName::Lock,
            IconSize::Md,
            Token::MutedForeground,
        ))
        .child(txt(
            "Private item",
            Token::TextBase,
            Token::FontWeightRegular,
            Token::Foreground,
        ))
        .child(txt(
            "Ask someone in its project to share it with you.",
            Token::TextBase,
            Token::FontWeightRegular,
            Token::MutedForeground,
        ))
}

/// The done or won't-do line (`detail-done`, `detail-wontdo`).
fn state_line(line: &str) -> El {
    let (id, glyph) = if line.starts_with("Done") {
        ("detail-done", IconName::Check)
    } else {
        ("detail-wontdo", IconName::Ban)
    };
    rune::row()
        .key(id)
        .label(line.to_string())
        .items_center()
        .gap(sp(2.))
        .radius(theme::px(Token::RadiusMd))
        .fill(theme::c(Token::Muted))
        .px(sp(2.))
        .py(sp(1.5))
        .child(icon_in(glyph, IconSize::Sm, Token::MutedForeground))
        .child(
            txt(
                line,
                Token::TextBase,
                Token::FontWeightRegular,
                Token::MutedForeground,
            )
            .grow(1.0)
            .shrink()
            .min_w(0.0),
        )
}

/// Draws the task: title row, crumbs, title block, files, props, collections, feed, composer; `page` lays it out as the full page (old `detail.rs` `panel`).
pub fn panel_view<S: TasksHost>(t: &TasksUi, page: bool, o: &mut Overlays) -> El {
    let Some(top) = t.detail.top(&t.ctx) else {
        return rune::el();
    };
    let editable = *t.ctx.can_edit;
    // `mt-1`; the pane's lead title sits a point lower against it (see below).
    let toggle = rune::row().mt(if page { sp(1.) } else { sp(1.25) }).child(
        CompleteToggle::new("detail-complete", top.done)
            .disabled(!editable)
            .on_toggle(on::<S>(|t| t.detail.toggle_done(&t.ctx, &mut t.out)))
            .build(),
    );
    let title = rune::row().items_start().gap(sp(2.)).child(toggle).child(
        rune::row()
            .key("detail-title")
            .label(top.title.clone())
            .grow(1.0)
            .shrink()
            .min_w(0.0)
            .child(
                DetailTitle::new(top.title.clone())
                    .size(if page {
                        DetailTitleSize::Page
                    } else {
                        DetailTitleSize::Lead
                    })
                    .build()
                    .grow(1.0)
                    .shrink()
                    .min_w(0.0),
            ),
    );
    // The lead title's box runs 3 pt taller than the web's one-row field and sits 1 pt high.
    let title = if page {
        title
    } else {
        title.mt(sp(0.25)).mb(-sp(0.75))
    };
    // `pl-4`, and the description's `-my-1` against its soft surface's padding.
    let desc = rune::col()
        .pl(sp(4.))
        .w_full()
        .my(-sp(1.))
        .child(super::description_view::<S>(t, page));
    // No files, no block: an empty child would still take the stack's gap.
    let has_files = matches!(
        (&t.detail.attachments, &t.detail.task_id),
        (Some((id, f)), Some(open)) if id == open && !f.is_empty()
    );
    let files = has_files.then(|| attachments_view::<S>(t));
    let state = top.state_line.as_deref().map(state_line);
    let props = props_block::<S>(t, o);
    let collections = rune::col()
        .gap(sp(3.))
        .child(super::subtasks_view::<S>(t, o))
        .child(super::relations_view::<S>(t));
    let feed = super::feed_view::<S>(t, o);
    let crumbs = crumb_line_view::<S>(t, o);
    if page {
        let content = rune::col()
            .key("detail-panel-content")
            .w_full()
            .gap(sp(5.))
            .px(sp(1.))
            .pt(sp(3.))
            .pb(sp(6.))
            .child(rune::col().gap(sp(1.5)).child(title).child(desc))
            .children(files)
            .child(rune::col().gap(sp(3.)).children(state).child(props))
            .child(collections)
            .child(Separator::horizontal().build())
            .child(feed)
            .child(composer_slot::<S>(t));
        return rune::col()
            .key("detail-page-body")
            .w_full()
            .h_full()
            .min_h(0.0)
            .child(crumbs)
            .child(scroll(content));
    }
    let content = rune::col()
        .key("detail-panel-content")
        .w_full()
        .gap(sp(4.))
        .px(sp(1.))
        .pt(sp(1.875))
        .pb(sp(4.))
        .child(rune::col().gap(sp(1.5)).child(title).child(desc))
        .children(files)
        .child(rune::col().gap(sp(3.)).children(state).child(props))
        .child(collections)
        .child(Separator::horizontal().build())
        .child(feed);
    rune::col()
        .key("detail-pane")
        .w_full()
        .h_full()
        .min_h(0.0)
        .gap(sp(2.))
        .children(agent_session_some::<S>(t))
        .child(title_row_view::<S>(t, o))
        .child(
            rune::col()
                .w_full()
                .grow(1.0)
                .min_h(0.0)
                .px(sp(1.))
                .child(crumbs)
                .child(scroll(content)),
        )
        .child(
            rune::col()
                .px(sp(2.))
                .mt(-sp(1.))
                .child(composer_slot::<S>(t)),
        )
}

fn scroll(content: El) -> El {
    rune::col()
        .key("detail-panel")
        .label("Task details")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .scroll(ScrollSpec {
            stick_bottom: false,
        })
        .child(content)
}

fn composer_slot<S: TasksHost>(t: &TasksUi) -> El {
    if *t.ctx.can_edit {
        super::composer_view::<S>(t)
    } else {
        rune::el()
    }
}

fn props_block<S: TasksHost>(t: &TasksUi, o: &mut Overlays) -> El {
    rune::col().child(super::props_view::<S>(t, o))
}

/// Draws "Details ▾" and the task's actions (old `detail_header.rs` `title_row`).
pub fn title_row_view<S: TasksHost>(t: &TasksUi, o: &mut Overlays) -> El {
    let view = rune::row()
        .key("detail-panel-view")
        .label("Panel view: Details")
        .items_center()
        .gap(sp(1.))
        .h(theme::px(Token::RowHSm))
        .px(sp(2.))
        .radius(theme::px(Token::RadiusMd))
        .child(
            rune::text("Details")
                .font(font(
                    Family::Display,
                    Token::TextBase,
                    Token::FontWeightMedium,
                ))
                .color(theme::c(Token::Foreground)),
        )
        .child(icon(
            IconName::ChevronDown,
            IconSize::Sm,
            theme::c(Token::MutedForeground),
        ));
    let view = style::state_layer(view, style::Tone::Quiet, false);
    let view = detail_menu::<S>(t, Some(DetailMenu::PanelView), "detail-panel-view", view, o);
    rune::row()
        .key("detail-title-row")
        .items_center()
        .gap(sp(1.))
        .min_h(theme::px(Token::RowH))
        .child(view)
        .child(rune::el().grow(1.0))
        .child(task_actions::<S>(t, false, o))
}

/// The task's own actions: Add to Focus, ⤢ (the pane) or ⤡ (the full page), ⋯.
fn task_actions<S: TasksHost>(t: &TasksUi, page: bool, o: &mut Overlays) -> El {
    let Some(id) = t.detail.task_id.clone() else {
        return rune::el();
    };
    let queued = t.detail.top(&t.ctx).is_some_and(|f| f.queued);
    let mut row = rune::row().items_center().gap(sp(1.));
    if *t.ctx.can_edit {
        let intent = HeaderIntent::ToggleFocus {
            id: id.clone(),
            queued,
        };
        row = row.child(
            IconButton::new(IconName::ListChecks, focus_label(queued))
                .key("detail-focus")
                .size(IconButtonSize::Sm)
                .variant(if queued {
                    ButtonVariant::Secondary
                } else {
                    ButtonVariant::Ghost
                })
                .pressed(queued)
                .on_press(on::<S>(move |t| {
                    t.detail.header(intent.clone(), &t.ctx, &mut t.out)
                }))
                .build(),
        );
    }
    let (key, label) = page_button(page);
    let intent = page_intent(&id, page);
    row = row.child(
        IconButton::new(
            if page {
                IconName::Minimize2
            } else {
                IconName::Maximize2
            },
            label,
        )
        .key(key)
        .size(IconButtonSize::Sm)
        .on_press(on::<S>(move |t| {
            t.detail.header(intent.clone(), &t.ctx, &mut t.out)
        }))
        .build(),
    );
    let more = IconButton::new(IconName::Ellipsis, "More actions")
        .key("detail-more")
        .size(IconButtonSize::Sm)
        .variant(ButtonVariant::Ghost)
        .build();
    row.child(detail_menu::<S>(
        t,
        Some(DetailMenu::More),
        "detail-more",
        more,
        o,
    ))
}

/// Draws the full page's header end: Focus, ⤡, ⋯ (old `detail.rs` `page_actions`, `detail_header.rs` `task_actions`).
pub fn page_actions_view<S: TasksHost>(t: &TasksUi, o: &mut Overlays) -> El {
    task_actions::<S>(t, true, o)
}

/// Draws the crumbs and the handle (old `detail_header.rs` `crumb_line`).
pub fn crumb_line_view<S: TasksHost>(t: &TasksUi, o: &mut Overlays) -> El {
    let Some(top) = t.detail.top(&t.ctx) else {
        return rune::el();
    };
    let mut nav = rune::row()
        .grow(1.0)
        .shrink()
        .min_w(0.0)
        .items_center()
        .gap(sp(0.5));
    for (i, c) in top.crumbs.iter().enumerate() {
        if i > 0 {
            nav = nav.child(icon(
                IconName::ChevronRight,
                IconSize::Xs,
                theme::c_alpha(Token::MutedForeground, 60.0),
            ));
        }
        let mut crumb = Crumb::<S>::new(c.id, c.shown.clone()).aria_label(c.label.clone());
        if let Some(h) = c.hue {
            crumb = crumb.dot(crate::trash::hue(h));
        }
        if c.inbox {
            crumb = crumb.icon(IconName::Inbox);
        }
        if c.parent {
            crumb = crumb.icon(IconName::CornerDownRight);
        }
        let el = Breadcrumb::new(format!("{}-crumb", c.id))
            .crumb(crumb)
            .build();
        nav = nav.child(detail_menu::<S>(t, c.menu.clone(), c.id, el, o));
    }
    let handle = top.handle.map(|h| {
        let copy = h.clone();
        let el = rune::row()
            .key("detail-handle")
            .label(handle_label(&h))
            .items_center()
            .min_h(theme::px(Token::CtrlHSm))
            .px(sp(1.5))
            .radius(theme::px(Token::RadiusMd))
            .child(
                rune::text(h)
                    .font(
                        font(Family::Sans, Token::TextXs, Token::FontWeightRegular)
                            .features("'tnum' 1"),
                    )
                    .color(theme::c(Token::SubtleForeground)),
            )
            .on_press(on::<S>(move |t| {
                t.out.push(TasksIntent::Copy(copy.clone()))
            }));
        style::state_layer(el, style::Tone::Quiet, false)
    });
    rune::row()
        .key("detail-crumbs")
        .items_center()
        .gap(sp(1.))
        .min_h(theme::px(Token::CtrlH))
        .ml(-sp(1.5))
        .child(nav)
        .children(handle)
}

/// Draws `attachments::tiles` and the + tile (old `detail_attachments.rs` `strip`).
pub fn attachments_view<S: TasksHost>(t: &TasksUi) -> El {
    let files = match (&t.detail.attachments, &t.detail.task_id) {
        (Some((id, f)), Some(open)) if id == open && !f.is_empty() => tiles(f),
        _ => return rune::el(),
    };
    let tile = |id: String, label: String| {
        rune::row()
            .key(id)
            .label(label)
            .radius(theme::px(Token::RadiusMd))
            .clip_soft(0.0)
            .box_shadow(style::inset_ring(theme::c(Token::Hairline)))
    };
    let mut list = rune::row().flex_wrap().gap(sp(1.5));
    for f in files {
        let el = if f.picture {
            tile(f.id, f.label)
                .h(sp(11.))
                .w(sp(16.))
                .fill(theme::c(Token::Muted))
                .items_center()
                .justify_center()
                .child(icon_in(f.icon, IconSize::Sm, Token::MutedForeground))
        } else {
            tile(f.id, f.label)
                .h(sp(11.))
                .min_w(sp(24.))
                .max_w(sp(48.))
                .items_center()
                .gap(sp(2.))
                .px(sp(2.5))
                .hover_fill(theme::c(Token::StateHover))
                .child(icon_in(f.icon, IconSize::Sm, Token::MutedForeground))
                .child(
                    rune::col()
                        .min_w(0.0)
                        .shrink()
                        .child(
                            txt(
                                f.name,
                                Token::TextXs,
                                Token::FontWeightRegular,
                                Token::Foreground,
                            )
                            .truncate(),
                        )
                        .child(
                            txt(
                                f.size,
                                Token::Text2xs,
                                Token::FontWeightRegular,
                                Token::MutedForeground,
                            )
                            .truncate(),
                        ),
                )
        };
        list = list.child(el);
    }
    if *t.ctx.can_edit {
        list = list.child(
            tile("detail-attachments-add".into(), "Add files".into())
                .w(sp(11.))
                .h(sp(11.))
                .items_center()
                .justify_center()
                .hover_fill(theme::c(Token::StateHover))
                .child(icon_in(
                    IconName::Plus,
                    IconSize::Sm,
                    Token::MutedForeground,
                )),
        );
    }
    rune::col()
        .key("detail-attachments")
        .label("Attachments")
        .gap(sp(1.5))
        .child(list)
}

/// Draws `bulk::bulk_facts` (old `detail_bulk.rs` `bulk_panel`).
pub fn bulk_panel_view<S: TasksHost>(t: &TasksUi) -> El {
    let f = bulk_facts(&t.detail.selection, &t.ctx);
    let body = |s: String, c: Token| txt(s, Token::TextBase, Token::FontWeightRegular, c);
    let mut props = rune::col();
    for (id, name, value) in &f.values {
        props = props.child(
            PropertyRow::new(*name)
                .child(
                    body(value.clone(), Token::Foreground)
                        .key(*id)
                        .label(format!("{name}: {value}")),
                )
                .build(),
        );
    }
    rune::col()
        .key("bulk-panel")
        .label("Selected tasks")
        .gap(sp(4.))
        .padding(sp(4.))
        .child(
            rune::row()
                .key("bulk-title")
                .label(f.title.clone())
                .child(DetailTitle::new(f.title.clone()).build()),
        )
        .child(
            rune::col()
                .gap(sp(1.))
                .children(f.names.into_iter().map(|n| body(n, Token::Foreground)))
                .children(f.more.map(|m| body(m, Token::MutedForeground))),
        )
        .child(props)
}

/// The agent lines, only when there are some (an empty child would still take the pane's gap).
fn agent_session_some<S: TasksHost>(t: &TasksUi) -> Option<El> {
    (!pane_agent_lines(&t.ctx).is_empty()).then(|| agent_session_view::<S>(t))
}

/// Draws `agent_session::pane_agent_lines` above the pane (old `agent_session.rs` `agent_session_lines`, app `tasks_open.rs` `agent_panel`).
pub fn agent_session_view<S: TasksHost>(t: &TasksUi) -> El {
    let lines = pane_agent_lines(&t.ctx);
    if lines.is_empty() {
        return rune::el();
    }
    let base = |s: String, c: Token| txt(s, Token::TextBase, Token::FontWeightRegular, c);
    rune::col()
        .key("agent-sessions")
        .gap(sp(1.))
        .pl(sp(6.))
        .children(lines.into_iter().map(|l| {
            rune::row()
                .key(l.id)
                .label(l.label)
                .flex_wrap()
                .items_center()
                .gap(sp(2.))
                .child(base(
                    l.chip,
                    if l.loud {
                        Token::Foreground
                    } else {
                        Token::MutedForeground
                    },
                ))
                .child(base(l.sentence, Token::Foreground).wrap())
                .children(l.links.into_iter().map(|w| base(w, Token::MutedForeground)))
        }))
}

/// Draws a row's agent mark (old `agent_session.rs` `row_agent_mark`; the List's rows call it):
/// the dot, and the words that fit a title cell `cell_rem` wide (None unmeasured). Unmeasured, the
/// words sit in a one-line wrapping row: what doesn't fit wraps out of sight whole ("· working",
/// then the agent), never a sliver of a word, as React's container queries drop them.
pub fn row_agent_mark_view<S: TasksHost>(id: &str, mark: &str, cell_rem: Option<f32>) -> El {
    let (words, loud) = row_agent_words(mark, cell_rem);
    let tone = if loud {
        Token::Foreground
    } else {
        Token::MutedForeground
    };
    let style = font(Family::Sans, Token::TextXs, Token::FontWeightRegular);
    let line = theme::px(Token::TextXs)
        * moduo_ui::text::companion_leading(Token::TextXs, &theme::tokens());
    let dot = rune::row().h(line).items_center().child(
        rune::el()
            .w(sp(1.5))
            .h(sp(1.5))
            .radius(sp(0.75))
            .fill(theme::c(tone)),
    );
    let mut el = rune::row()
        .key(format!("row-agent-{id}"))
        .label(mark.to_string())
        // React's `min-w-3 grow basis-0`: the title takes the room first, the mark keeps its dot
        // and its gap, its words give way before the title does.
        .min_w(sp(3.))
        .h(line)
        .grow(1.0)
        .clip_soft(0.0)
        .flex_wrap()
        .items_center()
        .child(dot);
    // Each part leads with its own gap, so a part that wraps away takes its gap along.
    let mut parts = words.splitn(2, " · ");
    if let Some(who) = parts.next().filter(|w| !w.is_empty()) {
        el = el.child(
            rune::text(who.to_string())
                .font(style)
                .color(theme::c(tone))
                .pl(sp(1.5)),
        );
    }
    if let Some(state) = parts.next() {
        el = el.child(
            rune::text(format!(" · {state}"))
                .font(style)
                .color(theme::c(tone)),
        );
    }
    el
}

//! The property rows, the tags and the quiet "Add property" line (old `detail_props.rs`
//! `top_parts`), drawn from `TopFacts`.

use moduo_ui::icon::{icon_in, IconSize};
use moduo_ui::primitives::{
    AssigneeAvatar, AssigneeSize, EnergyIcon, Overlays, PriorityIcon, PropertyAlign, PropertyRow,
    StatusIcon, TagAddButton, TagChip, TagChipSize,
};
use moduo_ui::rune::{self, El};
use moduo_ui::text::{ch_px, font, Family};
use moduo_ui::{sp, theme, IconName, Token};

use super::draw_menu::{detail_menu, glyph_of, lead_icon, value_pill, TextBox};
use super::props::{names_that_fit, quiet_id, quiet_menu, Lead, TopFacts, Value};
use super::subtasks::TAG_KEY;
use super::DetailMenu;
use crate::host::{on, TasksHost};
use crate::ui::TasksUi;

/// A panel narrower than this draws the label column narrow (`@max-panel-narrow`, 320 px less
/// the pane's inset).
const NARROW_BELOW: f32 = 312.0; // design-literal: React's container query, in px

fn lead_el(id: &str, lead: &Lead) -> El {
    let muted = theme::c(Token::MutedForeground);
    match lead {
        Lead::Status(g) => StatusIcon::new(glyph_of(*g))
            .key(format!("{id}-icon"))
            .color(muted)
            .build(),
        Lead::Priority(n) => PriorityIcon::new(*n)
            .key(format!("{id}-icon"))
            .color(muted)
            .build(),
        Lead::Energy(n) => EnergyIcon::new(*n)
            .key(format!("{id}-icon"))
            .color(muted)
            .build(),
        Lead::Calendar => lead_icon("detail-due-icon", "Due date", IconName::CalendarDays),
        Lead::CalendarClock => lead_icon(
            "detail-scheduled-icon",
            "Scheduled",
            IconName::CalendarClock,
        ),
        Lead::Ring => lead_icon("detail-assignee-avatar", "Unassigned", IconName::UserRound),
        Lead::Face(_) => {
            let mut a = AssigneeAvatar::new("detail-assignee-face").size(AssigneeSize::Icon);
            match lead {
                Lead::Face(Some((uid, name))) if !name.is_empty() => {
                    a = a.person(uid.clone(), name.clone(), None)
                }
                _ => a = a.unknown(),
            }
            rune::row()
                .key("detail-assignee-avatar")
                .label("Assignee avatar")
                .w(theme::px(Token::IconSm))
                .items_center()
                .justify_center()
                .child(a.build())
        }
    }
}

fn value_el<S: TasksHost>(t: &TasksUi, v: &Value, o: &mut Overlays) -> El {
    let lead = v.lead.as_ref().map(|l| lead_el(&v.id, l));
    let pill = value_pill(&v.id, &v.label, lead, &v.shown, v.empty);
    let el = detail_menu::<S>(t, v.menu.clone(), &v.id, pill, o);
    if v.id == "detail-due-time" {
        rune::row().ml(sp(1.5)).child(el)
    } else {
        el
    }
}

fn narrow(t: &TasksUi) -> bool {
    let w = t.detail.add_line_w;
    w > 0.0 && w.is_finite() && w < NARROW_BELOW
}

/// Draws `TopFacts::rows`, the tags and the quiet line (old `detail_props.rs` `top_parts`).
pub fn props_view<S: TasksHost>(t: &TasksUi, o: &mut Overlays) -> El {
    let Some(top) = t.detail.top(&t.ctx) else {
        return rune::el();
    };
    let narrow = narrow(t);
    let mut col = rune::col().key("detail-props").gap(sp(0.25));
    // The Time agent's Tracked row sits where React's Time field is: after Estimate, before
    // Reminder (old `detail_props.rs`, NT-56).
    let mut tracked = t
        .detail
        .task_id
        .as_deref()
        .and_then(|id| t.ctx.task(id))
        .map(|task| crate::time::tracked_view::<S>(t, task));
    for row in &top.rows {
        if row.name == "Reminder" {
            col = col.children(tracked.take());
        }
        let mut r = PropertyRow::new(row.name).narrow(narrow);
        for v in &row.values {
            r = r.child(value_el::<S>(t, v, o));
        }
        col = col.child(r.build());
        if row.name == "Estimate" {
            col = col.children(tracked.take());
        }
    }
    col = col.children(tracked);
    if top.repeat.is_some() {
        col = col.child(
            PropertyRow::new("Repeat")
                .narrow(narrow)
                .child(super::repeat_editor_view::<S>(t))
                .build(),
        );
    }
    col = col.child(
        PropertyRow::new("Tags")
            .narrow(narrow)
            .align(PropertyAlign::Start)
            .child(tags::<S>(t, &top, o))
            .build(),
    );
    col.child(quiet_line::<S>(t, &top, o))
}

fn tags<S: TasksHost>(t: &TasksUi, top: &TopFacts, o: &mut Overlays) -> El {
    let editable = *t.ctx.can_edit;
    if top.tags.is_empty() {
        let plus = rune::row()
            .key("detail-tags")
            .label(top.tags_label.clone())
            .items_center()
            .min_h(theme::px(Token::CtrlHSm))
            .child(icon_in(
                IconName::Plus,
                IconSize::Sm,
                Token::MutedForeground,
            ));
        let plus = detail_menu::<S>(t, Some(DetailMenu::Tags), "detail-tags", plus, o);
        let field = editable.then(|| {
            TextBox::<S>::new(TAG_KEY)
                .placeholder("Add tag")
                .field_size(moduo_ui::primitives::FieldSize::Sm)
                .on_submit(|t| t.detail.commit_tag(&t.ctx, &mut t.out))
                .build(
                    &t.detail.tag_draft,
                    |s: &mut S| &mut s.tasks().detail.tag_draft,
                    true,
                )
                .grow(1.0)
        });
        return rune::row()
            .w_full()
            .items_center()
            .gap(sp(2.))
            .child(plus)
            .children(field);
    }
    let chips = top.tags.iter().map(|tg| {
        let mut chip = TagChip::new(
            format!("detail-tag-{}", tg.id),
            tg.name.clone(),
            crate::trash::hue(tg.hue),
        )
        .size(TagChipSize::Md);
        if editable {
            let id = tg.id.clone();
            chip = chip.on_remove(on::<S>(move |t| {
                t.detail.remove_tag(&id, &t.ctx, &mut t.out)
            }));
        }
        chip.build()
    });
    let add = editable.then(|| {
        let plus = TagAddButton::new("detail-tag-add")
            .size(TagChipSize::Md)
            .build();
        detail_menu::<S>(t, Some(DetailMenu::Tags), "detail-tag-add", plus, o)
    });
    rune::row()
        .key("detail-tags")
        .label(top.tags_label.clone())
        .w_full()
        .min_w(0.0)
        .flex_wrap()
        .items_center()
        // `gap-x-1.5 gap-y-1`.
        .gaps(sp(1.), sp(1.5))
        .min_h(theme::px(Token::CtrlHSm))
        .children(chips)
        .children(add)
}

/// The quiet line: the names not set yet while they fit the measured width, then "+N".
fn quiet_line<S: TasksHost>(t: &TasksUi, top: &TopFacts, o: &mut Overlays) -> El {
    let Some(label) = top.quiet_label() else {
        return rune::el();
    };
    let style = font(Family::Sans, Token::TextSm, Token::FontWeightRegular);
    // A letter of these words averages about 0.77 of the face's "0" (`ch`): the names are
    // measured in letters, so the estimate follows the browser's line.
    let ch = ch_px(Family::Sans, Token::TextSm) * 0.77; // design-literal: average letter / ch
    let width = if t.detail.add_line_all {
        f32::INFINITY
    } else {
        t.detail.add_line_w
    };
    let shown = if width > 0.0 && width.is_finite() {
        let gap = sp(1.);
        let widths: Vec<f32> = top
            .quiet
            .iter()
            .enumerate()
            .map(|(i, n)| n.len() as f32 * ch + if i > 0 { ch + 2. * gap } else { 0. })
            .collect();
        let more = (format!("+{}", top.quiet.len()).len() as f32) * ch + sp(1.5);
        let chrome = theme::px(Token::IconSm) + sp(2.) + sp(3.);
        names_that_fit(width - chrome, &widths, more)
    } else {
        top.quiet.len()
    };
    let subtle = theme::c(Token::SubtleForeground);
    let words = |s: &str| rune::text(s.to_string()).font(style).color(subtle);
    let mut names = rune::row()
        .items_center()
        .shrink()
        .min_w(0.0)
        .clip_soft(0.0);
    for (i, name) in top.quiet.iter().take(shown).enumerate() {
        if i > 0 {
            names = names.child(words("·").px(sp(1.)));
        }
        let id = quiet_id(name);
        let el = rune::row()
            .key(id.clone())
            .label(format!("Add {name}"))
            .child(words(name));
        names = names.child(detail_menu::<S>(t, quiet_menu(name), &id, el, o));
    }
    let rest = top.quiet.len() - shown;
    let more = (rest > 0).then(|| {
        rune::row()
            .key("detail-add-more")
            .label(format!("+{rest}"))
            .child(words(&format!("+{rest}")))
            .on_press(on::<S>(|t| t.detail.show_every_property()))
    });
    rune::row()
        .key("detail-add-property")
        .label(label)
        .items_center()
        .gap(sp(2.))
        .min_h(theme::px(Token::CtrlHSm))
        .ml(-sp(1.))
        .px(sp(1.5))
        .py(sp(0.5))
        .w_full()
        .min_w(0.0)
        .on_layout(|s: &mut S, r: [f32; 4]| {
            crate::ui::write_if(
                &mut s.tasks().detail,
                |d| (d.add_line_w - r[2]).abs() > 0.5,
                |d| d.set_add_line_width(r[2]),
            );
        })
        .child(icon_in(
            IconName::Plus,
            IconSize::Sm,
            Token::SubtleForeground,
        ))
        .child(names)
        .children(more)
}

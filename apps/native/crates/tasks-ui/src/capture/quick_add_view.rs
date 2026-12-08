//! Quick add's drawing (old `quick_add.rs` `impl Render for QuickAdd`, `header`, `pills`,
//! `word_pills`, `subtask_rows`, `footer`): the type and destination, the title (display face,
//! text-xl), the recognised words as pills, the description, the subtasks, the pills row, and the
//! footer's Create more ⌘⏎ · Create ⏎.

use moduo_tokens::Token;
use moduo_ui::primitives::{
    AssigneeAvatar, AssigneeSize, Button, ButtonSize, ButtonVariant, DropdownMenu, FieldVariant,
    MenuState, Overlays, PickerPill, PriorityIcon,
};
use moduo_ui::rune::{self, El, TextEdit};
use moduo_ui::text::{self, Family};
use moduo_ui::{icon, sp, theme, IconName, IconSize};

use super::field::EditField;
use super::menu_of::menu_of;
use super::pills;
use super::quick_add::{
    priority_bars, priority_label, subtask_key, QuickAdd, DESCRIPTION_KEY, TITLE_KEY,
};
use super::{pill_view, CaptureState};
use crate::host::{on_tx, TasksHost};
use crate::ui::TasksUi;
use crate::words::due_label;

fn cap<S: TasksHost>(s: &mut S) -> &mut CaptureState {
    &mut s.tasks().capture
}

fn kind_menu<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut cap(s).menus.kind
}
fn destination_menu<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut cap(s).menus.destination
}
fn assign_menu<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut cap(s).menus.assign
}
fn due_menu<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut cap(s).menus.due
}
fn tags_menu<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut cap(s).menus.tags
}
fn priority_menu<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut cap(s).menus.priority
}
fn more_menu<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut cap(s).menus.more
}

/// The open quick add's field, or the scratch edit once it closed.
fn quick_field<S: TasksHost>(
    s: &mut S,
    pick: impl FnOnce(&mut QuickAdd) -> Option<&mut TextEdit>,
) -> &mut TextEdit {
    let c = &mut s.tasks().capture;
    match c.quick.as_mut().and_then(pick) {
        Some(f) => f,
        None => &mut c.scratch,
    }
}

fn create<S: TasksHost>() -> impl Fn(&mut S, &mut moduo_ui::rune::Tx) + 'static {
    on_tx::<S>(|t| t.capture.quick_create(&t.ctx, &mut t.out))
}

fn create_more<S: TasksHost>() -> impl Fn(&mut S, &mut moduo_ui::rune::Tx) + 'static {
    on_tx::<S>(|t| t.capture.quick_create_more(&t.ctx, &mut t.out))
}

fn close<S: TasksHost>() -> impl Fn(&mut S, &mut moduo_ui::rune::Tx) + 'static {
    on_tx::<S>(|t| t.capture.close())
}

/// The header: "Task" ▾ · the destination ▾ (`min-w-56`).
fn header<S: TasksHost>(t: &TasksUi, q: &QuickAdd, ov: &mut Overlays) -> El {
    let m = &t.capture.menus;
    let kind = DropdownMenu::new(
        "quick-add-type",
        Button::new("Task")
            .key("quick-add-type-trigger")
            .variant(ButtonVariant::Ghost)
            .size(ButtonSize::Sm)
            .leading(IconName::CheckSquare)
            .trailing(IconName::ChevronDown)
            .trailing_size(IconSize::Sm)
            .name("Capture type: Task")
            .build(),
        menu_of::<S>(pills::type_menu()),
        &m.kind,
        kind_menu::<S>,
    )
    .build(ov);
    let (place, inbox) = q.destination(&t.ctx);
    let mut dest = Button::new(place.clone())
        .key("quick-add-destination-trigger")
        .variant(ButtonVariant::Ghost)
        .size(ButtonSize::Sm)
        .trailing(IconName::ChevronDown)
        .trailing_size(IconSize::Sm)
        .name(format!("Destination: {place}"));
    if inbox {
        dest = dest.leading(IconName::Inbox);
    }
    let destination = DropdownMenu::new(
        "quick-add-destination",
        dest.build(),
        menu_of::<S>(pills::destination_menu(q, &t.ctx)),
        &m.destination,
        destination_menu::<S>,
    )
    .build(ov);
    rune::row()
        .min_w(0.0)
        .items_center()
        .gap(sp(1.))
        .px(sp(2.))
        .pt(sp(2.))
        .child(kind)
        // The dot inherits the dialog's body size (no text class of its own).
        .child(text::styled(
            "·",
            text::body(Token::TextBase),
            Token::MutedForeground,
        ))
        .child(destination)
}

/// The pills: Assign, Due, Tags, Priority, More.
fn pills_row<S: TasksHost>(t: &TasksUi, q: &QuickAdd, ov: &mut Overlays) -> El {
    let m = &t.capture.menus;
    let mut assign = PickerPill::new("quick-add-assign", "Assign", q.assign_value(&t.ctx));
    assign = match q.draft.assignee_id.as_deref() {
        Some(uid) => {
            let name = t.ctx.people.get(uid).cloned().unwrap_or_default();
            assign.lead(
                AssigneeAvatar::new("quick-add-assign-face")
                    .size(AssigneeSize::Icon)
                    .person(uid.to_string(), name, None)
                    .build(),
            )
        }
        None => assign.icon(IconName::User),
    };
    let assign = assign.menu(
        menu_of::<S>(pills::assign_menu(q, &t.ctx)),
        &m.assign,
        assign_menu::<S>,
        ov,
    );
    let due = PickerPill::new("quick-add-due", "Due", due_label(&q.draft, &t.ctx.clock))
        .icon(IconName::CalendarDays)
        .menu(
            menu_of::<S>(pills::due_choices(q, &t.ctx)),
            &m.due,
            due_menu::<S>,
            ov,
        );
    let tags = PickerPill::new("quick-add-tags", "Tags", q.tags_value(&t.ctx))
        .icon(IconName::Hash)
        .menu(
            menu_of::<S>(pills::tags_menu(q, &t.ctx)),
            &m.tags,
            tags_menu::<S>,
            ov,
        );
    let priority = PickerPill::new(
        "quick-add-priority",
        "Priority",
        priority_label(q.draft.priority).map(str::to_string),
    )
    .lead(PriorityIcon::new(priority_bars(q.draft.priority)).build())
    .menu(
        menu_of::<S>(pills::priority_menu(q)),
        &m.priority,
        priority_menu::<S>,
        ov,
    );
    let more = PickerPill::new("quick-add-more", "More", None)
        .icon(IconName::Ellipsis)
        .menu(
            menu_of::<S>(pills::more_menu(q, &t.ctx)),
            &m.more,
            more_menu::<S>,
            ov,
        );
    rune::row()
        .wrap()
        .items_center()
        .gap(sp(1.5))
        .child(assign)
        .child(due)
        .child(tags)
        .child(priority)
        .child(more)
}

/// "Add subtasks", or a field per subtask (⏎ starts the next; on an empty one, back to the title).
fn subtask_rows<S: TasksHost>(q: &QuickAdd) -> El {
    if q.subtasks.is_empty() {
        // The inline-flex button sits on the block's line box, which hangs 1 px under it.
        return rune::row()
            .ml(-sp(2.5))
            .pb(1.0) // design-literal: the line box's descent
            .child(
                Button::new("Add subtasks")
                    .key("quick-add-subtasks")
                    .variant(ButtonVariant::Ghost)
                    .size(ButtonSize::Sm)
                    .leading(IconName::Plus)
                    .quiet(true)
                    .on_press_tx(on_tx::<S>(|t| {
                        if let Some(q) = t.capture.quick.as_mut() {
                            q.add_subtask(&mut t.out);
                        }
                    }))
                    .build(),
            );
    }
    let muted = theme::c(Token::MutedForeground);
    rune::col().children(q.subtasks.iter().enumerate().map(|(n, f)| {
        let field = EditField::new(subtask_key(n), f, move |s: &mut S| {
            quick_field(s, |q| q.subtasks.get_mut(n))
        })
        .variant(FieldVariant::Bare)
        .focus_ring(false)
        .text_size(Token::TextSm)
        .placeholder("Subtask")
        .on_submit(on_tx::<S>(move |t| {
            if let Some(q) = t.capture.quick.as_mut() {
                q.enter_subtask(n, &mut t.out);
            }
        }))
        .on_more(create_more::<S>())
        .on_cancel(close::<S>())
        .build();
        rune::row()
            .items_center()
            .gap(sp(2.))
            .h(theme::px(Token::CtrlHSm))
            .child(icon::icon(IconName::Circle, IconSize::Sm, muted))
            .child(rune::el().grow(1.0).min_w(0.0).child(field))
    }))
}

/// The footer: Create more ⌘⏎ (ghost) · Create ⏎, on only with a title.
fn footer<S: TasksHost>(q: &QuickAdd) -> El {
    let can = q.can_create();
    rune::row()
        .key("quick-add-footer")
        .items_center()
        .gap(sp(3.))
        .border_sides([1.0, 0.0, 0.0, 0.0], theme::c(Token::Border))
        .px(sp(4.))
        .py(sp(2.))
        .pt(sp(2.) + 1.0) // design-literal: `py-2` under the 1 px top border (border-box)
        .child(rune::el().grow(1.0).min_w(0.0))
        .child(
            Button::new("Create more")
                .key("quick-add-create-more")
                .variant(ButtonVariant::Ghost)
                .size(ButtonSize::Sm)
                .kbd("⌘⏎")
                .disabled(!can)
                .on_press_tx(create_more::<S>())
                .build(),
        )
        .child(
            Button::new("Create")
                .key("quick-add-create")
                .size(ButtonSize::Sm)
                // `border-primary-foreground/25 bg-transparent`: the hint on the primary fill.
                .key_hint("quick-add-create-key", "⏎")
                .disabled(!can)
                .on_press_tx(create::<S>())
                .build(),
        )
}

/// Quick add's body (the dialog `capture_view` opens holds it). Menus go into `ov` (the dialog's
/// nested layer). Nothing when quick add is closed.
pub fn quick_add_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    let Some(q) = t.capture.quick.as_ref() else {
        return rune::el();
    };
    let title = EditField::new(TITLE_KEY, &q.title, |s: &mut S| {
        quick_field(s, |q| Some(&mut q.title))
    })
    .variant(FieldVariant::Bare)
    .focus_ring(false)
    .face(Family::Display, Token::FontWeightRegular)
    .text_size(Token::TextXl)
    .placeholder("Task title")
    .on_submit(create::<S>())
    .on_more(create_more::<S>())
    .on_cancel(close::<S>())
    .build();
    let description = EditField::new(DESCRIPTION_KEY, &q.description, |s: &mut S| {
        quick_field(s, |q| Some(&mut q.description))
    })
    .variant(FieldVariant::Bare)
    .focus_ring(false)
    .multi_line(1, 6)
    .flush(true)
    .text_size(Token::TextBase)
    .placeholder("Add a description…")
    .on_submit(create::<S>())
    .on_more(create_more::<S>())
    .on_cancel(close::<S>())
    .build();
    let words = q.word_pills(&t.ctx);
    let words = (!words.is_empty()).then(|| {
        rune::row()
            .key("quick-add-words")
            .wrap()
            .gap(sp(1.5))
            .children(words.into_iter().enumerate().map(|(i, (w, span))| {
                pill_view::<S>(i, &w, move |t| {
                    if let Some(q) = t.capture.quick.as_mut() {
                        q.remove_words(span, &mut t.out);
                    }
                })
            }))
    });
    rune::col()
        .key("quick-add-body")
        .w_full()
        .child(header::<S>(t, q, ov))
        .child(
            rune::col()
                .gap(sp(1.))
                .px(sp(4.))
                .pt(sp(1.))
                .child(
                    rune::el()
                        .w_full()
                        .min_h(theme::px(Token::CtrlHLg))
                        // `py-2` around a `leading-normal` (30 px) line; the field's shell is 2 px
                        // taller (`--ctrl-h`), so 2 px come off the top.
                        .pt(sp(1.5))
                        .pb(sp(2.))
                        .child(title),
                )
                .children(words)
                .child(rune::el().w_full().py(sp(1.)).child(description))
                .child(subtask_rows::<S>(q))
                .child(
                    rune::el()
                        .pt(sp(1.))
                        .pb(sp(3.))
                        .child(pills_row::<S>(t, q, ov)),
                ),
        )
        .child(footer::<S>(q))
}

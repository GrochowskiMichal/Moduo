//! Lists (NF-17): Row, ItemCard, GroupHeader, PropertyRow and the drag visuals, every state.

use moduo_ui::primitives::{
    card_meta, drag_overlay_surface, insertion_line, nest_preview, row_detail, sorted_note,
    GroupHeader, IconButton, IconButtonSize, InsertionEdge, ItemCard, Overlays, PropertyAlign,
    PropertyRow, Row,
};
use moduo_ui::rune::{col, El};
use moduo_ui::{icon, theme, IconName, IconSize, Token};

use crate::parts::{block, body, line, rail, stack};
use crate::Gallery;

#[derive(Default)]
pub struct State {
    pub folded: bool,
    pub selected: Option<String>,
}

fn more(id: &str) -> El {
    IconButton::new(IconName::Ellipsis, "More")
        .key(format!("{id}-more"))
        .size(IconButtonSize::Sm)
        .build()
}

fn row(s: &Gallery, id: &'static str, title: &str) -> Row<Gallery> {
    Row::new(id)
        .lead(icon::icon_in(
            IconName::Circle,
            IconSize::Sm,
            Token::MutedForeground,
        ))
        .title(title)
        .meta(row_detail("2"))
        .column(row_detail("Oct 12"))
        .hover_actions(more(id))
        .selected(s.lists.selected.as_deref() == Some(id))
        .on_press(move |s: &mut Gallery| s.lists.selected = Some(id.to_string()))
}

pub fn view(s: &Gallery, _: &mut Overlays) -> El {
    let rows = col()
        .w(rail() * 2.0)
        .child(
            row(
                s,
                "g-row-rest",
                "At rest (hover me: actions fade in, nothing moves)",
            )
            .build(),
        )
        .child(
            row(s, "g-row-sel", "Selected: tint and an inset ring")
                .selected(true)
                .build(),
        )
        .child(
            row(s, "g-row-done", "Done: everything but the lead fades")
                .done(true)
                .build(),
        )
        .child(
            row(s, "g-row-drop", "Drop target")
                .drop_target(true)
                .build(),
        )
        .child(row(s, "g-row-drag", "Drag source").dragging(true).build())
        .child(
            col().w(rail()).child(
                row(
                    s,
                    "g-row-narrow",
                    "A long title gives way first when the row is narrow",
                )
                .build(),
            ),
        );
    let card = |el: El| col().w(rail()).child(el);
    let cards = line()
        .items_start()
        .child(card(
            ItemCard::<Gallery>::new("g-card", "Draft the launch post")
                .meta(card_meta("Oct 12 · 3"))
                .build(),
        ))
        .child(card(
            ItemCard::<Gallery>::new("g-card-sel", "Selected card")
                .selected(true)
                .build(),
        ))
        .child(card(
            ItemCard::<Gallery>::new("g-card-done", "Done card")
                .done(true)
                .meta(card_meta("Yesterday"))
                .build(),
        ))
        .child(card(
            ItemCard::<Gallery>::new("g-card-drop", "Drop target")
                .drop_target(true)
                .build(),
        ))
        .child(card(
            ItemCard::<Gallery>::new("g-card-drag", "Drag source")
                .dragging(true)
                .build(),
        ));
    let headers = col()
        .w(rail() * 2.0)
        .child(
            GroupHeader::new("g-gh", "Marketing launch")
                .count("5")
                .subtitle("· Mon, Oct 12")
                .collapsed(s.lists.folded)
                .on_toggle(|s: &mut Gallery| s.lists.folded = !s.lists.folded)
                .actions(more("g-gh"))
                .persistent_actions(
                    IconButton::new(IconName::Plus, "Add")
                        .key("g-gh-add")
                        .size(IconButtonSize::Sm)
                        .build(),
                )
                .build(),
        )
        .child(
            GroupHeader::<Gallery>::new("g-gh-plain", "Not collapsible")
                .count("2/5")
                .build(),
        );
    let props = col()
        .w(rail() * 2.0)
        .child(
            PropertyRow::new("Status")
                .icon(IconName::Circle)
                .child(body("In progress"))
                .build(),
        )
        .child(PropertyRow::new("Due").child(body("Oct 12")).build())
        .child(
            PropertyRow::new("Labels")
                .align(PropertyAlign::Start)
                .child(
                    body("design, launch, web, native, a long list that wraps onto a second line")
                        .wrap(),
                )
                .build(),
        );
    let line_row = |id: &'static str, over: El| {
        col()
            .key(format!("{id}-wrap"))
            .w(rail() * 2.0)
            .child(row(s, id, "A row").build())
            .child(over)
    };
    let pad = theme::px(Token::PadX);
    let drag = stack()
        .child(line_row(
            "g-dv-top",
            insertion_line("g-dv-line-top", InsertionEdge::Top, pad),
        ))
        .child(line_row(
            "g-dv-indent",
            insertion_line("g-dv-line-indent", InsertionEdge::Bottom, pad * 3.0),
        ))
        .child(col().w(rail() * 2.0).child(nest_preview(
            "g-dv-nest",
            pad * 2.0,
            "Draft the brief",
            Some("Becomes a subtask"),
        )))
        .child(
            line()
                .child(
                    col()
                        .w(rail())
                        .child(drag_overlay_surface("g-dv-ov1", 1, body("One task"))),
                )
                .child(col().w(rail()).child(drag_overlay_surface(
                    "g-dv-ov3",
                    3,
                    body("Three tasks"),
                ))),
        )
        .child(line_row(
            "g-dv-sorted",
            sorted_note("g-dv-note", InsertionEdge::Top, "Sorted by due date"),
        ));
    col()
        .child(block("Row (press to select)", rows))
        .child(block("ItemCard", cards))
        .child(block(
            "GroupHeader (press to fold; hover for actions)",
            headers,
        ))
        .child(block("PropertyRow", props))
        .child(block("Drag visuals", drag))
}

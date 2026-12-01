//! Lists (NF-17): Row, ItemCard, GroupHeader, PropertyRow and the drag visuals, every state.

use std::cell::Cell;
use std::rc::Rc;

use moduo_tokens::Token;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Window};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{
    Button, ButtonSize, DragOverlaySurface, Eyebrow, GroupHeader, InsertionEdge, InsertionLine,
    ItemCard, NestPreview, PropertyAlign, PropertyRow, Row, SortedNote,
};
use moduo_ui::theme;

use crate::Page;

#[derive(Default)]
pub struct ListsPage {
    folded: Rc<Cell<bool>>,
}

fn block(title: &'static str, body: impl IntoElement, cx: &App) -> impl IntoElement {
    div()
        .flex()
        .flex_col()
        .gap(theme::px(cx, Token::PanelGap))
        .pb(theme::px(cx, Token::PanelInset))
        .child(Eyebrow::new(title))
        .child(body)
}

fn row(id: &'static str, title: &'static str) -> Row {
    Row::new(id)
        .lead(moduo_ui::icon::Icon::new(IconName::Circle))
        .title(title)
        .meta(div().child("2"))
        .column(div().child("Oct 12"))
        .hover_actions(
            Button::icon(format!("{id}-more"), IconName::Ellipsis, "More").size(ButtonSize::IconSm),
        )
}

impl Page for ListsPage {
    fn name(&self) -> &'static str {
        "Lists"
    }

    fn render(&self, _: &mut Window, cx: &mut App) -> AnyElement {
        let gap = theme::px(cx, Token::PanelGap);
        let rail = theme::px(cx, Token::WidthRail);
        let folded = self.folded.clone();
        let rows = div()
            .flex()
            .flex_col()
            .w(rail * 2.)
            .child(row(
                "g-row-rest",
                "At rest (hover me: actions fade in, nothing moves)",
            ))
            .child(row("g-row-sel", "Selected: tint and an inset ring").selected(true))
            .child(row("g-row-done", "Done: everything but the lead fades").done(true))
            .child(row("g-row-drop", "Drop target").drop_target(true))
            .child(row("g-row-drag", "Drag source").dragging(true))
            .child(div().w(rail).child(row(
                "g-row-narrow",
                "A long title gives way first when the row is narrow",
            )));
        let cards = div()
            .flex()
            .gap(gap)
            .child(div().w(rail).child(
                ItemCard::new("g-card", "Draft the launch post").meta(div().child("Oct 12 · 3")),
            ))
            .child(
                div()
                    .w(rail)
                    .child(ItemCard::new("g-card-sel", "Selected card").selected(true)),
            )
            .child(
                div().w(rail).child(
                    ItemCard::new("g-card-done", "Done card")
                        .done(true)
                        .meta(div().child("Yesterday")),
                ),
            )
            .child(
                div()
                    .w(rail)
                    .child(ItemCard::new("g-card-drop", "Drop target").drop_target(true)),
            )
            .child(
                div()
                    .w(rail)
                    .child(ItemCard::new("g-card-drag", "Drag source").dragging(true)),
            );
        let headers = div()
            .flex()
            .flex_col()
            .w(rail * 2.)
            .child(
                GroupHeader::new("g-gh", "Marketing launch")
                    .count("5")
                    .subtitle("· Mon, Oct 12")
                    .collapsed(self.folded.get())
                    .on_toggle(move |window, _| {
                        folded.set(!folded.get());
                        window.refresh();
                    })
                    .actions(
                        Button::icon("g-gh-more", IconName::Ellipsis, "More")
                            .size(ButtonSize::IconSm),
                    )
                    .persistent_actions(
                        Button::icon("g-gh-add", IconName::Plus, "Add").size(ButtonSize::IconSm),
                    ),
            )
            .child(GroupHeader::new("g-gh-plain", "Not collapsible").count("2/5"));
        let props = div()
            .flex()
            .flex_col()
            .w(rail * 2.)
            .child(
                PropertyRow::new("Status")
                    .icon(IconName::Circle)
                    .child("In progress"),
            )
            .child(PropertyRow::new("Due").child("Oct 12"))
            .child(
                PropertyRow::new("Labels")
                    .align(PropertyAlign::Start)
                    .child(
                        "design, launch, web, native, a long list that wraps onto a second line",
                    ),
            );
        let line_row = |id: &'static str| {
            div()
                .id(id)
                .relative()
                .w(rail * 2.)
                .h(theme::px(cx, Token::RowH))
                .child(row(id, "A row"))
        };
        let drag = div()
            .flex()
            .flex_col()
            .gap(gap)
            .child(line_row("g-dv-top").child(InsertionLine::new(
                "g-dv-line-top",
                InsertionEdge::Top,
                theme::px(cx, Token::PadX),
            )))
            .child(line_row("g-dv-indent").child(InsertionLine::new(
                "g-dv-line-indent",
                InsertionEdge::Bottom,
                theme::px(cx, Token::PadX) * 3.,
            )))
            .child(div().w(rail * 2.).child(NestPreview::new(
                "g-dv-nest",
                theme::px(cx, Token::PadX) * 2.,
                "Draft the brief",
            )))
            .child(
                div()
                    .flex()
                    .gap(gap)
                    .child(
                        div()
                            .w(rail)
                            .child(DragOverlaySurface::new("g-dv-ov1", 1).child("One task")),
                    )
                    .child(
                        div()
                            .w(rail)
                            .child(DragOverlaySurface::new("g-dv-ov3", 3).child("Three tasks")),
                    ),
            )
            .child(line_row("g-dv-sorted").child(SortedNote::new(
                "g-dv-note",
                InsertionEdge::Top,
                "Sorted by due date",
            )));
        div()
            .flex()
            .flex_col()
            .child(block("Row", rows, cx))
            .child(block("ItemCard", cards, cx))
            .child(block(
                "GroupHeader (press to fold; hover for actions)",
                headers,
                cx,
            ))
            .child(block("PropertyRow", props, cx))
            .child(block("Drag visuals", drag, cx))
            .into_any_element()
    }
}

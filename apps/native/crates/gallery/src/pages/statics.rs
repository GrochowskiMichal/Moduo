//! The static primitives (NF-8), every variant, in the current appearance.

use moduo_tokens::Token;
use moduo_ui::primitives::{
    Badge, BadgeVariant, CollectionHeader, DetailTitle, DetailTitleSize, EmptySize, EmptyState,
    Eyebrow, EyebrowTone, Kbd, KbdTone, Label, MetaCount, Overlays, Progress, ProgressSize,
    Separator, Skeleton,
};
use moduo_ui::rune::{col, row, El};
use moduo_ui::{sp, theme, IconName};

use crate::parts::{block, framed, line, muted, rail};
use crate::Gallery;

pub fn view(_: &Gallery, _: &mut Overlays) -> El {
    let mut badges = line();
    for v in BadgeVariant::ALL {
        badges = badges.child(
            Badge::new(format!("{v:?}"))
                .variant(v)
                .key(format!("badge-{v:?}"))
                .build(),
        );
    }
    let mut eyebrows = line();
    for tone in EyebrowTone::ALL {
        eyebrows = eyebrows.child(Eyebrow::new(format!("{tone:?}")).tone(tone).build());
    }
    let keys = line()
        .child(Kbd::new("⌘K").build())
        .child(Kbd::new("⇧⌘P").build())
        .child(Kbd::new("S").tone(KbdTone::Bare).build())
        .child(Kbd::new("⏎").tone(KbdTone::OnPrimary).build())
        .child(Label::new("Project").build());
    let titles = col()
        .gap(sp(2.0))
        .child(
            DetailTitle::new("Rail — a project name")
                .size(DetailTitleSize::Rail)
                .build(),
        )
        .child(
            DetailTitle::new("Lead — a task title")
                .size(DetailTitleSize::Lead)
                .build(),
        )
        .child(
            DetailTitle::new("Page — a full-page title")
                .size(DetailTitleSize::Page)
                .build(),
        );
    let header = col()
        .w(rail())
        .child(CollectionHeader::new("Subtasks").count("1/3").build())
        .child(
            line()
                .child(MetaCount::new(IconName::MessageSquare, 3, "comments").build())
                .child(MetaCount::new(IconName::Paperclip, 2, "files").build())
                .child(MetaCount::new(IconName::Paperclip, 0, "files (nothing at zero)").build()),
        );
    let bars = col()
        .gap(sp(3.0))
        .w(rail())
        .child(Separator::horizontal().build())
        .child(
            Progress::new(1.0, 3.0, "Subtasks done")
                .size(ProgressSize::Sm)
                .build(),
        )
        .child(
            Progress::new(2.0, 3.0, "Subtasks done")
                .size(ProgressSize::Md)
                .build(),
        )
        .child(Skeleton::new().key("skeleton-a").build())
        .child(Skeleton::new().key("skeleton-b").build())
        .child(
            row()
                .h(theme::px(Token::CtrlH))
                .gap(theme::px(Token::PanelGap))
                .child(muted("Vertical"))
                .child(Separator::vertical().build())
                .child(muted("separator")),
        );
    let hint = row()
        .center_y()
        .gap(sp(1.0))
        .child(muted("Press"))
        .child(Kbd::new("C").inline().build())
        .child(muted("to add one"));
    let empties = row()
        .gap(theme::px(Token::PanelGap))
        .child(
            col().w(rail()).child(framed(
                EmptyState::new("Nothing in Inbox")
                    .icon(IconName::Inbox)
                    .description("New tasks land here.")
                    .hint_with(hint)
                    .size(EmptySize::Inline)
                    .build(),
            )),
        )
        .child(
            col().w(rail()).child(framed(
                EmptyState::new("No comments yet")
                    .size(EmptySize::Inline)
                    .build(),
            )),
        )
        .child(
            col().w(rail() * 1.5).child(framed(
                EmptyState::new("No projects")
                    .icon(IconName::FolderKanban)
                    .description("A project groups tasks toward one outcome.")
                    .hint("Press N to start one")
                    .size(EmptySize::Page)
                    .build(),
            )),
        );
    col()
        .child(block("Badge", badges))
        .child(block("Eyebrow", eyebrows))
        .child(block("Kbd · Label", keys))
        .child(block("DetailTitle", titles))
        .child(block("CollectionHeader · MetaCount", header))
        .child(block("Separator · Progress · Skeleton", bars))
        .child(block("EmptyState (inline, page)", empties))
}

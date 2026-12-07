//! Tasks glyphs (NV-5): the pieces React Tasks draws that the kit pages don't. Each is keyed with
//! the data-slot of its twin in `tasks-primitives.stories.tsx`, so measures compare them key for
//! key (`tests/tasks_primitives.rs` holds the sizes).

use moduo_ui::primitives::{
    AssigneeAvatar, AssigneeSize, AvatarHue, Breadcrumb, Crumb, EnergyIcon, Inline, InlineText,
    Overlays, PriorityIcon, StatusGlyph, StatusIcon, TagAddButton, TagChip, TagChipList,
    TagChipSize, TagDot, TagFace, ToolbarSeparator,
};
use moduo_ui::rune::{col, row, El};
use moduo_ui::{sp, theme, IconName, Token};

use crate::parts::{block, body, line, stack};
use crate::Gallery;

fn face(id: &str, name: &str, hue: AvatarHue) -> TagFace {
    TagFace {
        id: id.into(),
        name: name.into(),
        hue,
    }
}

pub fn view(_: &Gallery, _: &mut Overlays) -> El {
    let muted = theme::c(Token::MutedForeground);
    let tags = line()
        .child(TagChip::new("tag-chip", "deep-work", AvatarHue::Blue).build())
        .child(
            TagChip::new("tag-chip-md", "deep-work", AvatarHue::Blue)
                .size(TagChipSize::Md)
                .on_remove(|_: &mut Gallery| {})
                .build(),
        )
        .child(
            TagChip::new("tag-chip-active", "ops", AvatarHue::Green)
                .active(true)
                .build(),
        )
        .child(TagAddButton::new("tag-add").size(TagChipSize::Sm).build())
        .child(
            TagAddButton::new("tag-add-md")
                .size(TagChipSize::Md)
                .build(),
        )
        .child(TagDot::new(AvatarHue::Blue).key("tag-dot").build());
    let list = TagChipList::new(
        "tag-list",
        vec![
            face("a", "design", AvatarHue::Blue),
            face("b", "ops", AvatarHue::Green),
            face("c", "q4", AvatarHue::Amber),
            face("d", "later", AvatarHue::Gray),
        ],
    )
    .max(2)
    .build();

    let crumbs = Breadcrumb::new("breadcrumb")
        .crumb(
            Crumb::new("breadcrumb-crumb", "Inbox")
                .icon(IconName::Inbox)
                .on_press(|_: &mut Gallery| {}),
        )
        .crumb(Crumb::new("breadcrumb-section", "Backlog").on_press(|_: &mut Gallery| {}))
        .crumb(
            Crumb::new("breadcrumb-parent", "Write the launch post")
                .icon(IconName::CornerDownRight)
                .aria_label("Parent task: Write the launch post")
                .on_press(|_: &mut Gallery| {}),
        )
        .build();
    let project = Breadcrumb::<Gallery>::new("breadcrumb-project")
        .crumb(Crumb::new("breadcrumb-project-crumb", "Website").dot(AvatarHue::Violet))
        .build();

    let mut statuses = line();
    for (i, glyph) in StatusGlyph::ALL.into_iter().enumerate() {
        let key = if i == 2 {
            "status-icon".to_string()
        } else {
            format!("status-icon-{i}")
        };
        statuses = statuses.child(StatusIcon::new(glyph).key(key).color(muted).build());
    }
    let mut levels = line();
    for filled in 0..=3u8 {
        let p = if filled == 2 {
            "priority-icon".to_string()
        } else {
            format!("priority-icon-{filled}")
        };
        let e = if filled == 3 {
            "energy-icon".to_string()
        } else {
            format!("energy-icon-{filled}")
        };
        levels = levels
            .child(PriorityIcon::new(filled).key(p).color(muted).build())
            .child(EnergyIcon::new(filled).key(e).color(muted).build());
    }
    let people = line()
        .child(
            AssigneeAvatar::new("assignee-avatar")
                .person("u-anna", "Anna Kowalska", None)
                .size(AssigneeSize::Icon)
                .build(),
        )
        .child(
            AssigneeAvatar::new("assignee-avatar-sm")
                .person("u-anna", "Anna Kowalska", None)
                .size(AssigneeSize::Sm)
                .build(),
        )
        .child(
            AssigneeAvatar::new("assignee-avatar-former")
                .unknown()
                .build(),
        )
        .child(AssigneeAvatar::new("assignee-avatar-nobody").build());
    let toolbar = row()
        .center_y()
        .h(theme::px(Token::CtrlH))
        .child(body("View"))
        .child(ToolbarSeparator::new("toolbar-separator").build())
        .child(body("New"));
    let inline = col().w(sp(60.0)).child(
        InlineText::new(vec![
            Inline::text("Sales want the plan in the middle, see "),
            Inline::chip(IconName::Circle, "Draft three layout options"),
            Inline::text(" and "),
            Inline::quiet_chip(IconName::Lock, "Private item"),
            Inline::text(") before Monday?"),
        ])
        .key("inline-text")
        .build(),
    );

    col()
        .items_start()
        .child(block("Tag chips", stack().child(tags).child(list)))
        .child(block("Breadcrumb", stack().child(crumbs).child(project)))
        .child(block("Status", statuses))
        .child(block("Priority and energy", levels))
        .child(block("Assignee", people))
        .child(block("Toolbar separator", toolbar))
        .child(block("Inline text with chips", inline))
}

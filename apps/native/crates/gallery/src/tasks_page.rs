//! Tasks glyphs (NV-5): the pieces React Tasks draws that the kit pages don't, each named with
//! the data-slot of its twin in `tasks-primitives.stories.tsx` so the NF-32 measures compare
//! them key for key (`tests/tasks_primitives.rs` holds the sizes).

use moduo_tokens::Token;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Window};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{
    AssigneeAvatar, AssigneeSize, AvatarHue, Breadcrumb, Crumb, EnergyIcon, Eyebrow, PriorityIcon,
    StatusGlyph, StatusIcon, TagAddButton, TagChip, TagChipList, TagChipSize, TagDot, TagFace,
    ToolbarSeparator,
};
use moduo_ui::theme;

use crate::Page;

pub struct TasksPage;

fn block(title: &'static str, body: impl IntoElement, cx: &App) -> impl IntoElement {
    div()
        .flex()
        .flex_col()
        .items_start()
        .gap(theme::px(cx, Token::PanelGap))
        .pb(theme::px(cx, Token::PanelInset))
        .child(Eyebrow::new(title))
        .child(body)
}

fn face(id: &str, name: &str, hue: AvatarHue) -> TagFace {
    TagFace {
        id: id.to_string().into(),
        name: name.to_string().into(),
        hue,
    }
}

impl Page for TasksPage {
    fn name(&self) -> &'static str {
        "Tasks glyphs"
    }

    fn render(&self, _: &mut Window, cx: &mut App) -> AnyElement {
        let gap = theme::px(cx, Token::PanelGap);
        let row = || div().flex().items_center().gap(gap);
        let muted = theme::color(cx, Token::MutedForeground);

        let tags = row()
            .child(TagChip::new("tag-chip", "deep-work", AvatarHue::Blue))
            .child(
                TagChip::new("tag-chip-md", "deep-work", AvatarHue::Blue)
                    .size(TagChipSize::Md)
                    .on_remove(|_, _| {}),
            )
            .child(TagChip::new("tag-chip-active", "ops", AvatarHue::Green).active(true))
            .child(TagAddButton::new("tag-add").size(TagChipSize::Sm))
            .child(TagAddButton::new("tag-add-md").size(TagChipSize::Md))
            .child(TagDot::new(AvatarHue::Blue).id("tag-dot"));
        let list = TagChipList::new(
            "tag-chip",
            vec![
                face("a", "design", AvatarHue::Blue),
                face("b", "ops", AvatarHue::Green),
                face("c", "q4", AvatarHue::Amber),
                face("d", "later", AvatarHue::Gray),
            ],
        )
        .max(2);

        let crumbs = Breadcrumb::new("breadcrumb")
            .crumb(
                Crumb::new("breadcrumb-crumb", "Inbox")
                    .icon(IconName::Inbox)
                    .on_click(|_, _| {}),
            )
            .crumb(Crumb::new("breadcrumb-section", "Backlog").on_click(|_, _| {}))
            .crumb(
                Crumb::new("breadcrumb-parent", "Write the launch post")
                    .icon(IconName::CornerDownRight)
                    .aria_label("Parent task: Write the launch post")
                    .on_click(|_, _| {}),
            );
        let project = Breadcrumb::new("breadcrumb-project")
            .crumb(Crumb::new("breadcrumb-project-crumb", "Website").dot(AvatarHue::Violet));

        let mut statuses = row().text_color(muted);
        for (i, glyph) in StatusGlyph::ALL.into_iter().enumerate() {
            let icon = StatusIcon::new(glyph);
            statuses = statuses.child(if i == 2 {
                icon.id("status-icon")
            } else {
                icon.id(format!("status-icon-{i}"))
            });
        }
        let mut levels = row().text_color(muted);
        for filled in 0..=3u8 {
            let (p, e) = (PriorityIcon::new(filled), EnergyIcon::new(filled));
            levels = levels.child(match filled {
                2 => p.id("priority-icon"),
                _ => p.id(format!("priority-icon-{filled}")),
            });
            levels = levels.child(match filled {
                3 => e.id("energy-icon"),
                _ => e.id(format!("energy-icon-{filled}")),
            });
        }
        let people = row()
            .child(
                AssigneeAvatar::new("assignee-avatar")
                    .person("u-anna", "Anna Kowalska", None)
                    .size(AssigneeSize::Icon),
            )
            .child(
                AssigneeAvatar::new("assignee-avatar-sm")
                    .person("u-anna", "Anna Kowalska", None)
                    .size(AssigneeSize::Sm),
            )
            .child(AssigneeAvatar::new("assignee-avatar-former").unknown())
            .child(AssigneeAvatar::new("assignee-avatar-nobody"));
        let toolbar = div()
            .flex()
            .items_center()
            .h(theme::px(cx, Token::CtrlH))
            .child("View")
            .child(ToolbarSeparator::new("toolbar-separator"))
            .child("New");

        div()
            .flex()
            .flex_col()
            .gap(gap)
            .child(block(
                "Tag chips",
                div().flex().flex_col().gap(gap).child(tags).child(list),
                cx,
            ))
            .child(block(
                "Breadcrumb",
                div()
                    .flex()
                    .flex_col()
                    .gap(gap)
                    .child(crumbs)
                    .child(project),
                cx,
            ))
            .child(block("Status", statuses, cx))
            .child(block("Priority and energy", levels, cx))
            .child(block("Assignee", people, cx))
            .child(block("Toolbar separator", toolbar, cx))
            .child(block(
                "Inline text with chips",
                div().w(moduo_ui::space::sp(60.)).child(
                    moduo_ui::primitives::inline_text::InlineText::new(
                        vec![
                            moduo_ui::primitives::inline_text::Inline::text(
                                "Sales want the plan in the middle, see ",
                            ),
                            moduo_ui::primitives::inline_text::Inline::chip(
                                moduo_ui::icon::IconName::Circle,
                                "Draft three layout options",
                            ),
                            moduo_ui::primitives::inline_text::Inline::text(" and "),
                            moduo_ui::primitives::inline_text::Inline::quiet_chip(
                                moduo_ui::icon::IconName::Lock,
                                "Private item",
                            ),
                            moduo_ui::primitives::inline_text::Inline::text(") before Monday?"),
                        ],
                        cx,
                    ),
                ),
                cx,
            ))
            .into_any_element()
    }
}

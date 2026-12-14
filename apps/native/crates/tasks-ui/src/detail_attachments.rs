//! The detail pane's attachment strip (NV-12, `attachment-strip.tsx`): right under the description,
//! a file tile per file (its type icon, name and size), a picture tile for an image with a preview
//! (the type icon on the muted fill: this app shows no stored pictures yet), and the "+" tile once
//! the task has files (MOD-115). Looks only: opening and adding files are not wired here.

use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, SharedString};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

use crate::words::format_bytes;

/// One ready file of a task, as read from `attachments`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Attachment {
    pub id: String,
    pub file_name: String,
    pub mime: String,
    pub size_bytes: i64,
    /// It has a stored picture (`thumbnailPath`): a picture tile, not a file tile.
    pub preview: bool,
}

/// The file's type icon (`fileIconFor`).
pub fn file_icon(mime: &str) -> IconName {
    let has = |words: &[&str]| words.iter().any(|w| mime.contains(w));
    if mime.starts_with("image/") {
        IconName::FileImage
    } else if mime.starts_with("video/") {
        IconName::FileVideo
    } else if mime.starts_with("audio/") {
        IconName::FileAudio
    } else if has(&["zip", "compressed", "x-tar", "gzip", "x-7z", "x-rar"]) {
        IconName::FileArchive
    } else if has(&["sheet", "excel", "csv"]) {
        IconName::FileSpreadsheet
    } else if mime == "application/pdf" || mime.starts_with("text/") || has(&["word", "document"]) {
        IconName::FileText
    } else {
        IconName::File
    }
}

/// The tile's frame (`TILE`): rounded, a hairline ring inside.
fn tile(id: String, label: String, cx: &App) -> moduo_ui::gpui::Stateful<moduo_ui::gpui::Div> {
    div()
        .id(SharedString::from(id))
        .aria_label(SharedString::from(label))
        .flex_none()
        .overflow_hidden()
        .rounded(theme::px(cx, Token::RadiusMd))
        // `ring-1 ring-inset ring-hairline` (TILE): drawn inside the box, taking no room.
        .shadow(vec![moduo_ui::style::inset_ring(theme::color(
            cx,
            Token::Hairline,
        ))])
}

/// The strip, or nothing when the task has no files.
pub fn strip(files: &[Attachment], editable: bool, cx: &App) -> Option<AnyElement> {
    if files.is_empty() {
        return None;
    }
    let muted = theme::color(cx, Token::MutedForeground);
    let fg = theme::color(cx, Token::Foreground);
    let hover = theme::color(cx, Token::StateHover);
    let mut list = div().flex().flex_wrap().gap(sp(1.5));
    for (i, f) in files.iter().enumerate() {
        let t = tile(
            format!("detail-attachment-{i}"),
            format!("Open {}", f.file_name),
            cx,
        );
        let el = if f.preview {
            t.h(sp(11.))
                .w(sp(16.))
                .bg(theme::color(cx, Token::Muted))
                .flex()
                .items_center()
                .justify_center()
                .child(
                    Icon::new(IconName::FileImage)
                        .size(IconSize::Sm)
                        .color(muted),
                )
        } else {
            t.h(sp(11.))
                .min_w(sp(24.))
                .max_w(sp(48.))
                .flex()
                .items_center()
                .gap(sp(2.))
                .px(sp(2.5))
                .hover(move |s| s.bg(hover))
                .child(
                    Icon::new(file_icon(&f.mime))
                        .size(IconSize::Sm)
                        .color(muted),
                )
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .min_w_0()
                        .child(
                            text::font(
                                div(),
                                Family::Sans,
                                Token::TextXs,
                                Token::FontWeightRegular,
                                cx,
                            )
                            .text_color(fg)
                            .child(text::Label::new(f.file_name.clone()).truncate()),
                        )
                        .child(
                            text::tabular(text::font(
                                div(),
                                Family::Sans,
                                Token::Text2xs,
                                Token::FontWeightRegular,
                                cx,
                            ))
                            .text_color(muted)
                            .child(text::Label::new(format_bytes(f.size_bytes)).truncate()),
                        ),
                )
        };
        list = list.child(findable(el));
    }
    if editable {
        list = list.child(findable(
            tile("detail-attachments-add".into(), "Add files".into(), cx)
                .size(sp(11.))
                .flex()
                .items_center()
                .justify_center()
                .hover(move |s| s.bg(hover))
                .child(Icon::new(IconName::Plus).size(IconSize::Sm).color(muted)),
        ));
    }
    Some(
        findable(div().id("detail-attachments").aria_label("Attachments"))
            .flex()
            .flex_col()
            .gap(sp(1.5))
            .child(list)
            .into_any_element(),
    )
}

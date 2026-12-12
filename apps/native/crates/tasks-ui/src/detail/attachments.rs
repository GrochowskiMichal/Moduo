//! The pane's attachment strip (NV-12, `attachment-strip.tsx`): right under the description, a
//! file tile per file (its type icon, name and size), a picture tile for an image with a preview,
//! and the "+" tile once the task has files (MOD-115). Looks only: opening and adding files are
//! not wired here (old `detail_attachments.rs`).

use moduo_ui::IconName;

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

/// One tile as drawn: its id ("detail-attachment-0"), label ("Open brief.pdf"), icon, name and
/// size words; a picture tile shows the icon alone.
#[derive(Clone, Debug, PartialEq)]
pub struct Tile {
    pub id: String,
    pub label: String,
    pub icon: IconName,
    pub name: String,
    pub size: String,
    pub picture: bool,
}

/// The strip's tiles, or none when the task has no files; `add` the "+" tile (edit rights).
pub fn tiles(files: &[Attachment]) -> Vec<Tile> {
    files
        .iter()
        .enumerate()
        .map(|(i, f)| Tile {
            id: format!("detail-attachment-{i}"),
            label: format!("Open {}", f.file_name),
            icon: if f.preview {
                IconName::FileImage
            } else {
                file_icon(&f.mime)
            },
            name: f.file_name.clone(),
            size: format_bytes(f.size_bytes),
            picture: f.preview,
        })
        .collect()
}

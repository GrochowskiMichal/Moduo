//! The pane's description (`task-description.tsx`, NT-25): about eight lines, then "Show more · 2
//! tasks · 1 note" counting the references hidden below the fold, "Show less" at the end; a short
//! one offers neither, and the full page never folds. Editing shows the Markdown source in a text
//! box (a deliberate difference until the rich editor exists).
//!
//! The trap: never re-serialise. What is saved is exactly what the person typed, and an untouched
//! description saves nothing (old `detail_description.rs`, `detail_fields.rs`).

use moduo_contracts::model::Task;
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_core::description::{description_tokens, hidden_counts, DescriptionToken};
use moduo_tasks_store::store::Snapshot;
use moduo_ui::rune::TextEdit;

use super::rich_text::{blocks, inline, Block, Counters, Inline};
use super::DetailState;
use crate::edit::TaskEdit;
use crate::intent::TasksIntent;
use crate::ui::{Ctx, Out};

/// Lines shown before the fold.
pub const FOLD_LINES: usize = 8;

/// The words shown for an empty description.
pub const EMPTY_HINT: &str = "Add a description… @ or / to link";

/// The element key the source box takes focus by.
pub const FIELD_KEY: &str = "detail/description";

/// One piece of a block's words.
#[derive(Clone, Debug, PartialEq)]
pub enum Piece {
    /// Words with their mark; a link or code span carries its id (`detail-description-link-0`).
    Inline { piece: Inline, id: Option<String> },
    /// A reference as a chip: the item's title (a task you can see), else its label.
    Chip(String),
    /// A reference inside code, as written.
    Raw(String),
}

/// What kind of block it is.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Kind {
    Para,
    /// A list item: its marker ("•" or "1."), nested inside another item.
    Item {
        marker: String,
        nested: bool,
    },
    Quote,
    Code,
}

/// One block as drawn: its id and label (its words, marks gone), its kind and pieces.
#[derive(Clone, Debug, PartialEq)]
pub struct DescBlock {
    pub id: Option<String>,
    pub label: String,
    pub kind: Kind,
    pub pieces: Vec<Piece>,
    /// The code block's text.
    pub code: Option<String>,
}

fn plain(text: &str) -> String {
    inline(text).iter().map(|p| p.plain().to_string()).collect()
}

fn pieces_of(text: &str, s: &Snapshot, n: &mut Counters) -> Vec<Piece> {
    let mut out = Vec::new();
    for t in description_tokens(text) {
        match t {
            DescriptionToken::Text(w) => {
                for p in inline(&w) {
                    let id = n.id_of("detail-description", &p);
                    out.push(Piece::Inline { piece: p, id });
                }
            }
            DescriptionToken::Link {
                in_code: true, raw, ..
            } => out.push(Piece::Raw(raw)),
            DescriptionToken::Link {
                label, kind, id, ..
            } => {
                let shown = match kind.as_str() {
                    "task" => s
                        .tasks
                        .iter()
                        .find(|x| x.id == id)
                        .map(|x| x.title.clone())
                        .unwrap_or(label),
                    _ => label,
                };
                out.push(Piece::Chip(shown));
            }
        }
    }
    out
}

/// The lines as blocks (`entity-text-editor.tsx` THEME): each findable by its kind and number.
pub fn desc_blocks(lines: &[&str], s: &Snapshot) -> Vec<DescBlock> {
    let mut n = Counters::default();
    let (mut para, mut item, mut code) = (0, 0, 0);
    let mut out = Vec::new();
    for b in blocks(lines) {
        let nested = matches!(b, Block::SubItem(..));
        let block = match b {
            Block::Para(t) => {
                para += 1;
                DescBlock {
                    id: Some(format!("detail-description-para-{}", para - 1)),
                    label: plain(&t),
                    kind: Kind::Para,
                    pieces: pieces_of(&t, s, &mut n),
                    code: None,
                }
            }
            Block::Item(marker, t) | Block::SubItem(marker, t) => {
                item += 1;
                DescBlock {
                    id: Some(format!("detail-description-item-{}", item - 1)),
                    label: plain(&t),
                    kind: Kind::Item { marker, nested },
                    pieces: pieces_of(&t, s, &mut n),
                    code: None,
                }
            }
            Block::Quote(t) => DescBlock {
                id: None,
                label: plain(&t),
                kind: Kind::Quote,
                pieces: pieces_of(&t, s, &mut n),
                code: None,
            },
            Block::Code(t) => {
                code += 1;
                DescBlock {
                    id: Some(format!("detail-description-codeblock-{}", code - 1)),
                    label: t.clone(),
                    kind: Kind::Code,
                    pieces: Vec::new(),
                    code: Some(t),
                }
            }
        };
        out.push(block);
    }
    out
}

/// The description as the pane draws it at rest.
#[derive(Clone, Debug, PartialEq)]
pub struct DescFacts {
    /// The source, the description's label.
    pub source: String,
    pub empty: bool,
    pub blocks: Vec<DescBlock>,
    /// Folded to about eight lines (its lower part fades).
    pub folded: bool,
    /// The toggle under it: its id and words, when it folds at all.
    pub toggle: Option<(&'static str, String)>,
}

/// The description's facts: `expanded` (Show more pressed), `foldable` (the pane, not the page).
pub fn desc_facts(t: &Task, s: &Snapshot, expanded: bool, foldable: bool) -> DescFacts {
    let lines: Vec<&str> = t.description.split('\n').collect();
    let folds = foldable && lines.len() > FOLD_LINES;
    let toggle = folds.then(|| {
        if expanded {
            ("detail-description-less", "Show less".to_string())
        } else {
            let hidden: Vec<String> = description_tokens(&lines[FOLD_LINES..].join("\n"))
                .into_iter()
                .filter_map(|tk| match tk {
                    DescriptionToken::Link {
                        kind,
                        in_code: false,
                        ..
                    } if kind != "date" => Some(kind),
                    _ => None,
                })
                .collect();
            let counts = hidden_counts(&hidden);
            let label = if counts.is_empty() {
                "Show more".to_string()
            } else {
                format!("Show more · {counts}")
            };
            ("detail-description-more", label)
        }
    });
    let empty = t.description.trim().is_empty();
    DescFacts {
        source: t.description.clone(),
        empty,
        blocks: if empty {
            Vec::new()
        } else {
            desc_blocks(&lines, s)
        },
        folded: folds && !expanded,
        toggle,
    }
}

impl DetailState {
    /// Show more / Show less.
    pub fn toggle_description(&mut self) {
        self.desc_expanded = !self.desc_expanded;
    }

    /// A press on the description opens its source box (with edit rights).
    pub fn start_description(&mut self, ctx: &Ctx, out: &mut Out) {
        if !*ctx.can_edit || self.desc_editing.is_some() {
            return;
        }
        let Some(text) = self
            .task_id
            .as_deref()
            .and_then(|id| ctx.task(id))
            .map(|t| t.description.clone())
        else {
            return;
        };
        self.desc_editing = Some((TextEdit::new(text.clone()), text));
        out.focus(FIELD_KEY);
    }

    /// Ends the edit once: `commit` (a blur, ⌘⏎) saves exactly what was typed when it changed;
    /// Esc (`commit` false) saves nothing and shows the stored text again.
    pub fn finish_description(&mut self, commit: bool, out: &mut Out) {
        let Some((edit, original)) = self.desc_editing.take() else {
            return;
        };
        if !commit || edit.text == original {
            return;
        }
        if let Some(id) = self.task_id.clone() {
            out.push(TasksIntent::Edit(TaskEdit::Patch {
                id,
                change: TaskChange {
                    description: Some(edit.text.clone()),
                    ..Default::default()
                },
            }));
        }
    }

    /// The description's facts for the open task (`page`: the full page never folds).
    pub fn description(&self, ctx: &Ctx, page: bool) -> Option<DescFacts> {
        let t = self.task_id.as_deref().and_then(|id| ctx.task(id))?;
        Some(desc_facts(
            t,
            &ctx.snapshot,
            self.desc_expanded || page,
            !page,
        ))
    }
}

//! Which services an import reads, and how a task's "imported from" reads (`sources.ts`, TV-U18).
//!
//! `ImportSource` is the web app's own closed list (`sources.ts`), not a contract vocabulary: the
//! server keeps `imports.source` and `imported_from.source` as free text.

use moduo_contracts::model::ImportedFrom;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum ImportSource {
    Todoist,
    Trello,
    Linear,
    Jira,
    Asana,
}

impl ImportSource {
    pub const fn as_str(self) -> &'static str {
        match self {
            ImportSource::Todoist => "todoist",
            ImportSource::Trello => "trello",
            ImportSource::Linear => "linear",
            ImportSource::Jira => "jira",
            ImportSource::Asana => "asana",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        IMPORT_SOURCES
            .iter()
            .map(|s| s.id)
            .find(|id| id.as_str() == s)
    }
}

/// One service: its name and what to export there, in a few words.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SourceInfo {
    pub id: ImportSource,
    pub label: &'static str,
    pub file: &'static str,
    pub accept: &'static str,
}

/// The services, in the order call 35 names them.
pub const IMPORT_SOURCES: [SourceInfo; 5] = [
    SourceInfo {
        id: ImportSource::Todoist,
        label: "Todoist",
        file: "a project exported as CSV",
        accept: ".csv",
    },
    SourceInfo {
        id: ImportSource::Trello,
        label: "Trello",
        file: "a board exported as JSON",
        accept: ".json",
    },
    SourceInfo {
        id: ImportSource::Linear,
        label: "Linear",
        file: "issues exported as CSV",
        accept: ".csv",
    },
    SourceInfo {
        id: ImportSource::Jira,
        label: "Jira",
        file: "issues exported as CSV (all fields)",
        accept: ".csv",
    },
    SourceInfo {
        id: ImportSource::Asana,
        label: "Asana",
        file: "a project exported as CSV",
        accept: ".csv",
    },
];

pub fn source_label(id: ImportSource) -> &'static str {
    IMPORT_SOURCES
        .iter()
        .find(|s| s.id == id)
        .map_or("", |s| s.label)
}

/// A source word's label ("trello" → "Trello"; an unknown one capitalised).
pub fn source_word_label(source: &str) -> String {
    match ImportSource::parse(&source.to_lowercase()) {
        Some(id) => source_label(id).to_string(),
        None => {
            let mut c = source.chars();
            c.next()
                .map(|f| f.to_uppercase().collect::<String>() + c.as_str())
                .unwrap_or_default()
        }
    }
}

/// How a task's "imported from" reads (the panel's ⋯).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ImportedFromLine {
    pub label: String,
    /// The source's own id, copied as is and found by search; None for Todoist (our keys).
    pub key: Option<String>,
}

/// The service and the source's own id. Todoist's CSV has no ids, so its keys are ours and aren't
/// shown.
pub fn imported_from_line(from: Option<&ImportedFrom>) -> Option<ImportedFromLine> {
    let from = from.filter(|f| !f.source.is_empty())?;
    let ours = from.key.starts_with("todoist-");
    Some(ImportedFromLine {
        label: format!("Imported from {}", source_word_label(&from.source)),
        key: (!ours && !from.key.is_empty()).then(|| from.key.clone()),
    })
}

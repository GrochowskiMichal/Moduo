//! NT-1 review: the enums themselves are held to the vocabularies (a value added in Rust by hand
//! fails), their lax readers to the contract's fallbacks, the status readers to the TypeScript ones,
//! and every row parses with every column filled.

use moduo_contracts::rows::parse_example;
use moduo_contracts::vocab::{
    TaskStatus, TaskStatusCategory, ENUM_WORDS, LAX, LAX_READERS, VOCABULARIES,
};
use serde_json::Value;

const JSON: &str =
    include_str!("../../../../../supabase/functions/_shared/contracts/tasks-native.json");

#[test]
fn every_enum_holds_exactly_its_vocabulary() {
    for (name, words) in ENUM_WORDS {
        let listed = VOCABULARIES
            .iter()
            .find(|(n, _)| n == name)
            .map(|(_, v)| v.to_vec());
        assert_eq!(Some(words()), listed, "{name}");
    }
    let string_vocabs = VOCABULARIES.len();
    assert_eq!(
        ENUM_WORDS.len(),
        string_vocabs,
        "an enum for every vocabulary"
    );
}

#[test]
fn every_lax_reader_falls_back_as_the_contract_says() {
    assert_eq!(LAX_READERS.len(), LAX.len());
    for (name, read) in LAX_READERS {
        let fallback = LAX.iter().find(|(n, _)| n == name).map(|(_, f)| *f);
        assert_eq!(Some(read("~ a value no build knows")), fallback, "{name}");
    }
}

#[test]
fn the_status_readers_match_typescript() {
    // normalizeTaskStatus: underscores are not separators.
    for (input, want) in [
        ("todo", TaskStatus::Todo),
        ("In Progress", TaskStatus::InProgress),
        ("in_ progress", TaskStatus::Todo),
        ("wont__do", TaskStatus::Todo),
        ("Won't do", TaskStatus::Archived),
        ("cancelled", TaskStatus::Archived),
        ("Completed", TaskStatus::Done),
        ("started", TaskStatus::InProgress),
        ("in review", TaskStatus::InProgress),
        ("", TaskStatus::Todo),
    ] {
        assert_eq!(TaskStatus::normalize(input), want, "{input:?}");
    }
    // normalizeTaskStatusCategory: underscores are.
    for (input, want) in [
        ("backlog", TaskStatusCategory::Backlog),
        ("Back log", TaskStatusCategory::Backlog),
        ("in_ progress", TaskStatusCategory::InProgress),
        ("wont__do", TaskStatusCategory::WontDo),
        ("archived", TaskStatusCategory::WontDo),
        ("canceled", TaskStatusCategory::WontDo),
        ("closed", TaskStatusCategory::Done),
        ("whatever", TaskStatusCategory::Todo),
    ] {
        assert_eq!(TaskStatusCategory::normalize(input), want, "{input:?}");
    }
}

#[test]
fn every_row_parses_with_every_column_filled() {
    let c: Value = serde_json::from_str(JSON).unwrap();
    for (name, row) in c["rows"].as_object().unwrap() {
        parse_example(name, row["example_full"].clone()).unwrap_or_else(|e| panic!("{name}: {e}"));
    }
}

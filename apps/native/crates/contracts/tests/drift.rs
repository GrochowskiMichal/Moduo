//! NT-1 (AC5): the Rust vocabularies and rows are checked copies of `tasks-native.json`, which is
//! exported from `supabase/functions/_shared/contracts/`. A change there without a matching Rust
//! change fails here.

use moduo_contracts::rows::{parse_example, ROW_FIELDS};
use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory, LAX, VOCABULARIES};
use serde_json::Value;

const JSON: &str =
    include_str!("../../../../../supabase/functions/_shared/contracts/tasks-native.json");

fn contract() -> Value {
    serde_json::from_str(JSON).expect("tasks-native.json parses")
}

#[test]
fn every_vocabulary_equals_tasks_native_json() {
    let c = contract();
    let vocabs = c["vocabularies"].as_object().unwrap();
    assert_eq!(
        vocabs.len(),
        VOCABULARIES.len(),
        "the same vocabularies on both sides"
    );
    for (name, values) in VOCABULARIES {
        let json: Vec<&str> = vocabs[*name]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| v.as_str().unwrap())
            .collect();
        assert_eq!(&json, values, "{name}");
    }
}

#[test]
fn every_row_parses_the_schemas_example() {
    let c = contract();
    let rows = c["rows"].as_object().unwrap();
    assert_eq!(rows.len(), ROW_FIELDS.len(), "the same rows on both sides");
    for (name, fields) in ROW_FIELDS {
        let row = &rows[*name];
        let mut props: Vec<&str> = row["schema"]["properties"]
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        props.sort_unstable();
        let mut ours = fields.to_vec();
        ours.sort_unstable();
        assert_eq!(ours, props, "{name}: every column, no more");
        parse_example(name, row["example"].clone()).unwrap_or_else(|e| panic!("{name}: {e}"));
    }
}

#[test]
fn an_unknown_value_parses_as_the_lax_fallback_where_the_contract_has_one() {
    let c = contract();
    let lax = c["lax"].as_object().unwrap();
    assert_eq!(lax.len(), LAX.len());
    for (name, fallback) in LAX {
        assert_eq!(lax[*name].as_str(), Some(*fallback), "{name}");
    }
    assert_eq!(
        TaskStatusCategory::normalize("something new"),
        TaskStatusCategory::Todo
    );
    assert_eq!(
        TaskStatusCategory::normalize("archived"),
        TaskStatusCategory::WontDo
    );
    assert_eq!(
        TaskStatusCategory::normalize("Won't do"),
        TaskStatusCategory::WontDo
    );
    assert_eq!(
        TaskStatusCategory::normalize("In progress"),
        TaskStatusCategory::InProgress
    );
    assert_eq!(
        TaskStatusCategory::parse("archived"),
        None,
        "strict refuses legacy words"
    );
    assert_eq!(TaskStatus::normalize("nope"), TaskStatus::Todo);
}

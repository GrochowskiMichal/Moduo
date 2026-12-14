//! NF-21 filter model: the cases of `filter-bar.test.tsx`, ported, and one per operator.

use moduo_ui::primitives::filter::*;

fn dims() -> Vec<FilterDimension> {
    vec![
        FilterDimension::new("assignee", "Assignee").options(vec![
            FilterOption::new("me", "Alex Rivera (you)")
                .chip_label("You")
                .keywords(["me"]),
            FilterOption::new("ola", "Ola").keywords(["ola@example.com"]),
            FilterOption::new("none", "Unassigned"),
        ]),
        FilterDimension::new("tag", "Tag").options(vec![
            FilterOption::new("ui", "UI"),
            FilterOption::new("fix", "fix"),
            FilterOption::new("docs", "docs"),
        ]),
        FilterDimension::new("blocked", "Blocked")
            .operators(vec![FilterOperator::Is])
            .single()
            .options(vec![
                FilterOption::new("yes", "Yes"),
                FilterOption::new("no", "No"),
            ]),
    ]
}

fn c(dimension: &str, operator: FilterOperator, values: &[&str]) -> FilterCondition {
    FilterCondition::new(
        dimension,
        operator,
        values.iter().map(|v| v.to_string()).collect(),
    )
}

use moduo_ui::primitives::filter::FilterOperator::{AnyOf, Is, IsNot};

#[test]
fn turns_is_into_any_of_at_two_values_and_back_at_one() {
    let d = dims();
    let tag = &d[1];
    assert_eq!(
        normalize_condition(&c("tag", Is, &["ui", "fix"]), tag)
            .unwrap()
            .operator,
        AnyOf
    );
    assert_eq!(
        normalize_condition(&c("tag", AnyOf, &["ui"]), tag)
            .unwrap()
            .operator,
        Is
    );
    assert_eq!(
        normalize_condition(&c("tag", IsNot, &["ui", "fix"]), tag)
            .unwrap()
            .operator,
        IsNot
    );
}

#[test]
fn drops_a_condition_with_no_values_and_dedupes_values() {
    let d = dims();
    assert_eq!(normalize_condition(&c("tag", Is, &[]), &d[1]), None);
    assert_eq!(
        normalize_condition(&c("tag", Is, &["ui", "ui"]), &d[1])
            .unwrap()
            .values,
        ["ui"]
    );
}

#[test]
fn keeps_one_value_and_the_offered_operator_on_a_single_pick_dimension() {
    let d = dims();
    assert_eq!(
        normalize_condition(&c("blocked", IsNot, &["no", "yes"]), &d[2]),
        Some(c("blocked", Is, &["yes"]))
    );
    assert_eq!(operators_for(&d[2], 1), [Is]);
}

#[test]
fn offers_the_operators_that_fit_the_value_count() {
    let d = dims();
    assert_eq!(operators_for(&d[1], 1), [Is, IsNot]);
    assert_eq!(operators_for(&d[1], 2), [AnyOf, IsNot]);
}

#[test]
fn toggles_a_value_onto_a_dimensions_one_condition() {
    let d = dims();
    let tag = &d[1];
    let mut cs = toggle_filter_value(&[], tag, "ui");
    assert_eq!(cs, [c("tag", Is, &["ui"])]);
    cs = toggle_filter_value(&cs, tag, "fix");
    assert_eq!(cs, [c("tag", AnyOf, &["ui", "fix"])]);
    cs = toggle_filter_value(&toggle_filter_value(&cs, tag, "ui"), tag, "fix");
    assert!(cs.is_empty());
}

#[test]
fn replaces_the_value_on_a_single_pick_dimension() {
    let d = dims();
    let cs = toggle_filter_value(&toggle_filter_value(&[], &d[2], "yes"), &d[2], "no");
    assert_eq!(cs, [c("blocked", Is, &["no"])]);
}

#[test]
fn sanitises_stored_conditions() {
    let raw = vec![
        RawCondition::new("tag", "is", &["ui", "fix"]),
        RawCondition::new("gone", "is", &["x"]),
        RawCondition::new("assignee", "contains", &["me"]),
        RawCondition::new("assignee", "is", &[]),
    ];
    assert_eq!(
        sanitize_conditions(&raw, &dims()),
        [c("tag", AnyOf, &["ui", "fix"])]
    );
}

#[test]
fn matches_items_one_case_per_operator() {
    let own = |dim: &str| -> Vec<String> {
        match dim {
            "assignee" => vec!["me".into()],
            "tag" => vec!["ui".into(), "docs".into()],
            _ => vec![],
        }
    };
    let m = |cs: &[FilterCondition]| matches_filters(cs, |d| own(d));
    assert!(m(&[c("assignee", Is, &["me"])]), "is shares a value");
    assert!(!m(&[c("assignee", Is, &["ola"])]));
    assert!(m(&[c("tag", AnyOf, &["fix", "docs"])]), "any of shares one");
    assert!(!m(&[c("tag", AnyOf, &["fix"])]));
    assert!(m(&[c("tag", IsNot, &["fix"])]), "is not shares none");
    assert!(!m(&[c("tag", IsNot, &["ui", "fix"])]));
    assert!(
        !m(&[c("assignee", Is, &["me"]), c("tag", Is, &["fix"])]),
        "AND across conditions"
    );
    assert!(m(&[]));
}

#[test]
fn shortens_the_chips_value_text_and_describes_the_condition() {
    let d = dims();
    assert_eq!(
        condition_value_text(&c("tag", AnyOf, &["ui", "fix", "docs"]), &d[1]),
        "UI, fix +1"
    );
    assert_eq!(
        describe_condition(&c("assignee", Is, &["me"]), &d[0]),
        "Assignee is You"
    );
    assert_eq!(
        describe_condition(&c("tag", AnyOf, &["ui", "fix"]), &d[1]),
        "Tag is any of UI, fix"
    );
    assert_eq!(
        describe_condition(&c("assignee", Is, &["gone"]), &d[0]),
        "Assignee is gone",
        "an unknown value shows raw"
    );
}

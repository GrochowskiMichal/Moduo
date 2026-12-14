// A follow-up's "no reply" check (macro-followup-baseline): a reply is a message
// that is incoming, not from one of your accounts, ARRIVED at the server after
// arming (IMAP INTERNALDATE, never the sender's Date header) and was not
// already in the thread when you armed it (the baseline stored with it).
// Run: cargo test --lib followup_baseline

use super::tests::{msg, store};
use crate::mail::store::MessageInput;

/// A message whose sender-written Date is `date` but which reached the server at `arrived`.
fn at(mut m: MessageInput, arrived: i64) -> MessageInput {
    m.internal_date_ms = Some(arrived);
    m
}

fn armed(tag: &str) -> crate::mail::store::Store {
    let s = store(tag);
    s.ingest(&[msg("m1", "sent", "t1", "me@x.test", 1_000)])
        .unwrap();
    s
}

fn still_listed(s: &crate::mail::store::Store) -> bool {
    let listed = s
        .followup_rows(6_000)
        .unwrap()
        .iter()
        .any(|r| r.thread_id == "t1");
    listed && s.follow_up("t1").unwrap().is_some()
}

#[test]
fn a_forged_future_date_on_mail_already_there_does_not_clear() {
    let s = armed("fb-forged");
    s.ingest(&[at(msg("m2", "inbox", "t1", "anna@y.test", 50_000), 1_500)])
        .unwrap();
    s.set_follow_up("t1", Some(5_000), 2_000).unwrap();
    assert!(
        still_listed(&s),
        "a Date header in the future counted as a reply"
    );
}

#[test]
fn a_new_reply_with_a_backdated_date_clears() {
    let s = armed("fb-backdated");
    s.set_follow_up("t1", Some(5_000), 2_000).unwrap();
    s.ingest(&[at(msg("m2", "inbox", "t1", "anna@y.test", 500), 3_000)])
        .unwrap();
    assert!(s.followup_rows(6_000).unwrap().is_empty());
    assert!(
        s.follow_up("t1").unwrap().is_none(),
        "the reply clears it for good"
    );
}

#[test]
fn mail_in_the_thread_when_armed_never_counts_even_with_a_server_clock_ahead() {
    let s = armed("fb-baseline");
    // The server stamped it after our clock's arm time, but it was already here.
    s.ingest(&[at(msg("m2", "inbox", "t1", "anna@y.test", 2_100), 2_500)])
        .unwrap();
    s.set_follow_up("t1", Some(5_000), 2_000).unwrap();
    assert!(
        still_listed(&s),
        "a message in the baseline counted as a reply"
    );
}

#[test]
fn older_mail_backfilled_after_arming_does_not_clear() {
    let s = armed("fb-backfill");
    s.set_follow_up("t1", Some(5_000), 2_000).unwrap();
    // Not in the baseline, but it arrived before the follow-up was armed.
    s.ingest(&[at(msg("m2", "inbox", "t1", "anna@y.test", 9_000), 1_200)])
        .unwrap();
    assert!(
        still_listed(&s),
        "a backfilled older message counted as a reply"
    );
}

#[test]
fn your_own_outgoing_mail_from_an_alias_does_not_clear() {
    let s = armed("fb-alias");
    s.set_follow_up("t1", Some(5_000), 2_000).unwrap();
    // Sent from a send-as address that is no account's address.
    s.ingest(&[at(msg("m2", "sent", "t1", "me+team@z.test", 3_000), 3_000)])
        .unwrap();
    assert!(still_listed(&s), "your own sent mail counted as a reply");
}

#[test]
fn arming_stores_the_baseline_of_message_ids() {
    let s = armed("fb-shape");
    s.ingest(&[msg("m0", "inbox", "t1", "anna@y.test", 500)])
        .unwrap();
    s.set_follow_up("t1", Some(5_000), 2_000).unwrap();
    let raw = s.kv_get("followup:t1").unwrap().unwrap();
    let v: serde_json::Value = serde_json::from_str(&raw).unwrap();
    assert_eq!(v["dueMs"], 5_000);
    assert_eq!(v["armedAtMs"], 2_000);
    let mut ids: Vec<String> = serde_json::from_value(v["baseline"].clone()).unwrap();
    ids.sort();
    assert_eq!(ids, ["m0", "m1"]);
}

#[test]
fn the_old_shape_without_a_baseline_still_reads_and_matches_by_arrival() {
    let s = armed("fb-legacy");
    s.kv_set("followup:t1", r#"{"dueMs":5000,"armedAtMs":2000}"#)
        .unwrap();
    assert!(still_listed(&s), "the old shape no longer reads");
    s.ingest(&[at(msg("m2", "inbox", "t1", "anna@y.test", 100), 3_000)])
        .unwrap();
    assert!(s.followup_rows(6_000).unwrap().is_empty());
}

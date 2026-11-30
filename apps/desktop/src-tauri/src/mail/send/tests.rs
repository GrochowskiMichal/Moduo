use super::*;
use crate::mail::invite::parse_invite;
use crate::mail::store::{AccountInput, MailboxInput};

const T0: i64 = 1_800_000_000_000;

#[derive(Default)]
struct Fake {
    smtp: Vec<(String, Vec<String>, Vec<u8>)>,
    graph: Vec<Vec<u8>>,
    appends: Vec<(String, Vec<String>, Vec<u8>)>,
    deletes: Vec<(String, i64)>,
    smtp_fail: Option<SendError>,
    next_uid: i64,
    /// Message-IDs in the provider's Sent folder ("SENT").
    sent_folder: Vec<String>,
    /// The provider files the Sent copy itself (Gmail, Microsoft).
    files_sent: bool,
    /// Fault: the server accepts the message, then the connection dies before
    /// its reply arrives, so the client can't know it went out.
    accept_then_drop: bool,
    /// Fault: the app dies right after the server accepted the message.
    crash_after_accept: bool,
    /// Fault: the Sent lookup itself fails (offline).
    lookup_fail: bool,
    lookups: usize,
}
impl Fake {
    /// The server took the message: it is out, whatever the client hears next.
    fn accept(&mut self, mime: &[u8]) -> Result<(), SendError> {
        if self.files_sent {
            if let Some(mid) = mime::header_message_id(mime) {
                self.sent_folder.push(mid);
            }
        }
        if self.crash_after_accept {
            panic!("the app died after the server accepted the message");
        }
        if self.accept_then_drop {
            return Err(SendError::Uncertain("connection reset after the message body".into()));
        }
        Ok(())
    }
}
impl SendTransport for Fake {
    fn smtp_send(&mut self, _a: &str, from: &str, rcpts: &[String], mime: &[u8]) -> Result<(), SendError> {
        if let Some(e) = &self.smtp_fail {
            return Err(e.clone());
        }
        self.smtp.push((from.into(), rcpts.to_vec(), mime.to_vec()));
        self.accept(mime)
    }
    fn graph_send(&mut self, _a: &str, mime: &[u8]) -> Result<(), SendError> {
        self.graph.push(mime.to_vec());
        self.accept(mime)
    }
    fn append(&mut self, _a: &str, path: &str, flags: &[&str], mime: &[u8]) -> Result<Option<i64>, SendError> {
        self.appends
            .push((path.into(), flags.iter().map(|s| s.to_string()).collect(), mime.to_vec()));
        if path == "SENT" {
            if let Some(mid) = mime::header_message_id(mime) {
                self.sent_folder.push(mid);
            }
        }
        self.next_uid += 1;
        Ok(Some(self.next_uid))
    }
    fn find_sent(&mut self, _a: &str, path: &str, message_id: &str) -> Result<bool, SendError> {
        self.lookups += 1;
        if self.lookup_fail {
            return Err(SendError::Transient("imap: offline".into()));
        }
        Ok(path == "SENT" && self.sent_folder.iter().any(|m| m == message_id))
    }
    fn delete_uid(&mut self, _a: &str, path: &str, uid: i64) -> Result<(), SendError> {
        self.deletes.push((path.into(), uid));
        Ok(())
    }
}

fn store(tag: &str, provider: &str) -> Store {
    let d = std::env::temp_dir().join(format!("moduo-mail-send-{tag}-{}-{}", std::process::id(), now_ms()));
    let _ = std::fs::remove_dir_all(&d);
    let s = Store::open(&d).unwrap();
    s.upsert_account(&AccountInput {
        id: "a".into(),
        address: "me@x.test".into(),
        display_name: "Me".into(),
        provider: provider.into(),
        hue: 1,
    })
    .unwrap();
    for (id, role) in [("sent", MailboxRole::Sent), ("drafts", MailboxRole::Drafts)] {
        s.upsert_mailbox(&MailboxInput {
            id: format!("a-{id}"),
            account_id: "a".into(),
            path: id.to_uppercase(),
            name: id.into(),
            role,
            delimiter: Some("/".into()),
            live: true,
        })
        .unwrap();
    }
    s
}

fn doc() -> DraftDoc {
    DraftDoc {
        from_addr: "me@x.test".into(),
        to: vec!["Anna <anna@y.test>".into()],
        bcc: vec!["hidden@z.test".into()],
        subject: "Hello".into(),
        text: "Hi Anna".into(),
        in_reply_to: Some("p1@y.test".into()),
        references: vec!["<p0@y.test>".into(), "p1@y.test".into()],
        ..DraftDoc::default()
    }
}

fn s(b: &[u8]) -> String {
    String::from_utf8_lossy(b).into_owned()
}

#[test]
fn draft_append_replace() {
    let st = store("drafts", "imap");
    let mut t = Fake::default();
    let id = st.save_draft_at(None, "a", Some("th1"), doc(), T0).unwrap();
    let mid = st.draft(&id).unwrap().unwrap().doc.message_id;
    assert!(mid.starts_with('<') && mid.ends_with("@x.test>"));
    // Inside the debounce: nothing uploads.
    assert!(st.sync_drafts(&mut t, T0 + 1_000).unwrap().uploaded.is_empty());
    // ≤ 3 s after typing stops: uploaded as \Draft.
    assert_eq!(st.sync_drafts(&mut t, T0 + 2_000).unwrap().uploaded, vec![id.clone()]);
    assert_eq!(t.appends[0].0, "DRAFTS");
    assert!(t.appends[0].1.contains(&"\\Draft".to_string()));
    assert!(s(&t.appends[0].2).contains(&mid));
    assert_eq!(st.draft(&id).unwrap().unwrap().server_uid, Some(1));
    // Unchanged: no re-upload.
    assert!(st.sync_drafts(&mut t, T0 + 9_000).unwrap().uploaded.is_empty());
    // An edit keeps the Message-ID, uploads again, deletes the old copy.
    let mut d2 = doc();
    d2.text = "Hi Anna, edited".into();
    st.save_draft_at(Some(&id), "a", Some("th1"), d2, T0 + 10_000).unwrap();
    let r = st.draft(&id).unwrap().unwrap();
    assert_eq!(r.doc.message_id, mid);
    st.sync_drafts(&mut t, T0 + 12_000).unwrap();
    assert_eq!(t.appends.len(), 2);
    assert!(s(&t.appends[1].2).contains("edited"));
    assert_eq!(t.deletes, vec![("DRAFTS".to_string(), 1)]);
    assert_eq!(st.draft(&id).unwrap().unwrap().server_uid, Some(2));
    // Discard deletes the server copy on the next sync.
    assert!(st.discard_draft(&id).unwrap());
    assert!(st.draft(&id).unwrap().is_none());
    let rep = st.sync_drafts(&mut t, T0 + 20_000).unwrap();
    assert_eq!(rep.deleted_server_copies, 1);
    assert_eq!(t.deletes.last(), Some(&("DRAFTS".to_string(), 2)));
    // Persisted: a reopened store still has drafts (restore after restart).
    let id2 = st.save_draft_at(None, "a", None, doc(), T0).unwrap();
    let root = st.root().to_path_buf();
    drop(st);
    assert!(Store::open(&root).unwrap().draft(&id2).unwrap().is_some());
}

#[test]
fn undo_window_cancel() {
    let st = store("undo", "imap");
    let mut t = Fake::default();
    let id = st.save_draft_at(None, "a", None, doc(), T0).unwrap();
    let h = st.queue_send_at(&id, 10, T0).unwrap();
    assert_eq!(h.send_at_ms, T0 + 10_000);
    assert!(st.draft(&id).unwrap().unwrap().queued);
    // A queued draft is never uploaded to Drafts, and can't be discarded.
    assert!(st.sync_drafts(&mut t, T0 + 5_000).unwrap().uploaded.is_empty());
    assert!(st.discard_draft(&id).is_err());
    // Not due yet.
    assert!(st.run_due_sends(&mut t, T0 + 9_999).unwrap().sent.is_empty());
    // Undo / Edit returns the draft, intact.
    assert_eq!(st.undo_send(&h.outbox_id).unwrap(), Some(id.clone()));
    assert!(!st.draft(&id).unwrap().unwrap().queued);
    assert!(st.run_due_sends(&mut t, T0 + 60_000).unwrap().sent.is_empty());
    assert!(t.smtp.is_empty());
    // Undo choices snap to the setting's values.
    assert_eq!(undo_window_ms(30), 30_000);
    assert_eq!(undo_window_ms(7), 10_000);
}

#[test]
fn smtp_send_and_sent_copy() {
    let st = store("sent", "imap");
    let mut t = Fake::default();
    let id = st.save_draft_at(None, "a", None, doc(), T0).unwrap();
    st.sync_drafts(&mut t, T0 + 3_000).unwrap(); // server draft uid 1
    let h = st.queue_send_at(&id, 5, T0 + 4_000).unwrap();
    let rep = st.run_due_sends(&mut t, T0 + 9_000).unwrap();
    assert_eq!(rep.sent, vec![(h.outbox_id, Some(id.clone()))]);
    let (from, rcpts, mime) = &t.smtp[0];
    assert_eq!(from, "me@x.test");
    assert_eq!(rcpts, &vec!["anna@y.test".to_string(), "hidden@z.test".to_string()]);
    let m = s(mime);
    assert!(m.contains("In-Reply-To: <p1@y.test>"));
    assert!(m.contains("References: <p0@y.test> <p1@y.test>"));
    assert!(!m.contains("hidden@z.test"), "Bcc stays out of the headers");
    // One Sent copy, \Seen.
    let sent: Vec<_> = t.appends.iter().filter(|a| a.0 == "SENT").collect();
    assert_eq!(sent.len(), 1);
    assert_eq!(sent[0].1, vec!["\\Seen".to_string()]);
    // The draft is gone, its server copy deleted on the next sync.
    assert!(st.draft(&id).unwrap().is_none());
    st.sync_drafts(&mut t, T0 + 10_000).unwrap();
    assert!(t.deletes.contains(&("DRAFTS".to_string(), 1)));
    assert_eq!(st.unsent_count("a").unwrap(), 0);

    // Gmail and Microsoft save Sent themselves: no APPEND.
    for p in ["gmail", "google_workspace", "outlook"] {
        let st = store(&format!("sent-{p}"), p);
        let mut t = Fake::default();
        let id = st.save_draft_at(None, "a", None, doc(), T0).unwrap();
        st.queue_send_at(&id, 5, T0).unwrap();
        assert_eq!(st.run_due_sends(&mut t, T0 + 5_000).unwrap().sent.len(), 1);
        assert!(t.appends.iter().all(|a| a.0 != "SENT"), "{p}");
    }
}

#[test]
fn offline_outbox_drains() {
    let st = store("offline", "imap");
    let mut t = Fake {
        smtp_fail: Some(SendError::Transient("connection refused".into())),
        ..Fake::default()
    };
    let id = st.save_draft_at(None, "a", None, doc(), T0).unwrap();
    st.queue_send_at(&id, 5, T0).unwrap();
    let rep = st.run_due_sends(&mut t, T0 + 5_000).unwrap();
    assert_eq!(rep.retrying.len(), 1);
    let items = st.outbox_items("").unwrap();
    assert_eq!(items.len(), 1);
    assert_eq!(items[0].subject, "Hello");
    assert_eq!(items[0].attempts, 1);
    assert_eq!(items[0].last_error.as_deref(), Some("connection refused"));
    assert_eq!(st.unsent_count("a").unwrap(), 1);
    // Back online: wake drains at once, without waiting for the backoff.
    t.smtp_fail = None;
    assert_eq!(st.wake_sends("a", T0 + 5_100).unwrap(), 1);
    let rep = st.run_due_sends(&mut t, T0 + 5_100).unwrap();
    assert_eq!(rep.sent.len(), 1);
    assert_eq!(t.smtp.len(), 1);
    assert!(st.outbox_items("").unwrap().is_empty());
    // A crash mid-send retries the row.
    let id = st.save_draft_at(None, "a", None, doc(), T0).unwrap();
    let h = st.queue_send_at(&id, 5, T0).unwrap();
    st.w()
        .execute("UPDATE outbox SET state = 'in_flight' WHERE id = ?1", [&h.outbox_id])
        .unwrap();
    assert_eq!(st.undo_send(&h.outbox_id).unwrap(), None, "too late to undo");
    st.recover_in_flight_sends().unwrap();
    assert_eq!(st.run_due_sends(&mut t, T0 + 6_000).unwrap().sent.len(), 1);
}

#[test]
fn failure_back_to_drafts() {
    let st = store("fail", "imap");
    let mut t = Fake {
        smtp_fail: Some(SendError::Permanent("550 5.1.1 no such user".into())),
        ..Fake::default()
    };
    let id = st.save_draft_at(None, "a", None, doc(), T0).unwrap();
    st.queue_send_at(&id, 5, T0).unwrap();
    let rep = st.run_due_sends(&mut t, T0 + 5_000).unwrap();
    assert_eq!(rep.failed, vec![(Some(id.clone()), "550 5.1.1 no such user".to_string())]);
    let d = st.draft(&id).unwrap().unwrap();
    assert!(!d.queued);
    assert_eq!(d.doc.last_error.as_deref(), Some("550 5.1.1 no such user"));
    assert!(st.outbox_items("").unwrap().is_empty());

    // Transient for 24 h also gives up into Drafts.
    t.smtp_fail = Some(SendError::Transient("timeout".into()));
    st.queue_send_at(&id, 5, T0).unwrap();
    let rep = st.run_due_sends(&mut t, T0 + SEND_GIVE_UP_MS + 1).unwrap();
    assert_eq!(rep.failed.len(), 1);

    // No recipients / too large are refused before queueing (E45).
    let mut none = doc();
    none.to.clear();
    none.bcc.clear();
    let nid = st.save_draft_at(None, "a", None, none, T0).unwrap();
    assert!(st.queue_send_at(&nid, 5, T0).unwrap_err().to_string().contains("missing_recipients"));
    let icloud = store("big", "icloud");
    let big = staging::stage_bytes(icloud.root(), &vec![7u8; 21 * 1024 * 1024]).unwrap();
    let mut d = doc();
    d.attachments.push(OutAttachment {
        filename: "big.bin".into(),
        content_type: "application/octet-stream".into(),
        id: big,
    });
    let bid = icloud.save_draft_at(None, "a", None, d, T0).unwrap();
    let e = icloud.queue_send_at(&bid, 5, T0).unwrap_err().to_string();
    assert!(e.contains(&format!("too_large:{}", 20 * 1024 * 1024)), "{e}");
}

#[test]
fn graph_send_fallback_on_5_7_139() {
    let st = store("graph", "outlook");
    let mut t = Fake {
        smtp_fail: Some(SendError::Permanent(
            "535 5.7.139 Authentication unsuccessful, SmtpClientAuthentication is disabled".into(),
        )),
        ..Fake::default()
    };
    let id = st.save_draft_at(None, "a", None, doc(), T0).unwrap();
    st.queue_send_at(&id, 5, T0).unwrap();
    let rep = st.run_due_sends(&mut t, T0 + 5_000).unwrap();
    assert_eq!(rep.sent.len(), 1);
    assert_eq!(rep.via_graph.len(), 1);
    assert_eq!(t.graph.len(), 1);
    assert!(rep.failed.is_empty());
    // Remembered: the next send goes straight to Graph.
    t.smtp_fail = None;
    let id = st.save_draft_at(None, "a", None, doc(), T0).unwrap();
    st.queue_send_at(&id, 5, T0).unwrap();
    st.run_due_sends(&mut t, T0 + 5_000).unwrap();
    assert_eq!(t.graph.len(), 2);
    assert!(t.smtp.is_empty());
    assert_eq!(size_limit(Provider::Outlook, true), 3 * 1024 * 1024);

    // Other providers never fall back.
    let st = store("graph-imap", "imap");
    let mut t = Fake {
        smtp_fail: Some(SendError::Permanent("535 5.7.139".into())),
        ..Fake::default()
    };
    let id = st.save_draft_at(None, "a", None, doc(), T0).unwrap();
    st.queue_send_at(&id, 5, T0).unwrap();
    assert_eq!(st.run_due_sends(&mut t, T0 + 5_000).unwrap().failed.len(), 1);
    assert!(t.graph.is_empty());
}

#[test]
fn rsvp_sends_itip_reply() {
    let ics = "BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nUID:ev1@y\r\nSUMMARY:Sync\r\nDTSTART:20261110T100000Z\r\nORGANIZER:mailto:anna@y.test\r\nATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:me@x.test\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
    let inv = parse_invite(ics).unwrap();
    let st = store("rsvp", "imap");
    let mut t = Fake::default();
    let h = st
        .queue_rsvp_at("a", Some("th"), &inv, Rsvp::Accept, Some("Me"), Some("<inv@y>"), T0)
        .unwrap();
    assert_eq!(h.send_at_ms, T0 + 5_000);
    // Never uploaded as a draft.
    assert!(st.sync_drafts(&mut t, T0 + 4_000).unwrap().uploaded.is_empty());
    st.run_due_sends(&mut t, T0 + 5_000).unwrap();
    let (_, rcpts, mime) = &t.smtp[0];
    assert_eq!(rcpts, &vec!["anna@y.test".to_string()]);
    let m = s(mime);
    assert!(m.contains("Subject: Accepted: Sync"));
    assert!(m.contains("text/calendar; method=REPLY"));
    assert!(m.contains("In-Reply-To: <inv@y>"));
}

#[test]
fn mime_never_reads_a_path_outside_staging() {
    let st = store("hostile", "icloud");
    std::fs::write(st.root().join("secret"), b"s").unwrap();
    for bad in ["/etc/passwd", "../secret", "../../../etc/hosts"] {
        let mut d = doc();
        d.attachments.push(OutAttachment {
            filename: "x".into(),
            content_type: "text/plain".into(),
            id: bad.into(),
        });
        let e = mime::build(&d, true, st.root()).unwrap_err();
        assert!(e.starts_with("attachment_unreadable:x:invalid_attachment"), "{e}");
    }
}

#[test]
fn draft_upload_emits_draft_changed_with_server_uid() {
    let st = store("dcuid", "imap");
    let bus = EventBus::new();
    let mut rx = bus.subscribe();
    let mut t = Fake::default();
    let id = st.save_draft_at(None, "a", None, doc(), T0).unwrap();
    // Inside the 2 s debounce nothing uploads and nothing is said.
    st.sync_drafts_and_emit(&mut t, T0 + 1_000, &bus).unwrap();
    assert!(rx.try_recv().is_err());
    st.sync_drafts_and_emit(&mut t, T0 + 2_000, &bus).unwrap();
    assert_eq!(
        rx.try_recv().unwrap(),
        MailEvent::DraftChanged {
            draft_id: id.clone(),
            server_uid: Some(1),
        }
    );
    assert_eq!(st.draft(&id).unwrap().unwrap().server_uid, Some(1));
    // An unchanged draft is not uploaded (or announced) again.
    st.sync_drafts_and_emit(&mut t, T0 + 9_000, &bus).unwrap();
    assert!(rx.try_recv().is_err());
}

#[test]
fn saving_a_draft_under_another_account_moves_it_and_its_server_copy() {
    let st = store("moveacct", "imap");
    st.upsert_account(&AccountInput {
        id: "b".into(),
        address: "me@b.test".into(),
        display_name: "Me B".into(),
        provider: "imap".into(),
        hue: 2,
    })
    .unwrap();
    st.upsert_mailbox(&MailboxInput {
        id: "b-drafts".into(),
        account_id: "b".into(),
        path: "B-DRAFTS".into(),
        name: "drafts".into(),
        role: MailboxRole::Drafts,
        delimiter: Some("/".into()),
        live: true,
    })
    .unwrap();
    let mut t = Fake::default();
    let id = st.save_draft_at(None, "a", None, doc(), T0).unwrap();
    st.sync_drafts(&mut t, T0 + 2_000).unwrap();
    assert_eq!(st.draft(&id).unwrap().unwrap().server_uid, Some(1));
    // An alias switch saves the same id under account b.
    let mut d2 = doc();
    d2.from_addr = "me@b.test".into();
    st.save_draft_at(Some(&id), "b", None, d2, T0 + 5_000).unwrap();
    let row = st.draft(&id).unwrap().unwrap();
    assert_eq!(row.account_id, "b");
    assert_eq!(row.server_uid, None, "the server copy is a's, not b's");
    assert!(st.drafts("a").unwrap().is_empty());
    // The next sync deletes a's server copy and uploads to b's Drafts.
    let rep = st.sync_drafts(&mut t, T0 + 8_000).unwrap();
    assert_eq!(rep.deleted_server_copies, 1);
    assert_eq!(t.deletes, vec![("DRAFTS".to_string(), 1)]);
    assert_eq!(t.appends.last().unwrap().0, "B-DRAFTS");
    assert_eq!(rep.uploaded, vec![id.clone()]);
    // The send reads the new account.
    st.queue_send_at(&id, 10, T0 + 9_000).unwrap();
    assert_eq!(st.outbox_items("b").unwrap().len(), 1);
    assert!(st.outbox_items("a").unwrap().is_empty());
    // A queued draft can't change account.
    assert!(st.save_draft_at(Some(&id), "a", None, doc(), T0 + 9_500).is_err());
}

// Unconfirmed sends (Macro's fenced delivery): once the message may have
// reached the provider, Moduo looks it up in Sent by its Message-ID and never
// submits it again on its own.

#[test]
fn an_accepted_send_whose_reply_was_lost_is_never_sent_twice() {
    // Gmail files the Sent copy itself: the lookup finds it and the send completes.
    let st = store("lost-reply-gmail", "gmail");
    let mut t = Fake {
        files_sent: true,
        accept_then_drop: true,
        ..Fake::default()
    };
    let id = st.save_draft_at(None, "a", None, doc(), T0).unwrap();
    let h = st.queue_send_at(&id, 5, T0).unwrap();
    let rep = st.run_due_sends(&mut t, T0 + 5_000).unwrap();
    assert_eq!(rep.sent, vec![(h.outbox_id.clone(), Some(id.clone()))]);
    assert!(rep.retrying.is_empty() && rep.failed.is_empty() && rep.unconfirmed.is_empty());
    assert!(st.draft(&id).unwrap().is_none());
    assert!(st.outbox_items("").unwrap().is_empty());
    t.accept_then_drop = false;
    st.run_due_sends(&mut t, T0 + SEND_GIVE_UP_MS).unwrap();
    assert_eq!(t.smtp.len(), 1, "submitted exactly once");

    // A provider whose Sent copy Moduo appends itself: nothing to find, so the
    // send waits in the Outbox as unconfirmed.
    let st = store("lost-reply-imap", "imap");
    let mut t = Fake {
        accept_then_drop: true,
        ..Fake::default()
    };
    let id = st.save_draft_at(None, "a", None, doc(), T0).unwrap();
    let h = st.queue_send_at(&id, 5, T0).unwrap();
    let rep = st.run_due_sends(&mut t, T0 + 5_000).unwrap();
    assert_eq!(rep.unconfirmed, vec![h.outbox_id.clone()]);
    assert!(rep.sent.is_empty() && rep.retrying.is_empty() && rep.failed.is_empty());
    assert_eq!(t.lookups, 1, "looked up right after the failure");
    let items = st.outbox_items("").unwrap();
    assert_eq!(items.len(), 1);
    assert_eq!(items[0].state, "unconfirmed");
    let d = st.draft(&id).unwrap().unwrap();
    assert!(d.queued, "the draft stays with its send");
    assert_eq!(d.doc.last_error, None, "not back in Drafts as failed");
    assert_eq!(st.undo_send(&h.outbox_id).unwrap(), None, "too late to undo");
    assert!(st.discard_draft(&id).is_err());
    // Never resent on its own: not after a wake, an hour or two days.
    t.accept_then_drop = false;
    st.wake_sends("a", T0 + 6_000).unwrap();
    for at in [T0 + 6_000, T0 + 3_600_000, T0 + 2 * SEND_GIVE_UP_MS] {
        st.run_due_sends(&mut t, at).unwrap();
    }
    assert_eq!(t.smtp.len(), 1);
    assert!(t.lookups >= 2, "it keeps looking");
    assert_eq!(st.outbox_items("").unwrap()[0].state, "unconfirmed");
    // Counted in the Outbox, so the rail shows it.
    assert_eq!(st.counts().unwrap().outbox, 1);
}

#[test]
fn an_unconfirmed_send_found_later_in_sent_completes() {
    let st = store("found-later", "outlook");
    let mut t = Fake {
        files_sent: true,
        accept_then_drop: true,
        lookup_fail: true,
        ..Fake::default()
    };
    let id = st.save_draft_at(None, "a", None, doc(), T0).unwrap();
    let h = st.queue_send_at(&id, 5, T0).unwrap();
    let rep = st.run_due_sends(&mut t, T0 + 5_000).unwrap();
    assert_eq!(rep.unconfirmed, vec![h.outbox_id.clone()]);
    t.lookup_fail = false;
    t.accept_then_drop = false;
    // The next lookup waits its delay, then finds the copy: sent, never resent.
    assert!(st.run_due_sends(&mut t, T0 + 5_001).unwrap().sent.is_empty());
    let rep = st.run_due_sends(&mut t, T0 + 5_000 + RECONCILE_DELAY_MS).unwrap();
    assert_eq!(rep.sent, vec![(h.outbox_id, Some(id.clone()))]);
    assert_eq!(t.smtp.len(), 1);
    assert!(t.graph.is_empty());
    assert!(st.draft(&id).unwrap().is_none());
    assert!(st.outbox_items("").unwrap().is_empty());
}

#[test]
fn a_crash_after_submission_reconciles_on_start_instead_of_resending() {
    for (provider, found) in [("gmail", true), ("imap", false)] {
        let st = store(&format!("crash-after-{provider}"), provider);
        let mut t = Fake {
            files_sent: server_saves_sent(Provider::parse(provider).unwrap()),
            crash_after_accept: true,
            ..Fake::default()
        };
        let id = st.save_draft_at(None, "a", None, doc(), T0).unwrap();
        let h = st.queue_send_at(&id, 5, T0).unwrap();
        let crashed = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            st.run_due_sends(&mut t, T0 + 5_000)
        }));
        assert!(crashed.is_err());
        t.crash_after_accept = false;
        // The next start: the submission was recorded before the server was
        // contacted, so the row is reconciled, not put back to send.
        st.recover_in_flight_sends().unwrap();
        assert_eq!(st.outbox_items("").unwrap()[0].state, "unconfirmed", "{provider}");
        let rep = st.run_due_sends(&mut t, T0 + 6_000).unwrap();
        assert_eq!(t.smtp.len(), 1, "{provider}: never submitted again");
        if found {
            assert_eq!(rep.sent, vec![(h.outbox_id.clone(), Some(id.clone()))]);
        } else {
            assert_eq!(rep.unconfirmed, vec![h.outbox_id.clone()]);
            assert!(st.draft(&id).unwrap().unwrap().queued);
        }
    }
}

#[test]
fn unconfirmed_resend_and_discard_are_the_users_call() {
    let st = store("resend-discard", "imap");
    let mut t = Fake {
        accept_then_drop: true,
        ..Fake::default()
    };
    let id = st.save_draft_at(None, "a", None, doc(), T0).unwrap();
    let h = st.queue_send_at(&id, 5, T0).unwrap();
    st.run_due_sends(&mut t, T0 + 5_000).unwrap();
    assert_eq!(st.outbox_items("").unwrap()[0].state, "unconfirmed");

    // Neither touches a send that is still pending.
    let id2 = st.save_draft_at(None, "a", None, doc(), T0 + 6_000).unwrap();
    let h2 = st.queue_send_at(&id2, 10, T0 + 6_000).unwrap();
    assert!(!st.resend_unconfirmed(&h2.outbox_id, T0 + 6_000).unwrap());
    assert_eq!(st.discard_unconfirmed(&h2.outbox_id).unwrap(), None);
    assert_eq!(st.undo_send(&h2.outbox_id).unwrap(), Some(id2.clone()));

    // Resend: the user asked, so it goes out once more.
    t.accept_then_drop = false;
    assert!(st.resend_unconfirmed(&h.outbox_id, T0 + 10_000).unwrap());
    let rep = st.run_due_sends(&mut t, T0 + 10_000).unwrap();
    assert_eq!(rep.sent, vec![(h.outbox_id.clone(), Some(id.clone()))]);
    assert_eq!(t.smtp.len(), 2);

    // Discard: the send and its draft go; nothing more leaves.
    t.accept_then_drop = true;
    let id3 = st.save_draft_at(None, "a", None, doc(), T0 + 20_000).unwrap();
    let h3 = st.queue_send_at(&id3, 5, T0 + 20_000).unwrap();
    st.run_due_sends(&mut t, T0 + 25_000).unwrap();
    assert_eq!(t.smtp.len(), 3);
    assert_eq!(st.discard_unconfirmed(&h3.outbox_id).unwrap(), Some(id3.clone()));
    assert!(st.outbox_items("").unwrap().is_empty());
    assert!(st.draft(&id3).unwrap().is_none());
    t.accept_then_drop = false;
    st.run_due_sends(&mut t, T0 + SEND_GIVE_UP_MS).unwrap();
    assert_eq!(t.smtp.len(), 3);
}

#[test]
fn a_worker_sends_and_reconciles_only_its_own_account() {
    let st = store("scoped", "imap");
    st.upsert_account(&AccountInput {
        id: "b".into(),
        address: "me@b.test".into(),
        display_name: "Me B".into(),
        provider: "imap".into(),
        hue: 2,
    })
    .unwrap();
    let mut t = Fake {
        accept_then_drop: true,
        ..Fake::default()
    };
    let id = st.save_draft_at(None, "a", None, doc(), T0).unwrap();
    let h = st.queue_send_at(&id, 5, T0).unwrap();
    // b's worker leaves a's send alone: its session is b's.
    let rep = st.run_due_sends_for("b", &mut t, T0 + 5_000).unwrap();
    assert!(rep.sent.is_empty() && rep.unconfirmed.is_empty());
    assert!(t.smtp.is_empty());
    st.run_due_sends_for("a", &mut t, T0 + 5_000).unwrap();
    assert_eq!(st.outbox_items("").unwrap()[0].state, "unconfirmed");
    let lookups = t.lookups;
    st.run_due_sends_for("b", &mut t, T0 + 5_000 + RECONCILE_DELAY_MS).unwrap();
    assert_eq!(t.lookups, lookups, "b never looks a's send up");
    let rep = st.run_due_sends_for("a", &mut t, T0 + 5_000 + RECONCILE_DELAY_MS).unwrap();
    assert_eq!(rep.unconfirmed, vec![h.outbox_id]);
}

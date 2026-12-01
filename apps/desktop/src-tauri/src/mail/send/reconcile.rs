//! Unconfirmed sends (after Macro's fenced delivery, crates/email scheduled_delivery):
//! a send past its submission boundary (`outbox.submitted_at_ms`) may already
//! be with the provider, so it is reconciled by looking its Message-ID up in
//! Sent, never submitted again on its own. Not found, it waits in the Outbox as
//! `unconfirmed` until the user picks Resend or Discard.

use super::{mime, SendReport, SendTransport, RECONCILE_DELAY_MS, SEND_GIVE_UP_MS};
use crate::mail::contracts::MailboxRole;
use crate::mail::store::{Store, StoreResult};
use rusqlite::{params, OptionalExtension};

impl Store {
    /// After a crash: an in-flight send that never reached the submission
    /// boundary goes back to pending; one past it may have gone out, so it is
    /// reconciled (looked up in Sent) on the next run instead of resent.
    pub fn recover_in_flight_sends(&self) -> StoreResult<()> {
        let c = self.w();
        c.execute(
            "UPDATE outbox SET state = 'unconfirmed', not_before_ms = 0
             WHERE state = 'in_flight' AND submitted_at_ms IS NOT NULL",
            [],
        )?;
        c.execute(
            "UPDATE outbox SET state = 'pending' WHERE state = 'in_flight'",
            [],
        )?;
        Ok(())
    }

    /// Resend (the user's call): an unconfirmed send goes out again as a fresh
    /// send. False when the row isn't unconfirmed.
    pub fn resend_unconfirmed(&self, outbox_id: &str, now: i64) -> StoreResult<bool> {
        Ok(self.w().execute(
            "UPDATE outbox SET state = 'pending', submitted_at_ms = NULL, last_error = NULL,
               attempts = 0, not_before_ms = ?2, created_at_ms = ?2
             WHERE id = ?1 AND state = 'unconfirmed'",
            params![outbox_id, now],
        )? > 0)
    }

    /// Discard (the user's call): drops an unconfirmed send and its draft.
    /// Returns the draft id; `None` when the row isn't unconfirmed.
    pub fn discard_unconfirmed(&self, outbox_id: &str) -> StoreResult<Option<String>> {
        let draft: Option<Option<String>> = self
            .w()
            .query_row(
                "SELECT draft_id FROM outbox WHERE id = ?1 AND state = 'unconfirmed'",
                [outbox_id],
                |r| r.get(0),
            )
            .optional()?;
        let Some(draft_id) = draft else {
            return Ok(None);
        };
        self.w()
            .execute("DELETE FROM outbox WHERE id = ?1", [outbox_id])?;
        if let Some(row) = draft_id
            .as_deref()
            .map(|d| self.draft(d))
            .transpose()?
            .flatten()
        {
            self.drop_draft(&row)?;
        }
        Ok(draft_id)
    }

    /// Whether the account's Sent folder holds the message. A failed lookup (or
    /// no Sent folder) reads as not found: the send stays unconfirmed.
    pub(super) fn found_in_sent<T: SendTransport>(
        &self,
        t: &mut T,
        account: &str,
        mime_bytes: &[u8],
    ) -> StoreResult<bool> {
        let Some(mid) = mime::header_message_id(mime_bytes) else {
            return Ok(false);
        };
        let Some((_, sent)) = self.role_path(account, MailboxRole::Sent)? else {
            return Ok(false);
        };
        Ok(t.find_sent(account, &sent, &mid).unwrap_or(false))
    }

    /// Looks up each due unconfirmed send (for a day after its submission):
    /// found in Sent, it is done; else it waits [`RECONCILE_DELAY_MS`] more.
    /// Never submits anything.
    pub(super) fn reconcile_unconfirmed<T: SendTransport>(
        &self,
        account_id: &str,
        t: &mut T,
        now: i64,
        rep: &mut SendReport,
    ) -> StoreResult<()> {
        let due: Vec<(String, String, Option<String>, Vec<u8>)> = {
            let c = self.w();
            let mut s = c.prepare(
                "SELECT id, account_id, draft_id, mime FROM outbox
                 WHERE state = 'unconfirmed' AND not_before_ms <= ?1
                   AND (submitted_at_ms IS NULL OR submitted_at_ms > ?1 - ?2)
                   AND (?3 = '' OR account_id = ?3)
                 ORDER BY not_before_ms",
            )?;
            let v = s
                .query_map(params![now, SEND_GIVE_UP_MS, account_id], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
                })?
                .collect::<Result<_, _>>()?;
            v
        };
        for (id, account, draft_id, bytes) in due {
            if self.found_in_sent(t, &account, &bytes)? {
                self.finish_send(&id, draft_id.as_deref())?;
                rep.sent.push((id, draft_id));
            } else {
                self.w().execute(
                    "UPDATE outbox SET not_before_ms = ?2 WHERE id = ?1 AND state = 'unconfirmed'",
                    params![id, now + RECONCILE_DELAY_MS],
                )?;
                rep.unconfirmed.push(id);
            }
        }
        Ok(())
    }

    /// The provider has it: the outbox row and the draft go.
    pub(super) fn finish_send(&self, outbox_id: &str, draft_id: Option<&str>) -> StoreResult<()> {
        self.w()
            .execute("DELETE FROM outbox WHERE id = ?1", [outbox_id])?;
        if let Some(row) = draft_id.map(|d| self.draft(d)).transpose()?.flatten() {
            self.drop_draft(&row)?;
        }
        Ok(())
    }
}

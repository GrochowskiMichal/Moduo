// The desktop compose port over the Rust `mail::send` store (decision 13).
// Command names are the contract the Rust command layer registers.

import { invoke } from "@tauri-apps/api/core";

import type { MailComposeEngine } from "./runtime.types.mail-compose";

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
type Listen = (event: string, cb: () => void) => Promise<() => void>;

/** The Rust `mail::deeplink::MAILTO_EVENT`. */
export const MAILTO_EVENT = "mail://mailto";

export function createTauriMailCompose(
  call: Invoke = invoke,
  on: Listen = async (event, cb) => {
    // Dynamic: only `@tauri-apps/api/core` has a web stub.
    const { listen } = await import("@tauri-apps/api/event");
    return listen(event, cb);
  },
): MailComposeEngine {
  return {
    saveDraft: (input) => call("mail_save_draft", { input }),
    listDrafts: (accountId) => call("mail_list_drafts", { accountId: accountId ?? null }),
    getDraft: (draftId) => call("mail_get_draft", { draftId }),
    discardDraft: (draftId) => call("mail_discard_draft", { draftId }),
    queueSend: (input) => call("mail_queue_send", { input }),
    undoSend: (outboxId) => call("mail_undo_send", { outboxId }),
    listOutbox: (accountId) => call("mail_list_outbox", { accountId: accountId ?? null }),
    resendUnconfirmed: (outboxId) => call("mail_resend_unconfirmed", { outboxId }),
    discardUnconfirmed: (outboxId) => call("mail_discard_unconfirmed", { outboxId }),
    correspondents: (input) => call("mail_correspondents", { input }),
    sizeLimit: (accountId) => call("mail_size_limit", { accountId }),
    stageAttachment: (bytes) => call("mail_stage_attachment_bytes", { bytes: Array.from(bytes) }),
    pickAttachments: () => call("mail_pick_attachments"),
    takeMailto: () => call("mail_take_mailto"),
    onMailto: (cb) => {
      let off: (() => void) | null = null;
      let gone = false;
      void on(MAILTO_EVENT, cb).then((u) => (gone ? u() : (off = u)));
      return () => {
        gone = true;
        off?.();
      };
    },
  };
}

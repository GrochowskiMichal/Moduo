// A reply whose send failed opens under its conversation as the draft it is, with the
// failed-send banner (specs/mail-v4.md §4, B7; #send-failed): opening that
// conversation reopens the draft once, instead of today's "Not sent" note.

import { useEffect, useRef } from "react";

import type { MailComposeEngine, MailDraftRow } from "@/lib/runtime.types.mail-compose";

import type { ComposeSession } from "../compose/session";

export function useOpenFailedDraft(a: {
  enabled: boolean;
  port: MailComposeEngine | null;
  session: ComposeSession | null;
  threadId: string | null;
  /** Changes when drafts may have changed (the Outbox and thread versions). */
  refreshKey: string;
  open: (draft: MailDraftRow) => void;
}) {
  const seen = useRef(new Set<string>());
  const live = useRef(a.open);
  useEffect(() => {
    live.current = a.open;
  });
  const { enabled, port, session, threadId, refreshKey } = a;
  useEffect(() => {
    if (!enabled || !port || !session || !threadId || session.active) return;
    let gone = false;
    void port.listDrafts().then(
      (drafts) => {
        if (gone || session.active) return;
        const failed = drafts.find((d) => d.threadId === threadId && d.doc.lastError);
        if (!failed || seen.current.has(failed.id)) return;
        seen.current.add(failed.id);
        live.current(failed);
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [enabled, port, session, threadId, refreshKey]);
}

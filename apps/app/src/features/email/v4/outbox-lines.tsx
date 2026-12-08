// The reader's lines about your own sends in Mail v4 (specs/mail-v4.md §4, §6):
// the late note on a scheduled email that went late (#sent-late: "Sent 40 min late:
// your computer was asleep at 9:00. It went at 9:40."), and a reply of this
// conversation that waits in the Outbox or failed, in the one banner style every
// surface shares (AC33) instead of today's "Not sent · …" line.

import type { MailProvider } from "@contracts/mail";
import { Clock3, Send, WifiOff } from "lucide-react";

import type { MailDraftRow } from "@/lib/runtime.types.mail-compose";
import type { MailSentLate } from "@/lib/runtime.types.mail-engine";

import type { SendNoteState } from "../reader/send-note";
import { lateNote } from "./outbox-model";
import { V4ComposerBanner, V4SendFailedBanner, v4SendFailure } from "./send-failed-banner";

const quietIcon = "size-icon-sm shrink-0 text-muted-foreground";

export function V4LateLine({ late }: { late: MailSentLate }) {
  return (
    <div data-late-note>
      <V4ComposerBanner tone="quiet" icon={<Clock3 aria-hidden className={quietIcon} />}>
        {lateNote(late)}
      </V4ComposerBanner>
    </div>
  );
}

export function V4SendNote(props: {
  note: SendNoteState;
  offline: boolean;
  provider: MailProvider | null;
  onRetry?: (draft: MailDraftRow) => void;
  onRemoveAndSend?: (draft: MailDraftRow, filename: string) => void;
}) {
  const { note } = props;
  if (note.kind === "failed") {
    const draft = note.draft;
    const failure = v4SendFailure(note.reason, draft.doc.attachments, props.provider);
    const file = failure.file;
    const retry = props.onRetry;
    const remove = props.onRemoveAndSend;
    return (
      <V4SendFailedBanner
        failure={failure}
        onRetry={retry ? () => retry(draft) : undefined}
        onRemoveAttachment={file && remove ? () => remove(draft, file.filename) : undefined}
      />
    );
  }
  return (
    <V4ComposerBanner
      tone="quiet"
      icon={
        props.offline ? (
          <WifiOff aria-hidden className={quietIcon} />
        ) : (
          <Send aria-hidden className={quietIcon} />
        )
      }
    >
      {props.offline ? "In Outbox. It sends when you're back online." : "Sending."}
    </V4ComposerBanner>
  );
}

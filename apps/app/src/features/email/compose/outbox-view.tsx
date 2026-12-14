// The Outbox view (AC22, specs/mail-v3.md AC1): messages in the undo window,
// waiting offline or retrying, with Edit while still cancellable. The engine's
// outbox states (`@contracts/mail` MAIL_OUTBOX_STATES) are `pending` (waiting for
// its time or a connection), `in_flight` (being sent) and `unconfirmed` (the
// server may already have it: never resent on its own, so Resend or Discard).
// The rail shows Outbox only when it's non-empty.

import { Button } from "@/components/ui/button";
import type { MailOutboxItem } from "@/lib/runtime.types.mail-compose";

export function outboxLabel(item: MailOutboxItem, nowMs: number): string {
  if (item.state === "unconfirmed") return "Not confirmed · check Sent before resending";
  if (item.lastError) return `Retrying: ${item.lastError}`;
  if (item.state === "in_flight") return "Sending…";
  if (item.notBeforeMs > nowMs) return `Sends in ${Math.ceil((item.notBeforeMs - nowMs) / 1000)} s`;
  return "Waiting for connection";
}

export function OutboxView(props: {
  items: MailOutboxItem[];
  nowMs: number;
  onEdit: (outboxId: string) => void;
  /** An unconfirmed send goes out again. */
  onResend?: (outboxId: string) => void;
  /** An unconfirmed send and its draft are dropped. */
  onDiscard?: (outboxId: string) => void;
}) {
  if (props.items.length === 0) return null;
  return (
    <ul aria-label="Outbox" className="flex flex-col divide-y divide-border">
      {props.items.map((item) => (
        <li key={item.id} className="flex items-center gap-3 px-3 py-2">
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-foreground">{item.subject || "(no subject)"}</span>
            <span className="truncate text-sm text-muted-foreground">
              {item.to.join(", ")} · {outboxLabel(item, props.nowMs)}
            </span>
          </div>
          {item.state === "pending" && item.notBeforeMs > props.nowMs && (
            <Button variant="ghost" size="sm" onClick={() => props.onEdit(item.id)}>
              Edit
            </Button>
          )}
          {item.state === "unconfirmed" && props.onResend && (
            <Button variant="secondary" size="sm" onClick={() => props.onResend?.(item.id)}>
              Resend
            </Button>
          )}
          {item.state === "unconfirmed" && props.onDiscard && (
            <Button variant="ghost" size="sm" onClick={() => props.onDiscard?.(item.id)}>
              Discard
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

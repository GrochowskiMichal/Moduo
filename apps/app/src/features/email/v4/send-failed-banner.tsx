// The failed-send banner (specs/mail-v4.md §4, B7; #send-failed, 2a:composer-poppedfail,
// 2a:outbox-failed): one banner style on the draft, in the popped-out window and in
// the Outbox (MV4-7 reuses this). A size limit reads "Couldn't send. The attachment
// is over Google's 25 MB limit." with Share as a link (primary) and Remove attachment;
// a server that didn't answer reads "Couldn't send. Google didn't answer." with Retry.

import type { MailProvider } from "@contracts/mail";
import { AlertTriangle, WifiOff } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { sendFailure } from "../compose/send-failure";
import { authReason } from "./outbox-model";

/** The provider as the banner names it ("Google", not "Gmail": the account's company). */
export function failProvider(provider: MailProvider | null | undefined): string {
  switch (provider) {
    case "gmail":
    case "google_workspace":
      return "Google";
    case "outlook":
      return "Microsoft";
    case "icloud":
      return "iCloud";
    default:
      return "Your provider";
  }
}

const MB = 1024 * 1024;

/** "25 MB" from the account's limit; Google's when unknown. */
function limitText(bytes: number | null | undefined): string {
  return `${Math.round((bytes ?? 25 * MB) / MB)} MB`;
}

export type V4SendFailure = {
  kind: "size" | "retry";
  text: string;
  /** The attachment behind a size limit (the largest). */
  file: { id: string; filename: string } | null;
};

/** What the banner says for a failed send's reason. */
export function v4SendFailure(
  lastError: string,
  attachments: readonly { id: string; filename: string; size?: number }[],
  provider: MailProvider | null | undefined,
  limitBytes?: number | null,
): V4SendFailure {
  const f = sendFailure(lastError, attachments);
  const who = failProvider(provider);
  if (f.kind === "size") {
    const file = attachments.find((a) => a.filename === f.file) ?? null;
    return {
      kind: "size",
      text: `Couldn't send. The attachment is over ${who}'s ${limitText(limitBytes)} limit.`,
      file: file ? { id: file.id, filename: file.filename } : null,
    };
  }
  // A refused sign-in (2a:outbox-failed): "Google asked you to sign in again."
  const auth = authReason(lastError, who);
  if (auth) return { kind: "retry", text: `Couldn't send. ${auth}`, file: null };
  if (f.kind === "transient")
    return { kind: "retry", text: `Couldn't send. ${who} didn't answer.`, file: null };
  // Not drawn: the server's own words after the same opening (proposed call).
  const said = lastError.trim().replace(/\.$/, "");
  return { kind: "retry", text: `Couldn't send. ${who} said: ${said}.`, file: null };
}

/** The composer's quiet banner box (the failed send and the offline line share it). */
export function V4ComposerBanner(props: {
  tone: "warn" | "quiet";
  icon: ReactNode;
  role?: "alert" | "status";
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div
      role={props.role ?? "status"}
      className={cn(
        "flex flex-wrap items-center gap-2.5 rounded-md border px-3 py-2 text-sm text-foreground",
        props.tone === "warn"
          ? "border-warning bg-card [&>svg]:text-warning"
          : "border-hairline bg-muted",
      )}
    >
      {props.icon}
      <span className="min-w-40 flex-1">{props.children}</span>
      {props.actions}
    </div>
  );
}

export function V4SendFailedBanner(props: {
  failure: V4SendFailure;
  onShareLink?: () => void;
  onRemoveAttachment?: () => void;
  onRetry?: () => void;
  /** "Retry now" on a scheduled send in the Outbox (2a:outbox-failed); else "Retry". */
  retryLabel?: string;
}) {
  const { failure } = props;
  return (
    <V4ComposerBanner
      tone="warn"
      role="alert"
      icon={<AlertTriangle aria-hidden className="size-icon-sm shrink-0" />}
      actions={
        failure.kind === "size" ? (
          <>
            {props.onShareLink && failure.file ? (
              <Button size="sm" onClick={props.onShareLink}>
                Share as a link
              </Button>
            ) : null}
            {props.onRemoveAttachment && failure.file ? (
              <Button size="sm" variant="secondary" onClick={props.onRemoveAttachment}>
                Remove attachment
              </Button>
            ) : null}
          </>
        ) : props.onRetry ? (
          <Button size="sm" variant="secondary" onClick={props.onRetry}>
            {props.retryLabel ?? "Retry"}
          </Button>
        ) : null
      }
    >
      {failure.text}
    </V4ComposerBanner>
  );
}

export function V4OfflineBanner() {
  return (
    <V4ComposerBanner
      tone="quiet"
      icon={<WifiOff aria-hidden className="size-icon-sm shrink-0 text-muted-foreground" />}
    >
      Offline. Send puts it in the Outbox; it sends when you're back online.
    </V4ComposerBanner>
  );
}

// The lines under the v4 reader's subject (specs/mail-v4.md §3): one summary line
// that opens Details (28 a, no chip row), "Why is this in Notifications?" and its
// sheet, a newsletter's two lines (trackers, then the sender with Unsubscribe), and a
// teammate's finished task with "Also mark the email as Done" (58 a). One banner
// look for all of them: neutral, amber when something failed, green when it's done.

import {
  AlertCircle,
  AlertTriangle,
  Inbox,
  Link2,
  ListChecks,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { MailEngine, MailSenderWarning, MailThread } from "@/lib/runtime.types.mail-engine";
import { useTimeRegion } from "@/lib/time-region";
import { cn } from "@/lib/utils";

import { runEngineUnsubscribe, unsubscribeMessage } from "../reader/engine-reader";
import { messageWhen } from "./reader-model";

export function V4Banner({
  tone = "info",
  icon,
  children,
  actions,
  role,
  className,
}: {
  tone?: "info" | "err" | "done";
  icon: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  role?: "status" | "alert";
  className?: string;
}) {
  return (
    <div
      role={role}
      data-reader-banner={tone}
      className={cn(
        "flex flex-wrap items-center gap-2.5 rounded-md border px-3 py-2 text-sm text-foreground [&>svg]:size-icon-sm [&>svg]:shrink-0",
        tone === "info" && "border-border bg-muted [&>svg]:text-muted-foreground",
        tone === "err" && "border-warning bg-card [&>svg]:text-warning",
        tone === "done" && "border-success bg-card [&>svg]:text-success",
        className,
      )}
    >
      {icon}
      <span className="min-w-40 flex-1">{children}</span>
      {actions}
    </div>
  );
}

const lineButton =
  "inline-flex h-6 max-w-full items-center gap-1.5 rounded-md bg-tag-chip-surface px-2 text-xs font-medium text-muted-foreground outline-none hover:bg-state-active hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&>svg]:size-icon-xs [&>svg]:shrink-0";

/** "Task: Send two harbour crops to Ana, and 4 more": opens Details (⌥4). */
export function SummaryLine({
  text,
  onOpen,
  keyHint,
}: {
  text: string;
  onOpen: () => void;
  keyHint: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        data-reader-summary
        className={lineButton}
        title={`Open Details (${keyHint})`}
        onClick={onOpen}
      >
        <Link2 aria-hidden />
        <span className="truncate">{text}</span>
      </button>
    </div>
  );
}

/** "Why is this in Notifications?": the reasons, Move to Personal and Edit the rule. */
export function WhyLine({
  tab,
  reasons,
  onMoveToPersonal,
  onEditRule,
}: {
  tab: string;
  reasons: readonly string[];
  onMoveToPersonal?: () => void;
  onEditRule: () => void;
}) {
  const [open, setOpen] = useState(false);
  const title = `Why is this in ${tab}?`;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button type="button" data-reader-why className={lineButton}>
            <Inbox aria-hidden />
            {title}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="flex w-88 flex-col gap-2.5 p-3" aria-label={title}>
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          <ul className="flex list-disc flex-col gap-1 pl-4 text-sm text-muted-foreground">
            {reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <div className="flex gap-1.5">
            {onMoveToPersonal ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setOpen(false);
                  onMoveToPersonal();
                }}
              >
                Move to Personal
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setOpen(false);
                onEditRule();
              }}
            >
              Edit the rule
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

function useUnsubscribe(engine: MailEngine | null, thread: MailThread) {
  const [asking, setAsking] = useState<{ to: string; answer: (ok: boolean) => void } | null>(null);
  const [busy, setBusy] = useState(false);
  const m = unsubscribeMessage(thread.messages);
  const unsubscribe = engine?.unsubscribe ? engine : null;
  if (!m || !unsubscribe) return { run: null, asking: null, busy };
  const messageId = m.id;
  const run = async () => {
    setBusy(true);
    try {
      const notice = await runEngineUnsubscribe(unsubscribe, thread.row.threadId, messageId, {
        confirmMailto: (to) =>
          new Promise<boolean>((resolve) => {
            setAsking({
              to,
              answer: (ok) => {
                setAsking(null);
                resolve(ok);
              },
            });
          }),
        openUrl: (url) => window.open(url, "_blank", "noopener"),
      });
      toast.success(notice);
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "Couldn't unsubscribe.");
    } finally {
      setBusy(false);
      setAsking(null);
    }
  };
  return { run, asking, busy };
}

/** "2 trackers blocked. Images load through Moduo." with Details. */
function TrackersLine({ trackers, name }: { trackers: number; name: string }) {
  const words = `${trackers} ${trackers === 1 ? "tracker" : "trackers"}`;
  return (
    <V4Banner
      icon={<ShieldCheck aria-hidden />}
      actions={
        <Popover>
          <PopoverTrigger asChild>
            <Button size="sm" variant="ghost">
              Details
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 p-3 text-sm text-muted-foreground">
            {trackers > 0 ? `Moduo took ${words} out of this email. ` : ""}
            Its images come through Moduo, so {name} can't see when you open it.
          </PopoverContent>
        </Popover>
      }
    >
      {trackers > 0 ? `${words} blocked. ` : ""}Images load through Moduo.
    </V4Banner>
  );
}

/** A newsletter's lines: the trackers (with a proxy), then "Field Notes, weekly. …". */
export function NewsletterLines({
  engine,
  thread,
  trackers,
  proxied,
  stats,
}: {
  engine: MailEngine | null;
  thread: MailThread;
  trackers: number;
  /** The engine loads remote images through Moduo (`MailMessage.imagesProxied`). */
  proxied: boolean;
  stats: { cadence: string; opened: number; of: number } | null;
}) {
  const unsub = useUnsubscribe(engine, thread);
  const sender = thread.messages.at(-1)?.from;
  const name = sender?.name.trim() || sender?.email || "This sender";
  return (
    <>
      {proxied ? <TrackersLine trackers={trackers} name={name} /> : null}
      <V4Banner
        icon={<Mail aria-hidden />}
        actions={
          unsub.asking ? (
            <>
              <Button size="sm" variant="secondary" onClick={() => unsub.asking?.answer(true)}>
                Send
              </Button>
              <Button size="sm" variant="ghost" onClick={() => unsub.asking?.answer(false)}>
                Cancel
              </Button>
            </>
          ) : unsub.run ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={unsub.busy}
              onClick={() => void unsub.run?.()}
            >
              Unsubscribe
            </Button>
          ) : null
        }
      >
        {unsub.asking
          ? `Send an email saying “unsubscribe” to ${unsub.asking.to}?`
          : stats
            ? `${name}, ${stats.cadence}. You opened ${stats.opened} of the last ${stats.of}.`
            : name}
      </V4Banner>
    </>
  );
}

/** "Tomasz finished this at 14:20: “Answer Dana's two questions”" (58 a). */
export function FinishedLine({
  by,
  atMs,
  task,
  nowMs,
  onDone,
  onOpenTask,
}: {
  by: string;
  atMs: number;
  task: string;
  nowMs: number;
  /** Absent once the email is Done (it was archived first). */
  onDone?: () => void;
  onOpenTask?: () => void;
}) {
  useTimeRegion();
  const when = messageWhen(atMs, nowMs);
  const today = new Date(atMs).toDateString() === new Date(nowMs).toDateString();
  return (
    <V4Banner
      tone="done"
      icon={<ListChecks aria-hidden />}
      actions={
        <>
          {onDone ? (
            <Button size="sm" variant="secondary" onClick={onDone}>
              Also mark the email as Done
              <Kbd tone="inherit">e</Kbd>
            </Button>
          ) : null}
          {onOpenTask ? (
            <Button size="sm" variant="ghost" onClick={onOpenTask}>
              Open task
            </Button>
          ) : null}
        </>
      }
    >
      <b className="font-semibold">{by} finished this</b> {today ? "at" : "on"} {when}: “{task}”
    </V4Banner>
  );
}

/** "Couldn't download this email. Google's server timed out." with Retry. */
export function BodyErrorLine({ reason, onRetry }: { reason: string; onRetry?: () => void }) {
  return (
    <V4Banner
      tone="err"
      role="alert"
      icon={<AlertCircle aria-hidden />}
      actions={
        onRetry ? (
          <Button size="sm" variant="secondary" onClick={onRetry}>
            Retry
          </Button>
        ) : null
      }
    >
      Couldn't download this email. {reason}
    </V4Banner>
  );
}

/** Why the reader doubts the sender, in a few words (call 164). */
export function senderWarningReason(w: MailSenderWarning): string {
  if (w.kind === "auth") return "It failed the sender checks.";
  const contact = w.contact?.trim();
  return contact
    ? `The name matches your contact ${contact}, but the address is different.`
    : "The name matches one of your contacts, but the address is different.";
}

/** "This may not be who it says it's from." and why, one quiet line above the message
 *  (call 164): the warning's colour on the icon only, no banner. */
export function SenderWarningLine({ warning }: { warning: MailSenderWarning }) {
  return (
    <p
      data-reader-sender-warning={warning.kind}
      className="flex items-start gap-1.5 text-xs text-muted-foreground"
    >
      <AlertTriangle aria-hidden className="mt-px size-icon-sm shrink-0 text-warning" />
      <span>
        <span className="font-medium text-foreground">This may not be who it says it's from.</span>{" "}
        {senderWarningReason(warning)}
      </span>
    </p>
  );
}

// Mail v4's list states (specs/mail-v4.md §2; #empty, #loading, #first-sync,
// #error, #offline): a clear tab says so once, quietly, with what comes back next
// and three keys; loading draws skeleton rows shaped like real ones; the first sync
// shows its progress line with rows arriving under it; a failed read keeps the
// rows that loaded under a line with Retry (it never looks clear); offline keeps
// the cached rows under one line saying what waits.

import { AlertCircle, Clock3, RefreshCw, Reply, WifiOff } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";

import type { MailDensity } from "../engine/behavior";

/** A line at the list's head: amber-edged when something needs you. */
export function V4SystemLine({
  icon,
  warn = false,
  children,
  action,
  role = "status",
}: {
  icon: ReactNode;
  warn?: boolean;
  children: ReactNode;
  action?: ReactNode;
  role?: "status" | "alert";
}) {
  return (
    <div
      role={role}
      data-mail-line={warn ? "warn" : "info"}
      className={cn(
        "flex shrink-0 items-center gap-2 text-sm",
        warn
          ? "mx-(--panel-pad) mb-(--panel-pad) rounded-md border border-warning px-(--panel-pad) py-2 text-foreground [&>svg]:text-warning"
          : "border-b border-hairline px-(--panel-inset) py-2 text-muted-foreground",
      )}
    >
      {icon}
      <span className="min-w-0 flex-1">{children}</span>
      {action}
    </div>
  );
}

export function V4CouldntLoad({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <V4SystemLine
      warn
      role="alert"
      icon={<AlertCircle aria-hidden className="size-icon-sm shrink-0" />}
      action={
        onRetry ? (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Retry
          </Button>
        ) : null
      }
    >
      {text}
    </V4SystemLine>
  );
}

export function V4Offline({ text }: { text: string }) {
  return (
    <V4SystemLine warn icon={<WifiOff aria-hidden className="size-icon-sm shrink-0" />}>
      {text}
    </V4SystemLine>
  );
}

/** "Bringing in the last 90 days: 2,140 of 6,800" and its bar. */
export function V4FirstSync({ text, progress }: { text: ReactNode; progress: number | null }) {
  return (
    <V4SystemLine
      icon={<RefreshCw aria-hidden className="size-icon-sm shrink-0" />}
      action={
        progress === null ? null : (
          <span
            role="progressbar"
            aria-label="First sync"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            className="h-0.75 w-32 overflow-hidden rounded-full bg-state-active"
          >
            <span
              className="block h-full bg-primary"
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </span>
        )
      }
    >
      {text}
    </V4SystemLine>
  );
}

/** Skeleton rows shaped like real ones (#loading); `n` rows. */
export function V4SkeletonRows({ n = 9, density }: { n?: number; density: MailDensity }) {
  const oneLine = density !== "comfortable";
  return (
    <div aria-hidden data-mail-skeleton className="flex flex-col px-(--panel-pad)">
      {Array.from({ length: n }, (_, i) => {
        const w = (base: number, step: number, span: number) => `${base + ((i * step) % span)}%`;
        return oneLine ? (
          <div
            key={i}
            className={cn(
              "flex items-center gap-3 px-(--panel-pad)",
              density === "dense" ? "h-7" : "h-8",
            )}
          >
            <span className="h-2.5 w-28 rounded-sm bg-state-hover" />
            <span className="h-2.5 rounded-sm bg-state-hover" style={{ width: w(30, 13, 30) }} />
            <span className="flex-1" />
            <span className="h-2.5 w-10 rounded-sm bg-state-hover" />
          </div>
        ) : (
          <div key={i} className="flex items-start gap-3 px-(--panel-pad) py-2.5">
            <span className="m-1 size-5.5 shrink-0 rounded-full bg-state-hover" />
            <span className="flex min-w-0 flex-1 flex-col gap-2 pt-1">
              <span className="flex items-center">
                <span
                  className="h-2.5 rounded-sm bg-state-hover"
                  style={{ width: w(30, 13, 30) }}
                />
                <span className="flex-1" />
                <span className="h-2.5 w-10 rounded-sm bg-state-hover" />
              </span>
              <span className="h-2.5 rounded-sm bg-state-hover" style={{ width: w(55, 7, 30) }} />
              <span className="h-2.5 rounded-sm bg-state-hover" style={{ width: w(65, 5, 25) }} />
              {i % 3 === 0 ? <span className="h-5 w-20 rounded-sm bg-state-hover" /> : null}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export type V4ClearFacts = {
  /** The tab or place that is clear ("Personal"). */
  label: string;
  setAside: number | null;
  snoozed: number | null;
  /** The next snooze to come back: what, and when. */
  nextReturn: { what: string; when: string } | null;
  /** The next follow-up due. */
  nextFollowUp: { what: string; when: string } | null;
  /** In the tabbed Inbox: "] Next tab" is offered. */
  tabbed: boolean;
};

/** "Personal is clear" (#empty): shown once, quietly. */
export function V4ClearState({ facts }: { facts: V4ClearFacts }) {
  const waits = [
    facts.setAside ? `${facts.setAside} set aside` : null,
    facts.snoozed ? `${facts.snoozed} snoozed` : null,
  ].filter(Boolean);
  const line = (icon: ReactNode, what: string, when: string) => (
    <div className="flex items-center gap-2 rounded-md px-2 py-1 text-sm text-muted-foreground">
      {icon}
      <span className="min-w-0 flex-1 truncate">{what}</span>
      <span className="shrink-0 text-xs text-subtle-foreground tabular-nums">{when}</span>
    </div>
  );
  return (
    <div
      role="status"
      data-mail-clear
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-8 text-center"
    >
      <h3 className="font-display text-base font-semibold text-foreground">
        {facts.label} is clear
      </h3>
      <p className="text-sm text-muted-foreground">
        Nothing waits for you here.{waits.length > 0 ? ` ${waits.join(", ")}.` : ""}
      </p>
      {facts.nextReturn || facts.nextFollowUp ? (
        <div className="mt-1.5 flex w-88 flex-col gap-1.5 text-left">
          {facts.nextReturn
            ? line(
                <Clock3 aria-hidden className="size-icon-sm shrink-0" />,
                `Snooze returns: ${facts.nextReturn.what}`,
                facts.nextReturn.when,
              )
            : null}
          {facts.nextFollowUp
            ? line(
                <Reply aria-hidden className="size-icon-sm shrink-0" />,
                `Follow-up due: ${facts.nextFollowUp.what}`,
                facts.nextFollowUp.when,
              )
            : null}
        </div>
      ) : null}
      <div className="mt-2 flex flex-wrap justify-center gap-3.5 text-xs text-muted-foreground">
        <span className="flex items-center gap-1">
          <Kbd>g h</Kbd> Set aside
        </span>
        {facts.tabbed ? (
          <span className="flex items-center gap-1">
            <Kbd>]</Kbd> Next tab
          </span>
        ) : null}
        <span className="flex items-center gap-1">
          <Kbd>c</Kbd> New email
        </span>
      </div>
    </div>
  );
}

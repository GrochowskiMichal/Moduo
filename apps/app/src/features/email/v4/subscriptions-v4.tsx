// Subscriptions in Mail v4 (MV4-9, call 63 a, #subscriptions): reached only from the
// Newsletters tab's menu ("Manage subscriptions"), never the left panel. Every newsletter
// sender as a row in the v4 list's style: who, how often they write and how many you
// opened ("Weekly, opened 2 of 10"), and one Unsubscribe each. With v4 off, today's view
// (AC72).

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { initialsOf } from "@/lib/initials";
import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import { groupBySender, rowSender, type SenderGroup } from "../views/newsletter-groups";
import { SubscriptionsView } from "../views/subscriptions";

export type NewsletterFacts = { cadence: string; opened: number; of: number };

export type SubscriptionRow = {
  group: SenderGroup;
  cadence: string;
  opened: number;
  of: number;
};

const DAY = 86_400_000;

/** How often a sender writes, from the gaps between their emails. */
export function cadenceOf(dates: readonly number[]): string {
  if (dates.length < 2) return "Once so far";
  const sorted = [...dates].sort((a, b) => a - b);
  const gaps = sorted.slice(1).map((d, i) => d - sorted[i]!);
  const median = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)]!;
  if (median <= 1.5 * DAY) return "Daily";
  if (median <= 10 * DAY) return "Weekly";
  if (median <= 45 * DAY) return "Monthly";
  return "Now and then";
}

const CADENCE_WORDS: Record<string, string> = {
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
};

/** Each sender with how often they write and how many you opened; a fact the engine (or
 *  the lab) knows about a sender's newest email wins over what the rows show. */
export function subscriptionRows(
  rows: readonly MailThreadRow[],
  facts?: (threadId: string) => NewsletterFacts | null,
): SubscriptionRow[] {
  return groupBySender(rows).map((group) => {
    const mine = rows.filter(
      (r) => r.tab === "newsletters" && rowSender(r)?.email.toLowerCase() === group.email,
    );
    const known = mine.map((r) => facts?.(r.threadId)).find((f) => f);
    if (known)
      return {
        group,
        cadence: CADENCE_WORDS[known.cadence] ?? known.cadence,
        opened: known.opened,
        of: known.of,
      };
    return {
      group,
      cadence: cadenceOf(mine.map((r) => r.lastDateMs)),
      opened: mine.filter((r) => !r.unread).length,
      of: mine.length,
    };
  });
}

/** "Weekly, opened 2 of 10" */
export const subscriptionLine = (s: Pick<SubscriptionRow, "cadence" | "opened" | "of">) =>
  `${s.cadence}, opened ${s.opened} of ${s.of}`;

function SubscriptionItem({
  s,
  done,
  onUnsubscribe,
}: {
  s: SubscriptionRow;
  done: boolean;
  onUnsubscribe: () => void;
}) {
  const name = s.group.name || s.group.email;
  return (
    <li
      data-subscription={s.group.email}
      className="flex items-start gap-3 rounded-md px-(--panel-pad) py-2.5 hover:bg-state-hover"
    >
      <span className="flex shrink-0 p-1">
        <span
          aria-hidden
          data-label="gray"
          className="flex size-5.5 items-center justify-center rounded-full bg-label-fill text-3xs leading-none font-semibold text-foreground"
        >
          {initialsOf(name)}
        </span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-3">
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
            {name}
          </span>
          <Button
            size="sm"
            variant="secondary"
            disabled={done}
            onClick={onUnsubscribe}
            aria-label={`Unsubscribe from ${name}`}
          >
            {done ? "Unsubscribed" : "Unsubscribe"}
          </Button>
        </span>
        <span className="truncate text-sm text-muted-foreground">{subscriptionLine(s)}</span>
      </span>
    </li>
  );
}

export function V4Subscriptions({
  rows,
  facts,
  unsubscribed,
  onUnsubscribe,
}: {
  rows: readonly MailThreadRow[];
  facts?: (threadId: string) => NewsletterFacts | null;
  unsubscribed?: ReadonlySet<string>;
  onUnsubscribe: (group: SenderGroup) => void;
}) {
  const list = subscriptionRows(rows, facts);
  return (
    <div data-mail-subscriptions className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-(--row-h) shrink-0 items-center pr-(--panel-pad) pb-2 pl-(--panel-inset)">
        <h2 className="font-display text-lg font-semibold text-foreground">Subscriptions</h2>
      </div>
      {list.length === 0 ? (
        <div
          role="status"
          className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-8 text-center"
        >
          <h3 className="font-display text-base font-semibold text-foreground">No subscriptions</h3>
          <p className="text-sm text-muted-foreground">Newsletters you get show up here.</p>
        </div>
      ) : (
        <ul aria-label="Subscriptions" className="pane-scroll min-h-0 flex-1 overflow-y-auto">
          {list.map((s) => (
            <SubscriptionItem
              key={s.group.email}
              s={s}
              done={unsubscribed?.has(s.group.email) ?? false}
              onUnsubscribe={() => onUnsubscribe(s.group)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

/** The page's Subscriptions: v4's rows, or today's view with v4 off (AC72). */
export function SubscriptionsSlot(p: {
  v4: boolean;
  /** The mailto unsubscribe's question, above the list. */
  confirm?: ReactNode;
  rows: readonly MailThreadRow[];
  nowMs: number;
  facts?: (threadId: string) => NewsletterFacts | null;
  unsubscribed?: ReadonlySet<string>;
  onUnsubscribe: (group: SenderGroup) => void;
  onDoneAll: (group: SenderGroup) => void;
}) {
  if (p.v4)
    return (
      <>
        {p.confirm}
        <V4Subscriptions
          rows={p.rows}
          facts={p.facts}
          unsubscribed={p.unsubscribed}
          onUnsubscribe={p.onUnsubscribe}
        />
      </>
    );
  return (
    <div className="pane-scroll min-h-0 flex-1 overflow-y-auto">
      {p.confirm}
      <SubscriptionsView
        rows={p.rows}
        nowMs={p.nowMs}
        unsubscribed={p.unsubscribed}
        onUnsubscribe={p.onUnsubscribe}
        onDoneAll={p.onDoneAll}
      />
    </div>
  );
}

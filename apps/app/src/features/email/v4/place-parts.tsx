// What Mail v4's places draw beside their rows (specs/mail-v4.md §12; #sent, #recent,
// 2a:places-empty, 2a:places-backfill): the line under a place's header (Sent's Send
// again, Recently seen's "What you opened lately"), each place's empty line, and the end
// of an account's Archive with what isn't on this computer and Load more history.

import { Clock3, History, Send } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Progress } from "@/components/ui/progress";
import type { MailAccount } from "@/lib/runtime.types.mail-engine";

import { keyText } from "./keys-platform";
import { V4SystemLine } from "./mail-list-states";
import { backfillLines, PLACE_EMPTY, type V4PlaceKey } from "./places-model";

/** The line under the header, where the frame draws one; a place's own note (the
 *  Outbox's "Sends while Moduo is open on this computer", D11) otherwise. */
export function V4PlaceLine({ place, note }: { place: V4PlaceKey | null; note?: string | null }) {
  if (note)
    return (
      <V4SystemLine icon={<Clock3 aria-hidden className="size-icon-sm shrink-0" />}>
        {note}
      </V4SystemLine>
    );
  if (place === "sent")
    return (
      <V4SystemLine icon={<Send aria-hidden className="size-icon-sm shrink-0" />}>
        Send again opens a copy as a new draft: the monthly report, an invoice reminder.
      </V4SystemLine>
    );
  if (place === "recent")
    return (
      <V4SystemLine
        icon={<History aria-hidden className="size-icon-sm shrink-0" />}
        action={<Kbd>g r</Kbd>}
      >
        What you opened lately, wherever it went
      </V4SystemLine>
    );
  return null;
}

/** A place's own empty line: "Nothing snoozed", then the key and what it does. */
export function V4PlaceEmpty({ place }: { place: V4PlaceKey }) {
  const e = PLACE_EMPTY[place];
  return (
    <div
      role="status"
      data-place-empty={place}
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-8 text-center"
    >
      <h3 className="font-display text-base font-semibold text-foreground">{e.title}</h3>
      <p className="text-sm text-muted-foreground">
        {e.key ? (
          <>
            <Kbd>{keyText(e.key)}</Kbd>{" "}
          </>
        ) : null}
        {e.line}
      </p>
    </div>
  );
}

/** One account's end of Archive: what isn't here, how far it's come, Load more history. */
function AccountHistory({
  account,
  nowMs,
  named,
  onLoadMore,
}: {
  account: MailAccount;
  nowMs: number;
  named: boolean;
  onLoadMore?: (accountId: string) => void;
}) {
  const lines = backfillLines(account, nowMs, named);
  if (!lines) return null;
  return (
    <div
      data-archive-history={account.id}
      className="flex flex-col items-center gap-2 p-4 text-muted-foreground"
    >
      <p className="text-sm">{lines.missing}</p>
      {lines.progress !== null ? (
        <Progress
          value={Math.round(lines.progress * 100)}
          max={100}
          label="History coming in"
          size="sm"
          className="w-64"
        />
      ) : null}
      {lines.bringing ? <span className="text-xs tabular-nums">{lines.bringing}</span> : null}
      {onLoadMore ? (
        <Button variant="secondary" size="sm" onClick={() => onLoadMore(account.id)}>
          Load more history
        </Button>
      ) : null}
    </div>
  );
}

/** The end of Archive for every account it shows whose older mail isn't here (AC60);
 *  with more than one, each names its account. */
export function V4ArchiveHistory({
  accounts,
  nowMs,
  onLoadMore,
}: {
  accounts: readonly MailAccount[];
  nowMs: number;
  onLoadMore?: (accountId: string) => void;
}) {
  const shown = accounts.filter((a) => backfillLines(a, nowMs));
  if (shown.length === 0) return null;
  return (
    <>
      {shown.map((a) => (
        <AccountHistory
          key={a.id}
          account={a}
          nowMs={nowMs}
          named={shown.length > 1}
          onLoadMore={onLoadMore}
        />
      ))}
    </>
  );
}

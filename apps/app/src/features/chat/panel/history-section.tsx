// A channel's quiet history of every change (AC15.5): who did what, newest
// first, six lines until "Show all". It lives in the Channel settings dialog
// (call 8); Details no longer lists it.

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { FeedItem } from "@/components/ui/feed";
import { GroupHeader } from "@/components/ui/group-header";
import { formatAge, formatStamp } from "@/lib/time-format";

import { useCrew } from "../../anw/di-names";
import { spineActivityLine, spineActorName } from "../../spine/activity";
import type { ChatHistoryEntry, ChatPerson } from "../model";

/** History shows this many lines until "Show all". */
const HISTORY_FIRST = 6;

export function HistorySection({
  history,
  selfId,
  personOf,
}: {
  history: readonly ChatHistoryEntry[] | null;
  selfId: string;
  personOf: (id: string) => ChatPerson | undefined;
}) {
  const [all, setAll] = useState(false);
  const crew = useCrew();
  const shown = history && !all ? history.slice(0, HISTORY_FIRST) : history;
  return (
    <section className="flex flex-col gap-0.5" aria-label="History">
      <GroupHeader as="h3" label="History" />
      {history === null ? (
        <p className="px-2 text-sm text-subtle-foreground">Loading…</p>
      ) : history.length === 0 ? (
        <p className="px-2 text-sm text-subtle-foreground">No changes yet.</p>
      ) : (
        <div className="flex flex-col gap-1.5 px-2" data-slot="details-history">
          {shown?.map((entry) => {
            const name = spineActorName(
              {
                ...entry,
                // A person's current name, when they're still here.
                actorLabel:
                  (entry.actorId ? personOf(entry.actorId)?.name : null) ?? entry.actorLabel,
              },
              selfId,
              crew,
            );
            return (
              <FeedItem
                key={entry.id}
                data-op={entry.op}
                time={formatAge(entry.createdAt)}
                timeTitle={formatStamp(entry.createdAt)}
              >
                <b>{name}</b> {spineActivityLine(entry)}
              </FeedItem>
            );
          })}
          {history.length > HISTORY_FIRST ? (
            <Button
              variant="ghost"
              size="sm"
              className="-ml-2.5 self-start text-muted-foreground"
              onClick={() => setAll((v) => !v)}
            >
              {all ? "Show less" : `Show all ${history.length}`}
            </Button>
          ) : null}
        </div>
      )}
    </section>
  );
}

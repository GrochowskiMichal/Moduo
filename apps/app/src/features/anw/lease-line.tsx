/**
 * The lease line (ANW-6, specs/anw-v1.md AC9): on a task's panel and an
 * event's popover, who holds the item's lease and for how long, in one quiet
 * line beside the agent session line (decision 52's style): "D.I. Anna ·
 * 12 min left". Read live through the runtime's ANW port; the minutes move on
 * once a minute; nothing renders while ANW is off, without a live lease, or
 * once the lease has run out (the reaper frees it within a minute, AC8).
 */

import type { AnwLeaseEntityType } from "@contracts/vocabularies";
import { useEffect, useState } from "react";

import type { AnwRuntime, ItemLease } from "../../lib/runtime.types.anw";
import { cn } from "../../lib/utils";
import { AgentAvatar } from "./agent-avatar";
import { useAnw } from "./use-anw";

export type LeaseReads = Pick<AnwRuntime, "itemLease" | "watchLease">;

const MINUTE_MS = 60_000;

/** "D.I. Anna · 12 min left" (whole minutes, rounded up), or null once it has run out. */
export function leaseLineText(lease: ItemLease, nowMs: number): string | null {
  const left = Date.parse(lease.expiresAt) - nowMs;
  if (!(left > 0)) return null;
  return `${lease.holderName ?? "a D.I."} · ${Math.ceil(left / MINUTE_MS)} min left`;
}

type Answer = { key: string; lease: ItemLease | null; now: number };

/**
 * The item's live lease and the time it was last looked at: re-read on every
 * change the feed reports, the clock moved on once a minute while a lease is
 * held. Null while off, while the first read is out, and for another item's answer.
 */
function useItemLease(
  anw: LeaseReads | null | undefined,
  workspaceId: string,
  entityType: AnwLeaseEntityType,
  entityId: string,
  enabled: boolean,
): Answer | null {
  const key = `${workspaceId}:${entityType}:${entityId}`;
  const [answer, setAnswer] = useState<Answer | null>(null);

  useEffect(() => {
    if (!enabled || !anw) return;
    let active = true;
    let seq = 0;
    const read = () => {
      const mine = ++seq;
      anw.itemLease(workspaceId, entityType, entityId).then(
        (lease) => {
          if (active && mine === seq) setAnswer({ key, lease, now: Date.now() });
        },
        () => {
          // A failed read keeps the last answer; the next change reads again.
        },
      );
    };
    read();
    const stop = anw.watchLease(workspaceId, entityType, entityId, read);
    return () => {
      active = false;
      stop();
    };
  }, [anw, workspaceId, entityType, entityId, enabled, key]);

  const held = enabled && answer?.key === key && answer.lease !== null;
  useEffect(() => {
    if (!held) return;
    const id = window.setInterval(
      () => setAnswer((prev) => (prev ? { ...prev, now: Date.now() } : prev)),
      MINUTE_MS,
    );
    return () => window.clearInterval(id);
  }, [held]);

  return enabled && answer?.key === key ? answer : null;
}

export function LeaseLine({
  runtime,
  workspaceId,
  entityType,
  entityId,
  className,
}: {
  runtime: { anw: LeaseReads } | null | undefined;
  workspaceId: string;
  entityType: AnwLeaseEntityType;
  entityId: string;
  className?: string;
}) {
  const { enabled } = useAnw();
  const answer = useItemLease(runtime?.anw, workspaceId, entityType, entityId, enabled);
  const lease = answer?.lease ?? null;
  const text = lease && answer ? leaseLineText(lease, answer.now) : null;
  if (!lease || !text) return null;
  return (
    <div
      data-slot="lease-line"
      className={cn(
        "flex min-w-0 items-center gap-1.5 font-sans text-xs text-muted-foreground",
        className,
      )}
    >
      {/* CREW-3: the holder's face in its colour; a removed one, the "D.I." avatar. */}
      <AgentAvatar di diId={lease.diId} name={lease.holderName ?? "D.I."} />
      <span className="min-w-0 truncate">{text}</span>
    </div>
  );
}

// "Forward to…" (chat final, call 10): pick the conversation, then, when
// people there couldn't read this one, Move's audience warning first ("2
// people who aren't in Founders will see this", CH55). The forward itself is
// a quoted card of the message, with a link back (./forward.ts).

import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import { audienceWarning } from "../dialogs/move-dialog";
import type { ChatChannel } from "../model";

export type ForwardStep =
  { step: "pick" } | { step: "confirm"; target: ChatChannel; targetTitle: string; newly: number };

export function ForwardDialog({
  open,
  onOpenChange,
  sourceTitle,
  targets,
  step,
  busy,
  onPick,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sourceTitle: string;
  targets: (query: string) => { channel: ChatChannel; title: string }[];
  step: ForwardStep;
  busy: boolean;
  onPick: (target: ChatChannel, title: string) => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md gap-4" data-slot="forward-dialog">
        {!open ? null : step.step === "confirm" ? (
          <div className="flex flex-col gap-3">
            <DialogHeader>
              <DialogTitle>Forward to {step.targetTitle}?</DialogTitle>
              <DialogDescription>{audienceWarning(step.newly, sourceTitle)}.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="button" size="sm" disabled={busy} onClick={onConfirm} autoFocus>
                Forward
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <ForwardPicker targets={targets} busy={busy} onPick={onPick} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ForwardPicker({
  targets,
  busy,
  onPick,
}: {
  targets: (query: string) => { channel: ChatChannel; title: string }[];
  busy: boolean;
  onPick: (target: ChatChannel, title: string) => void;
}) {
  const [query, setQuery] = useState("");
  const shown = useMemo(() => targets(query), [targets, query]);
  return (
    <div className="flex flex-col gap-3">
      <DialogHeader>
        <DialogTitle>Forward to…</DialogTitle>
        <DialogDescription>
          It posts there as a quote, with a link back that opens for people who can read this
          conversation.
        </DialogDescription>
      </DialogHeader>
      <Input
        aria-label="Find a conversation"
        placeholder="Find a conversation"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && shown[0] && !busy) {
            e.preventDefault();
            onPick(shown[0].channel, shown[0].title);
          }
        }}
        autoFocus
      />
      {shown.length === 0 ? (
        <p className="px-2 text-sm text-subtle-foreground">No conversation matches.</p>
      ) : (
        <ul className="flex max-h-80 flex-col gap-px overflow-y-auto" aria-label="Conversations">
          {shown.map(({ channel, title }) => (
            <li key={channel.id}>
              <button
                type="button"
                disabled={busy}
                onClick={() => onPick(channel, title)}
                className={cn(
                  "flex h-(--row-h-sm) w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm outline-none",
                  "hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                )}
              >
                <span className="min-w-0 flex-1 truncate text-foreground">{title}</span>
                {channel.isPrivate && channel.kind === "channel" ? (
                  <span className="shrink-0 text-xs text-subtle-foreground">Private</span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

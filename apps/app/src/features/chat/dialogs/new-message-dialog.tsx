// "New message" (call 11, prototype round 6 frame 7 "a"; ⌘N in Chat, call 27):
// a person search. Type a name, ↑↓ pick, ⏎ adds them to To; ⏎ on an empty
// field (or Open) goes to the direct message with everyone picked, the one you
// already have if there is one. Up to nine people with you. Picking only
// yourself offers "Capture a note" instead (§1: no notes-to-self conversations).

import { type KeyboardEvent, useState } from "react";

import { PersonAvatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";

import type { ChatPerson } from "../model";
import { DM_MAX_OTHERS, dmIntent, pickable } from "../panel/details-model";

/** How many people the search lists at once. */
const OFFERS = 8;

const errorText = (err: unknown) =>
  err instanceof Error && err.message ? err.message : "That didn't work. Try again.";

export type NewMessageDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selfId: string;
  /** Everyone you could write to (the workspace's people). */
  people: readonly ChatPerson[];
  onOpenDm: (userIds: string[]) => Promise<void>;
  onCaptureNote: () => void;
};

export function NewMessageDialog(props: NewMessageDialogProps) {
  const { open, onOpenChange } = props;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md gap-4" data-slot="new-message">
        {/* Remounts on each open: an empty To every time. */}
        {open ? <NewMessageForm {...props} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function NewMessageForm({
  onOpenChange,
  selfId,
  people,
  onOpenDm,
  onCaptureNote,
}: NewMessageDialogProps) {
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  /** An arrow moved the highlight since the last pick or keystroke. */
  const [arrowed, setArrowed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const offers = pickable(people, picked, query, OFFERS);
  const intent = dmIntent(picked, selfId);
  const byId = new Map(people.map((p) => [p.userId, p]));
  const label = (p: ChatPerson | undefined, id: string) =>
    id === selfId ? `${p?.name ?? "You"} (you)` : (p?.name ?? "Member");

  const add = (userId: string) => {
    setPicked((prev) => [...prev, userId]);
    setQuery("");
    setActive(0);
    setArrowed(false);
    setError(null);
  };

  const go = () => {
    if (busy) return;
    if (intent.kind === "self") {
      onOpenChange(false);
      onCaptureNote();
      return;
    }
    if (intent.kind !== "open") return;
    setBusy(true);
    setError(null);
    void onOpenDm(intent.userIds)
      .then(() => onOpenChange(false))
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setBusy(false));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const by = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => Math.max(0, Math.min(offers.length - 1, i + by)));
      setArrowed(true);
    } else if (e.key === "Enter") {
      e.preventDefault();
      // ⏎ adds the highlighted person after a search, an arrow, or before anyone
      // is picked; otherwise it goes to the direct message.
      const offer = offers[active];
      if (offer && (query.trim() || arrowed || picked.length === 0)) add(offer.userId);
      else if (!query.trim()) go();
    } else if (e.key === "Backspace" && !query && picked.length > 0) {
      setPicked((prev) => prev.slice(0, -1));
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>New message</DialogTitle>
        <DialogDescription className="sr-only">
          Find one or more people and go to your direct message with them.
        </DialogDescription>
      </DialogHeader>
      <div
        className={cn(
          "flex min-h-(--ctrl-h) flex-wrap items-center gap-1 rounded-md border border-input px-2 py-1",
          "focus-within:ring-2 focus-within:ring-ring",
        )}
      >
        <label htmlFor="new-message-to" className="pe-1 text-sm text-muted-foreground">
          To
        </label>
        {picked.map((userId) => {
          const p = byId.get(userId);
          return (
            <Chip
              key={userId}
              shape="full"
              icon={
                <PersonAvatar
                  name={p?.name ?? "Member"}
                  id={userId}
                  src={p?.avatarUrl}
                  size="icon"
                />
              }
              onRemove={() => setPicked((prev) => prev.filter((x) => x !== userId))}
              removeLabel={`Remove ${p?.name ?? "them"}`}
            >
              {label(p, userId)}
            </Chip>
          );
        })}
        <input
          id="new-message-to"
          autoFocus
          value={query}
          autoComplete="off"
          aria-controls="new-message-people"
          placeholder={picked.length === 0 ? "Type a name" : undefined}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setArrowed(false);
          }}
          onKeyDown={onKeyDown}
          className="min-w-24 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-subtle-foreground"
        />
      </div>
      {offers.length > 0 ? (
        <ul
          id="new-message-people"
          aria-label="People"
          className="flex max-h-64 flex-col gap-px overflow-auto"
        >
          {offers.map((p, i) => (
            <li key={p.userId}>
              <button
                type="button"
                data-person={p.userId}
                data-active={i === active ? "" : undefined}
                onMouseEnter={() => setActive(i)}
                onClick={() => add(p.userId)}
                className={cn(
                  "flex h-(--row-h-sm) w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm outline-none",
                  "hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-ring",
                  i === active && "bg-state-hover",
                )}
              >
                <PersonAvatar name={p.name} id={p.userId} src={p.avatarUrl} size="icon" />
                <span className="min-w-0 truncate">{label(p, p.userId)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : query.trim() ? (
        <p className="px-2 text-sm text-subtle-foreground">No one by that name.</p>
      ) : null}
      {intent.kind === "self" ? (
        <p className="text-sm text-muted-foreground" data-slot="dm-self">
          A conversation with only yourself is a note. Capture one instead.
        </p>
      ) : intent.kind === "too-many" ? (
        <p className="text-sm text-destructive">
          A direct message holds up to {DM_MAX_OTHERS + 1} people. Make a channel instead.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        {intent.kind === "self" ? (
          <Button type="button" size="sm" onClick={go}>
            Capture a note
          </Button>
        ) : (
          <Button type="button" size="sm" disabled={busy || intent.kind !== "open"} onClick={go}>
            Open
            <Kbd>⏎</Kbd>
          </Button>
        )}
      </DialogFooter>
    </div>
  );
}

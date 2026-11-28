// Schedule (⇧C) asks first (specs/mail-v4.md §9, AC48; a proposed call): the event's
// guests get Calendar's invitation the moment it's created (Google emails them at once),
// so nothing is created until you see who is invited. The newest message's people are
// checked; anyone else on the conversation is listed unchecked, addresses outside your
// accounts' domains are marked, and past ten the rest fold into "+N more". Create and
// invite (↵) or Create without guests; Esc leaves it.

import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import type { MailThread } from "@/lib/runtime.types.mail-engine";

import { isOwnDomain } from "./panel-model";

export type V4Guest = { email: string; name?: string };
export type V4GuestPick = V4Guest & { outside: boolean; checked: boolean };

/** How many guests show one by one; the rest fold into "+N more". */
export const GUESTS_SHOWN = 10;

/**
 * Everyone on the conversation but you, once each, newest message first: its people
 * checked, the rest unchecked (the ones past the first ten too).
 */
export function guestPicks(
  thread: Pick<MailThread, "messages"> | null,
  self: readonly string[],
): V4GuestPick[] {
  const mine = new Set(self.map((x) => x.toLowerCase()));
  const messages = [...(thread?.messages ?? [])].reverse();
  const out = new Map<string, V4GuestPick>();
  messages.forEach((m, i) => {
    for (const p of [m.from, ...m.to, ...m.cc]) {
      const email = p.email.trim().toLowerCase();
      if (!email || mine.has(email) || out.has(email)) continue;
      const name = p.name?.trim();
      out.set(email, {
        email,
        ...(name ? { name } : {}),
        outside: !isOwnDomain(email, self),
        checked: i === 0,
      });
    }
  });
  return [...out.values()].map((g, i) => (i < GUESTS_SHOWN ? g : { ...g, checked: false }));
}

export function V4ScheduleConfirm({
  subject,
  picks,
  onCreate,
  onClose,
}: {
  subject: string;
  picks: readonly V4GuestPick[];
  /** The checked guests (none for Create without guests). */
  onCreate: (guests: V4GuestPick[]) => void;
  onClose: () => void;
}) {
  const [checked, setChecked] = useState(
    () => new Set(picks.filter((p) => p.checked).map((p) => p.email)),
  );
  const shown = picks.slice(0, GUESTS_SHOWN);
  const rest = picks.slice(GUESTS_SHOWN);
  const restOn = rest.length > 0 && rest.every((p) => checked.has(p.email));
  const toggle = (emails: string[], on: boolean) =>
    setChecked((s) => {
      const next = new Set(s);
      for (const e of emails) {
        if (on) next.add(e);
        else next.delete(e);
      }
      return next;
    });
  const create = () => onCreate(picks.filter((p) => checked.has(p.email)));
  return (
    <Popover open onOpenChange={(open) => (open ? null : onClose())}>
      <PopoverAnchor className="absolute bottom-0 left-(--panel-pad) h-0 w-0" />
      <PopoverContent
        align="start"
        className="flex w-80 flex-col gap-3 p-3"
        aria-label="Schedule"
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.target instanceof HTMLButtonElement) return;
          e.preventDefault();
          create();
        }}
      >
        <div className="flex flex-col gap-0.5">
          <h3 className="text-sm font-medium text-foreground">Invite to “{subject}”</h3>
          <p className="text-xs text-muted-foreground">
            The people you check get Calendar's invitation when it's made.
          </p>
        </div>
        {picks.length ? (
          <ul aria-label="Guests" className="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
            {shown.map((p) => (
              <GuestRow
                key={p.email}
                label={p.name ? `${p.name}` : p.email}
                detail={p.name ? p.email : null}
                outside={p.outside}
                checked={checked.has(p.email)}
                onChange={(on) => toggle([p.email], on)}
              />
            ))}
            {rest.length ? (
              <GuestRow
                label={`+${rest.length} more`}
                detail={null}
                outside={false}
                checked={restOn}
                onChange={(on) =>
                  toggle(
                    rest.map((p) => p.email),
                    on,
                  )
                }
              />
            ) : null}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">No one else is on this conversation.</p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={create} disabled={checked.size === 0}>
            Create and invite
            <Kbd>↵</Kbd>
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onCreate([])}>
            Create without guests
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function GuestRow({
  label,
  detail,
  outside,
  checked,
  onChange,
}: {
  label: string;
  detail: string | null;
  outside: boolean;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <li>
      <label
        htmlFor={id}
        className="-mx-1 flex min-h-(--row-h-sm) cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-sm text-foreground transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-hover"
      >
        <Checkbox
          id={id}
          checked={checked}
          onCheckedChange={(v) => onChange(v === true)}
          aria-label={label}
        />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate">{label}</span>
          {detail ? (
            <span className="truncate text-xs text-subtle-foreground">{detail}</span>
          ) : null}
        </span>
        {outside ? <span className="shrink-0 text-2xs text-subtle-foreground">outside</span> : null}
      </label>
    </li>
  );
}

// Send later (CF-8, call 14; round 6 frame 9 a2): the chevron half of the
// split Send button. Its menu offers Tomorrow 9:00, Monday 9:00 and "Pick a
// date and time…", every time in the sender's own zone (Time & region). ⏎
// still sends now; this is the one way to send later.

import { CalendarClock, ChevronUp, Clock } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useTimeRegion } from "@/lib/time-region";
import { cn } from "@/lib/utils";

import { LATER_HORIZON_MS, laterRefusal, localValue, pickedInstant } from "../catchup/later-times";
import { clockTime, sendLaterChoices } from "./send-later-times";

/** Why the chevron can't be used now (null: it can). */
export function sendLaterBlocked(args: { hasText: boolean; hasFiles: boolean }): string | null {
  if (args.hasFiles) return "Send later works for messages without files";
  if (!args.hasText) return "Write a message to send it later";
  return null;
}

export function SendLaterMenu({
  ready,
  blocked,
  onPick,
  onClosed,
}: {
  /** The Send half is lit (the chevron shares its fill). */
  ready: boolean;
  /** Why it can't be used now (the tooltip), or null. */
  blocked: string | null;
  /** The instant chosen. */
  onPick: (at: Date) => void;
  /** The menu or the picker closed without a choice: back to the text. */
  onClosed?: () => void;
}) {
  const region = useTimeRegion();
  const zone = region.timeZone;
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  // The times are taken when the menu opens (a menu left open doesn't drift).
  const [now, setNow] = useState(() => new Date());
  const choices = useMemo(() => sendLaterChoices(now, zone), [now, zone]);

  return (
    <>
      <DropdownMenu
        modal={false}
        open={open}
        onOpenChange={(o) => {
          if (o) setNow(new Date());
          setOpen(o);
        }}
      >
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Send later"
            title={blocked ?? "Send later"}
            disabled={!!blocked}
            data-slot="send-later"
            // Keep the caret in the text while the menu opens.
            onMouseDown={(e) => e.preventDefault()}
            className={cn(
              "grid h-(--ctrl-h-sm) w-5 shrink-0 place-items-center rounded-l-none rounded-r-md transition-colors duration-(--motion-fade) ease-(--ease-out) disabled:pointer-events-none",
              ready
                ? "text-primary-foreground hover:bg-primary-foreground/15 data-[state=open]:bg-primary-foreground/15"
                : "text-muted-foreground hover:bg-state-active hover:text-foreground data-[state=open]:bg-state-active",
            )}
          >
            <ChevronUp aria-hidden className="size-icon-xs" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="end"
          className="w-60"
          // Back to the text (the picker, when it opens, takes focus after).
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            onClosed?.();
          }}
        >
          <DropdownMenuLabel>Send later</DropdownMenuLabel>
          {choices.map((c) => (
            <DropdownMenuItem key={c.id} onSelect={() => onPick(c.at)}>
              <Clock aria-hidden className="size-icon-sm" />
              {c.label}
              <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                {clockTime(c.at, zone, region.hour12)}
              </span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setPicking(true)}>
            <CalendarClock aria-hidden className="size-icon-sm" />
            Pick a date and time…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <PickTimeDialog
        open={picking}
        start={choices[0]?.at ?? now}
        onPick={(at) => {
          setPicking(false);
          onPick(at);
        }}
        onClose={() => {
          setPicking(false);
          onClosed?.();
        }}
      />
    </>
  );
}

/** "Pick a date and time…": a time in the person's zone, in the future, within a year. */
export function PickTimeDialog({
  open,
  start,
  onPick,
  onClose,
}: {
  open: boolean;
  /** What the field opens on (Tomorrow 9:00). */
  start: Date;
  onPick: (at: Date) => void;
  onClose: () => void;
}) {
  const region = useTimeRegion();
  const zone = region.timeZone;
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!open) return;
    setNow(new Date());
    setValue(localValue(start, zone));
    setError(null);
  }, [open, start, zone]);

  const submit = () => {
    const at = pickedInstant(value, zone);
    const why = laterRefusal(at, new Date());
    if (why || !at) {
      setError(why);
      return;
    }
    onPick(at);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="max-w-sm" data-slot="send-later-dialog">
        <DialogHeader>
          <DialogTitle>Send later</DialogTitle>
          <DialogDescription>It goes at this time on your clock ({zone}).</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-2"
          // Our own words for a past or far time, not the browser's bubble.
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Input
            autoFocus
            type="datetime-local"
            aria-label="Date and time"
            value={value}
            min={localValue(now, zone)}
            max={localValue(new Date(now.getTime() + LATER_HORIZON_MS), zone)}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
          />
          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Back
            </Button>
            <Button type="submit" size="sm">
              Schedule
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

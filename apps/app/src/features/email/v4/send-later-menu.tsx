// Send later's picker (specs/mail-v4.md §6, 17 b; #send-later): it opens beside its
// button with Tonight 18:00, Tomorrow 9:00, Monday 9:00 and Pick a time…, then states
// the condition. The composer's Send later hands the choice to the compose port's
// `scheduleSend`; the Outbox's Change time (MV4-7) opens the same picker. Times read
// on the person's clock (Settings → Time & region).

import { Clock3 } from "lucide-react";
import { type ReactNode, useState } from "react";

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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { formatDate, formatTime } from "@/lib/time-format";

export const SEND_LATER_CONDITION =
  "Sends while Moduo is open on this computer. If it's closed or asleep then, it sends when Moduo next opens and says it was late.";

const clock = (ms: number) => formatTime(ms);
const weekday = (ms: number) => new Date(ms).toLocaleDateString(undefined, { weekday: "short" });
const dayMonth = (ms: number, nowMs: number) => formatDate(ms, new Date(nowMs));

function at(base: Date, addDays: number, hour: number): number {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + addDays, hour, 0, 0, 0);
  return d.getTime();
}

export type SendLaterChoice = { id: string; label: string; when: string; atMs: number };

/** Before this hour, 9:00 today is still "this morning" (W20: just after midnight,
 *  "Tomorrow 9:00" would mean the day after). */
const EARLY_HOUR = 5;

/** This morning 9:00 (after midnight, before 5:00), tonight 18:00 (while it's still
 *  ahead), tomorrow 9:00 and the next Monday 9:00. */
export function sendLaterChoices(nowMs: number): SendLaterChoice[] {
  const now = new Date(nowMs);
  const out: SendLaterChoice[] = [];
  const early = now.getHours() < EARLY_HOUR;
  if (early) {
    const morning = at(now, 0, 9);
    out.push({ id: "morning", label: "This morning", when: clock(morning), atMs: morning });
  }
  const tonight = at(now, 0, 18);
  if (tonight - nowMs > 30 * 60_000)
    out.push({
      id: "tonight",
      label: early ? "This evening" : "Tonight",
      when: clock(tonight),
      atMs: tonight,
    });
  const tomorrow = at(now, 1, 9);
  out.push({
    id: "tomorrow",
    label: "Tomorrow",
    when: `${weekday(tomorrow)} ${clock(tomorrow)}`,
    atMs: tomorrow,
  });
  // The next Monday after tomorrow (tomorrow already covers a Monday tomorrow).
  let days = (8 - now.getDay()) % 7 || 7;
  if (days === 1) days = 8;
  const monday = at(now, days, 9);
  out.push({
    id: "monday",
    label: "Monday",
    when: `${dayMonth(monday, nowMs)}, ${clock(monday)}`,
    atMs: monday,
  });
  return out;
}

/** The value a `datetime-local` field takes for a moment, in local time. */
function localInput(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function PickTimeDialog(props: {
  open: boolean;
  title: string;
  nowMs: number;
  onOpenChange: (open: boolean) => void;
  onPick: (atMs: number) => void;
}) {
  const [value, setValue] = useState(() => localInput(at(new Date(props.nowMs), 1, 9)));
  const ms = new Date(value).getTime();
  const valid = Number.isFinite(ms) && ms > props.nowMs;
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{props.title}</DialogTitle>
          <DialogDescription>{SEND_LATER_CONDITION}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) props.onPick(ms);
          }}
        >
          <Input
            type="datetime-local"
            aria-label="When to send"
            value={value}
            min={localInput(props.nowMs)}
            onChange={(e) => setValue(e.target.value)}
          />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => props.onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid}>
              Schedule
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function V4SendLaterMenu(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nowMs: number;
  onPick: (atMs: number) => void;
  keyHint: ReactNode;
  /** The label's classes (it folds to the icon where the row is narrow). */
  labelClass?: string;
  /** The button's words: "Send later", or the Outbox's "Change time". */
  label?: string;
}) {
  const label = props.label ?? "Send later";
  const [picking, setPicking] = useState(false);
  const choices = sendLaterChoices(props.nowMs);
  return (
    <>
      <DropdownMenu open={props.open} onOpenChange={props.onOpenChange} modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={props.open}
            aria-label={label}
            className="gap-1.5 px-2"
          >
            <Clock3 aria-hidden />
            <span className={props.labelClass}>{label}</span>
            {props.keyHint}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side={props.label ? "bottom" : "top"}
          align="start"
          className="w-76"
          aria-label={label}
        >
          {choices.map((c) => (
            <DropdownMenuItem key={c.id} onSelect={() => props.onPick(c.atMs)}>
              <span className="flex-1">{c.label}</span>
              <span className="text-subtle-foreground tabular-nums">{c.when}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          {/* After the menu has closed and handed focus back, so the dialog keeps it. */}
          <DropdownMenuItem onSelect={() => requestAnimationFrame(() => setPicking(true))}>
            Pick a time…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <p className="px-2 py-1.5 text-xs text-muted-foreground">{SEND_LATER_CONDITION}</p>
        </DropdownMenuContent>
      </DropdownMenu>
      {picking ? (
        <PickTimeDialog
          open
          title={label}
          nowMs={props.nowMs}
          onOpenChange={setPicking}
          onPick={(ms) => {
            setPicking(false);
            props.onPick(ms);
          }}
        />
      ) : null}
    </>
  );
}

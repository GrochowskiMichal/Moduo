// Chat's Search, CF-9 (chat-final call 15): pick days of your own, beside the
// Filter button. The first click picks one day; a second click makes it a
// range. The pick lands in the link as Date ("Nov 1 to Nov 30"), where its
// chip in the filter bar shows and clears it like a preset.

import { CalendarRange } from "lucide-react";
import { useState } from "react";
import type { DateRange as DayPickerRange } from "react-day-picker";

import { Calendar } from "@/components/ui/calendar";
import { IconButton } from "@/components/ui/icon-button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import { type DateRange, pickedDays, pickedRange } from "./model";

/** The range classes on top of the calendar's single-day look. */
const RANGE_CLASSES = {
  range_middle:
    "[&>button]:bg-state-active [&>button]:text-foreground [&>button]:hover:bg-state-active",
};

export function DateRangeButton({
  value,
  onChange,
}: {
  /** The date filter now (a preset or days you picked). */
  value: DateRange | undefined;
  onChange: (next: DateRange) => void;
}) {
  const [open, setOpen] = useState(false);
  const days = pickedDays(value);
  const [draft, setDraft] = useState<DayPickerRange | undefined>(undefined);
  const selected = draft ?? (days ? { from: days.from, to: days.to } : undefined);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setDraft(undefined);
      }}
    >
      <PopoverTrigger asChild>
        <IconButton icon={CalendarRange} label="Pick dates" data-active={days ? "" : undefined} />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-auto p-0">
        <Calendar
          mode="range"
          selected={selected}
          defaultMonth={selected?.from}
          disabled={{ after: new Date() }}
          classNames={RANGE_CLASSES}
          onSelect={(range) => {
            setDraft(range);
            if (range?.from) onChange(pickedRange(range.from, range.to ?? range.from));
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

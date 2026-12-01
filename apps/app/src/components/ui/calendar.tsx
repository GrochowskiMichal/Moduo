import { ChevronLeft, ChevronRight } from "lucide-react";
import type * as React from "react";
import { DayPicker } from "react-day-picker";

import { useTimeRegion } from "@/lib/time-region";
import { cn } from "@/lib/utils";

/**
 * Token-routed calendar (react-day-picker v10). Selected day = bg-primary;
 * today = a quiet ring (NOT a chromatic fill, so it doesn't compete with the
 * selection); hover = bg-state-hover; outside-month days are muted. Used inside
 * DateField's popover. No raw color — all surfaces/accents via tokens. Weeks
 * start where Settings → Time & region says (TV-D14) unless a caller says.
 */
function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  ...props
}: React.ComponentProps<typeof DayPicker>) {
  const { weekStartsOn } = useTimeRegion();
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      weekStartsOn={weekStartsOn}
      className={cn("p-3", className)}
      classNames={{
        // The nav renders as a sibling of each month (react-day-picker v9+), so
        // it overlays the caption row of this positioned box (visual audit §C).
        months: "relative flex flex-col gap-4",
        month: "flex flex-col gap-3",
        month_caption: "relative flex h-7 items-center justify-center",
        caption_label: "font-display text-sm font-medium text-foreground",
        nav: "pointer-events-none absolute inset-x-0 top-0 flex h-7 items-center justify-between px-1",
        button_previous:
          "pointer-events-auto inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-hover hover:text-foreground disabled:opacity-40",
        button_next:
          "pointer-events-auto inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-hover hover:text-foreground disabled:opacity-40",
        month_grid: "w-full border-collapse",
        weekdays: "flex gap-0.5",
        weekday: "w-8 text-2xs font-normal text-muted-foreground",
        week: "mt-1 flex w-full gap-0.5",
        day: "relative p-0 text-center",
        day_button:
          "inline-flex size-8 items-center justify-center rounded-md text-sm font-normal text-foreground transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected:
          "[&>button]:bg-primary [&>button]:text-primary-foreground [&>button]:hover:bg-primary [&>button]:focus-visible:inset-ring-2 [&>button]:focus-visible:inset-ring-card",
        today: "[&>button]:ring-1 [&>button]:ring-ring",
        outside: "[&>button]:text-subtle-foreground",
        disabled: "[&>button]:pointer-events-none [&>button]:opacity-40",
        hidden: "invisible",
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation, className: chevronClassName }) =>
          orientation === "left" ? (
            <ChevronLeft className={cn("size-icon-sm", chevronClassName)} aria-hidden />
          ) : (
            <ChevronRight className={cn("size-icon-sm", chevronClassName)} aria-hidden />
          ),
      }}
      {...props}
    />
  );
}

export { Calendar };

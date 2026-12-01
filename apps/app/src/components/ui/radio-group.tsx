import { CircleIcon } from "lucide-react";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import type * as React from "react";

import { cn } from "@/lib/utils";

function RadioGroup({
  className,
  ...props
}: React.ComponentProps<typeof RadioGroupPrimitive.Root>) {
  return (
    <RadioGroupPrimitive.Root
      data-slot="radio-group"
      className={cn("grid gap-3", className)}
      {...props}
    />
  );
}

function RadioGroupItem({
  className,
  ...props
}: React.ComponentProps<typeof RadioGroupPrimitive.Item>) {
  return (
    <RadioGroupPrimitive.Item
      data-slot="radio-group-item"
      className={cn(
        "aspect-square size-4 shrink-0 rounded-full border border-border bg-input text-primary transition-colors outline-none",
        "data-[state=checked]:border-primary",
        "focus-visible:ring-2 focus-visible:ring-ring/50",
        "disabled:cursor-not-allowed disabled:opacity-50",
        "aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive",
        className,
      )}
      {...props}
    >
      <RadioGroupPrimitive.Indicator
        data-slot="radio-group-indicator"
        className="relative flex items-center justify-center"
      >
        <CircleIcon className="absolute top-1/2 left-1/2 size-2 -translate-x-1/2 -translate-y-1/2 fill-primary text-primary" />
      </RadioGroupPrimitive.Indicator>
    </RadioGroupPrimitive.Item>
  );
}

/**
 * A choice drawn as a tile: a title and a line under it, the whole tile the
 * radio (onboarding's O2 and O3, round-4). Tiles in one grid share a height
 * whether or not a line wraps: give the group `auto-rows-fr`.
 */
function RadioGroupTile({
  title,
  line,
  className,
  ...props
}: Omit<React.ComponentProps<typeof RadioGroupPrimitive.Item>, "title" | "children"> & {
  title: React.ReactNode;
  line?: React.ReactNode;
}) {
  return (
    <RadioGroupPrimitive.Item
      data-slot="radio-group-tile"
      className={cn(
        "flex h-full min-w-0 flex-col items-start justify-start gap-0.5 rounded-md border border-border bg-input px-3 py-2.5 text-left font-sans outline-none",
        "transition-[border-color,box-shadow] duration-(--motion-fade) ease-(--ease-out)",
        // The keyboard's mark is an outline: arrow keys check the tile they
        // focus, and the checked tile's inset ring would hide a focus ring.
        "hover:border-foreground/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring/50",
        "data-[state=checked]:border-foreground/40 data-[state=checked]:ring-1 data-[state=checked]:ring-inset data-[state=checked]:ring-foreground/40",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <span className="text-sm font-medium text-foreground">{title}</span>
      {line ? <span className="text-xs text-muted-foreground">{line}</span> : null}
    </RadioGroupPrimitive.Item>
  );
}

export { RadioGroup, RadioGroupItem, RadioGroupTile };

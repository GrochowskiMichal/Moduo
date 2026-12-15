import { CircleIcon } from "lucide-react";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import type * as React from "react";

import { cn } from "@/lib/utils";

import { SELECTED_OPTION } from "./selection";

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
        "focus-visible:ring-2 focus-visible:ring-ring",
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
 * whether or not a line wraps: give the group `auto-rows-fr`. `selected` is
 * the group's value matching this tile; it draws SELECTED_OPTION (R5).
 * `leading` (an avatar, a face) sits left of the title and line.
 */
function RadioGroupTile({
  title,
  line,
  leading,
  selected = false,
  className,
  ...props
}: Omit<React.ComponentProps<typeof RadioGroupPrimitive.Item>, "title" | "children"> & {
  title: React.ReactNode;
  line?: React.ReactNode;
  leading?: React.ReactNode;
  selected?: boolean;
}) {
  const text = (
    <>
      <span className="text-sm font-medium text-foreground">{title}</span>
      {line ? <span className="text-xs text-subtle-foreground">{line}</span> : null}
    </>
  );
  return (
    <RadioGroupPrimitive.Item
      data-slot="radio-group-tile"
      className={cn(
        "flex h-full min-w-0 flex-col items-start justify-start gap-0.5 rounded-md border border-border bg-input px-3 py-2.5 text-left font-sans outline-none",
        "transition-[background-color,border-color,box-shadow] duration-(--motion-fade) ease-(--ease-out)",
        // The keyboard's mark is an outline: arrow keys check the tile they
        // focus, and the selected tile's inset ring would hide a focus ring.
        // `outline-solid` is needed: `outline-none` sets Tailwind v4's
        // --tw-outline-style to none, and `outline-2` alone draws nothing.
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring/50",
        selected
          ? cn(SELECTED_OPTION, "hover:bg-state-selected-hover")
          : "hover:border-foreground/30",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      {leading ? (
        <span className="flex w-full min-w-0 items-center gap-3">
          {leading}
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">{text}</span>
        </span>
      ) : (
        text
      )}
    </RadioGroupPrimitive.Item>
  );
}

/**
 * A choice that draws its own content (a face thumbnail, a font named in
 * itself): the radio's semantics, arrow keys and roving focus, no dot. The
 * caller styles the checked state (`data-[state=checked]:`) and the focus ring.
 */
function RadioGroupChoice({
  className,
  ...props
}: React.ComponentProps<typeof RadioGroupPrimitive.Item>) {
  return (
    <RadioGroupPrimitive.Item
      data-slot="radio-group-choice"
      className={cn("outline-none disabled:cursor-not-allowed disabled:opacity-50", className)}
      {...props}
    />
  );
}

export { RadioGroup, RadioGroupChoice, RadioGroupItem, RadioGroupTile };

import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type * as React from "react";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  cn(
    "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap",
    "rounded-md font-display text-base font-medium",
    "transition-[color,background-color,border-color,box-shadow] duration-(--motion-fade) ease-(--ease-out) outline-none",
    // The ring is the accent at full strength (TH-2). The filled variants
    // (default, destructive) add an inner gap in the panel colour, or focus
    // would vanish into a fill of the ring's own colour.
    "focus-visible:ring-2 focus-visible:ring-ring",
    "disabled:pointer-events-none disabled:opacity-50",
    "aria-invalid:ring-2 aria-invalid:ring-destructive/40",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-icon-sm",
  ),
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground hover:bg-primary/90 active:bg-primary/80 focus-visible:inset-ring-2 focus-visible:inset-ring-card",
        // Neutral variants ride the state layer (tokens.css §5b): each hover
        // is one step up from its rest fill on every shade. The old
        // bg-secondary → hover:bg-accent pair was one grey on dark (a no-op).
        secondary: "bg-state-active text-foreground hover:bg-state-active-hover",
        // A toggle (aria-pressed) stays on the active step while on and
        // hovers one step up, so call sites never force a fill by className.
        outline:
          "border border-hairline bg-transparent text-foreground hover:bg-state-hover active:bg-state-active aria-pressed:bg-state-active aria-pressed:hover:bg-state-active-hover",
        ghost:
          "bg-transparent text-foreground hover:bg-state-hover active:bg-state-active aria-pressed:bg-state-active aria-pressed:hover:bg-state-active-hover",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90 focus-visible:inset-ring-2 focus-visible:inset-ring-card",
        link: "bg-transparent text-primary underline-offset-4 hover:underline",
      },
      // Size changes height (via --ctrl-h* below) + padding only; font stays
      // text-base across rungs so any two controls on a rung share a baseline.
      size: {
        sm: "px-2.5",
        md: "px-4",
        lg: "px-6 [&_svg:not([class*='size-'])]:size-icon",
        icon: "aspect-square px-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "md",
    },
  },
);

type ButtonProps = React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  };

function Button({
  className,
  variant = "default",
  size = "md",
  asChild = false,
  style,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";

  const sizeVar =
    size === "sm" ? "var(--ctrl-h-sm)" : size === "lg" ? "var(--ctrl-h-lg)" : "var(--ctrl-h)";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      style={{ height: sizeVar, ...(size === "icon" ? { width: sizeVar } : null), ...style }}
      {...props}
    />
  );
}

export type { ButtonProps };
export { Button, buttonVariants };

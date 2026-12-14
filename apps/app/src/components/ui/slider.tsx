import { Slider as SliderPrimitive } from "radix-ui";
import type * as React from "react";

import { cn } from "@/lib/utils";

/**
 * A single-value slider (shadcn's wrapper of Radix Slider). The track is the
 * state layer, the filled part and the thumb are the foreground, so it reads
 * the same on every accent. `thumbLabel` names the thumb, which is the element
 * screen readers announce (role="slider"). Arrow keys step, Page keys jump.
 */
function Slider({
  className,
  size = "default",
  track = "default",
  thumbLabel,
  thumbValueText,
  ...props
}: React.ComponentProps<typeof SliderPrimitive.Root> & {
  size?: "sm" | "default";
  /** `hue`: the track is the OKLCH hue circle (`--hue-track`) and has no filled part. */
  track?: "default" | "hue";
  /** Accessible name of the value, e.g. "Rainfall volume". */
  thumbLabel: string;
  /** What a screen reader announces instead of the raw number, e.g. "75%". */
  thumbValueText?: string;
}) {
  return (
    <SliderPrimitive.Root
      data-slot="slider"
      data-size={size}
      className={cn(
        "group/slider relative flex w-full touch-none items-center select-none",
        "data-[size=default]:h-5 data-[size=sm]:h-4",
        "data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
        className,
      )}
      {...props}
    >
      <SliderPrimitive.Track
        data-slot="slider-track"
        className={cn(
          "relative grow overflow-hidden rounded-full",
          track === "hue" ? "bg-(image:--hue-track)" : "bg-state-active",
          "group-data-[size=default]/slider:h-1.5 group-data-[size=sm]/slider:h-1",
        )}
      >
        <SliderPrimitive.Range
          data-slot="slider-range"
          className={cn("absolute h-full", track === "hue" ? "hidden" : "bg-foreground/85")}
        />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        data-slot="slider-thumb"
        aria-label={thumbLabel}
        aria-valuetext={thumbValueText}
        className={cn(
          "block rounded-full bg-foreground shadow-sm outline-none",
          // On the hue circle a ring in the panel colour keeps the thumb apart from every hue.
          track === "hue" && "ring-2 ring-card",
          "transition-transform duration-(--motion-fast) ease-(--ease-out) hover:scale-110 active:scale-95",
          "focus-visible:ring-2 focus-visible:ring-ring",
          "group-data-[size=default]/slider:size-3.5 group-data-[size=sm]/slider:size-3",
        )}
      />
    </SliderPrimitive.Root>
  );
}

export { Slider };

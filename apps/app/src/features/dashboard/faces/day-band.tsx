// HW-40 — a day's light as a band (studio-group4.js `band`, H32 b): night,
// dusk, day, dusk, night across 24 hours, now as a line. The hues are the sky
// tokens (tokens.css), greys in monochrome. Geometry only: no motion.

import { useId } from "react";

import { cn } from "@/lib/utils";

import type { DayLight } from "./solar";

/** Dusk on either side of the day, minutes. */
const DUSK = 45;
const LABEL_ROOM = 18;

export interface DayBandProps {
  light: DayLight;
  /** The band's size, px. */
  width: number;
  height: number;
  /** 00, 06, 12, 18 under the band. */
  labels?: boolean;
  className?: string;
}

/** The day as runs of minutes: one, or two when sunset falls after local midnight. */
export function dayRuns(rise: number, set: number): Array<[number, number]> {
  return rise <= set
    ? [[rise, set]]
    : [
        [0, set],
        [rise, 1440],
      ];
}

export function DayBand({ light, width, height, labels = false, className }: DayBandProps) {
  const clip = useId();
  const x = (m: number) => (m / 1440) * width;
  const radius = Math.min(height / 2, 6);
  const total = height + (labels ? LABEL_ROOM : 0);
  const { rise, set, polar } = light;
  return (
    <svg
      aria-hidden="true"
      width={width}
      height={total}
      viewBox={`0 0 ${width} ${total}`}
      className={cn("block shrink-0 overflow-visible", className)}
    >
      <defs>
        <clipPath id={clip}>
          <rect width={width} height={height} rx={radius} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>
        <rect
          width={width}
          height={height}
          className={polar === "day" ? "fill-sky-day" : "fill-sky-night"}
        />
        {rise !== null && set !== null ? (
          <>
            <rect x={x(rise - DUSK)} width={x(DUSK)} height={height} className="fill-sky-dusk" />
            {dayRuns(rise, set).map(([from, to]) => (
              <rect
                key={from}
                x={x(from)}
                width={x(to - from)}
                height={height}
                className="fill-sky-day"
              />
            ))}
            <rect x={x(set)} width={x(DUSK)} height={height} className="fill-sky-dusk" />
          </>
        ) : null}
      </g>
      <line
        x1={x(light.now)}
        x2={x(light.now)}
        y1={-3}
        y2={height + 3}
        strokeWidth={2}
        className="stroke-ring"
      />
      {labels
        ? [0, 6, 12, 18].map((h) => (
            <text
              key={h}
              x={x(h * 60) + (h ? 0 : 1)}
              y={height + 15}
              textAnchor={h ? "middle" : "start"}
              className="fill-subtle-foreground text-2xs tabular-nums"
            >
              {String(h).padStart(2, "0")}
            </text>
          ))
        : null}
    </svg>
  );
}

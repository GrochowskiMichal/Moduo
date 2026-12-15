// HW-40 — Clock (W44, studio-group4.js `clockW`): four faces at 1×1, 2×1 and
// 2×2. Numerals (the default), Dial, Day and World, in the face's font and
// weight, with no title row (H75 a). It redraws on the minute; the second hand
// (H31 b, off by default) ticks each second on Dial and never under reduced
// motion. `ClockFace` draws one moment and takes everything as props (stories,
// thumbnails); `ClockWidget` is the tile on Home. Loaded lazily (clock-lazy.tsx).

import { useEffect, useState } from "react";

import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { useTimeRegion } from "@/lib/time-region";
import { cn } from "@/lib/utils";

import type { WidgetSize } from "../../engine/types";
import {
  clockDateLong,
  type ClockDateOrder,
  clockDateShort,
  clockPlaces,
  clockTime,
  dayLayout,
  dialLayout,
  fitStep,
  minuteLabel,
  numeralsLayout,
  readClockConfig,
  sunLine,
  worldLayout,
  zoneCity,
} from "../../faces/clock";
import { DayBand } from "../../faces/day-band";
import {
  FaceDigits,
  type FaceFontProps,
  FaceNumber,
  FaceTile,
  useFaceRoom,
  useFaceWidths,
} from "../../faces/face-tile";
import {
  type FaceSettings,
  faceTextProps,
  type FaceWeight,
  readFaceSettings,
} from "../../faces/faces";
import { dayLight, zoneMinutes } from "../../faces/solar";
import { Keep } from "../../kit/tile";
import type { WidgetComponentProps } from "../../registry/types";

export interface ClockFaceProps {
  settings: FaceSettings;
  /** Places beside here (World). */
  zones: readonly string[];
  /** The person's zone. */
  here: string;
  now: Date;
  hour12: boolean;
  dateOrder: ClockDateOrder;
  size: WidgetSize;
  /** Draw the second hand (Dial); the caller has already checked reduced motion. */
  seconds?: boolean;
  /** Monochrome: the sky's hues drop (H32 b). */
  mono?: boolean;
}

/** A face caption: 12 px, the app font, one line (studio `.fcap`). */
const CAPTION = "block truncate text-xs leading-4 tabular-nums";

/** Here's time stands out in World: never lighter than Regular. */
function atLeastRegular(weight: FaceWeight): FaceWeight {
  return weight === "light" ? "regular" : weight;
}

export function ClockFace(props: ClockFaceProps) {
  const { settings, mono } = props;
  return (
    <FaceTile mono={mono}>
      {settings.face === "dial" ? (
        <Dial {...props} />
      ) : settings.face === "day" ? (
        <Day {...props} />
      ) : settings.face === "world" ? (
        <World {...props} />
      ) : (
        <Numerals {...props} />
      )}
    </FaceTile>
  );
}

function Numerals({ settings, here, now, hour12, dateOrder }: ClockFaceProps) {
  const { font, weight } = settings;
  const room = useFaceRoom();
  const time = clockTime(now, here, hour12);
  const long = clockDateLong(now, here, dateOrder);
  const short = clockDateShort(now, here, dateOrder);
  const { probe, width, caption } = useFaceWidths(font, weight, [time, "00"], [long]);
  if (!width) return probe;
  const layout = numeralsLayout(room, width, time);
  const date = caption && caption(long) <= room.width ? long : short;
  const [hours, minutes] = time.split(":");
  const f: FaceFontProps = { font, weight };
  return (
    <>
      {probe}
      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col gap-2",
          layout.lines === "stack" ? "justify-between" : "justify-center",
        )}
      >
        {layout.step === 0 ? (
          <FaceNumber text={time} size="xl" {...f} />
        ) : layout.lines === "stack" ? (
          <div className="grid">
            <FaceDigits text={hours} step={layout.step} {...f} />
            <FaceDigits text={minutes} step={layout.step} {...f} />
          </div>
        ) : (
          <FaceDigits text={time} step={layout.step} {...f} />
        )}
        {layout.withDate ? (
          <span className={cn(CAPTION, "text-muted-foreground")}>
            <Keep>{date}</Keep>
          </span>
        ) : null}
      </div>
    </>
  );
}

function Dial({ settings, here, now, hour12, dateOrder, seconds }: ClockFaceProps) {
  const { font, weight } = settings;
  const room = useFaceRoom();
  const layout = dialLayout(room);
  const minute = zoneMinutes(here, now);
  const dial = (
    <DialSvg
      size={layout.size}
      minute={minute}
      label={minuteLabel(minute, hour12)}
      second={seconds ? now.getSeconds() : null}
      ticks={layout.minuteTicks}
      numerals={layout.numerals}
      font={font}
      weight={weight}
    />
  );
  const city = zoneCity(here);
  if (layout.wide) {
    return (
      <div className="flex min-h-0 flex-1 items-center gap-6">
        {dial}
        {layout.beside ? (
          <div className="flex min-w-0 flex-col justify-center gap-1">
            <FaceNumber text={clockTime(now, here, hour12)} size="xl" font={font} weight={weight} />
            <span className={cn(CAPTION, "text-muted-foreground")}>
              <Keep>
                {layout.longDate
                  ? clockDateLong(now, here, dateOrder)
                  : clockDateShort(now, here, dateOrder)}
              </Keep>
            </span>
            <span className={cn(CAPTION, "text-subtle-foreground")}>{city}</span>
          </div>
        ) : null}
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1.5">
      {dial}
      {layout.label !== "none" ? (
        <span className={cn(CAPTION, "text-center text-subtle-foreground")}>
          {layout.label === "placeAndDate"
            ? `${city}, ${clockDateShort(now, here, dateOrder)}`
            : city}
        </span>
      ) : null}
    </div>
  );
}

/** A point on a dial of radius `r` (its centre at r, r): `turn` 0 is 12 o'clock. */
function dialPoint(r: number, turn: number, radius: number): [number, number] {
  return [r + radius * Math.sin(turn * 2 * Math.PI), r - radius * Math.cos(turn * 2 * Math.PI)];
}

/** Each tick's length (a share of the dial), stroke and colour. */
const DIAL_MARK = {
  quarter: { length: 0.07, width: 2.2, className: "stroke-foreground" },
  hour: { length: 0.045, width: 1.6, className: "stroke-foreground" },
  minute: { length: 0.02, width: 1, className: "stroke-subtle-foreground opacity-60" },
} as const;

/** Hour ticks (quarters longer), and minute ticks when the dial has room. */
function DialMarks({ size, ticks }: { size: number; ticks: boolean }) {
  const r = size / 2;
  const marks = [];
  for (let i = 0; i < 60; i++) {
    const kind = i % 15 === 0 ? "quarter" : i % 5 === 0 ? "hour" : "minute";
    if (kind === "minute" && !ticks) continue;
    const mark = DIAL_MARK[kind];
    const [x1, y1] = dialPoint(r, i / 60, r - 5);
    const [x2, y2] = dialPoint(r, i / 60, r - 5 - size * mark.length);
    marks.push(
      <line
        key={i}
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        strokeWidth={mark.width}
        strokeLinecap="round"
        className={mark.className}
      />,
    );
  }
  return <>{marks}</>;
}

const DIAL_NUMERALS = [
  [12, 0],
  [3, 0.25],
  [6, 0.5],
  [9, 0.75],
] as const;

/** 12, 3, 6 and 9 in the face's font, from a 200 px dial. */
function DialNumerals({ size, font, weight }: FaceFontProps & { size: number }) {
  const r = size / 2;
  return (
    <>
      {DIAL_NUMERALS.map(([n, turn]) => {
        const [x, y] = dialPoint(r, turn, r - size * 0.16);
        return (
          <text
            key={n}
            x={x}
            y={y}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={Math.round(size * 0.075)}
            {...faceTextProps(font, weight)}
            className="fill-muted-foreground"
          >
            {n}
          </text>
        );
      })}
    </>
  );
}

/** A hand from the centre: a turn of the dial, its length a share of the radius. */
function DialHand({
  size,
  turn,
  length,
  width,
  className,
}: {
  size: number;
  turn: number;
  length: number;
  width: number;
  className: string;
}) {
  const r = size / 2;
  const [x, y] = dialPoint(r, turn, r * length);
  return (
    <line
      x1={r}
      y1={r}
      x2={x}
      y2={y}
      strokeWidth={width}
      strokeLinecap="round"
      className={className}
    />
  );
}

/** The dial (studio `dialSvg`): hour ticks, minute ticks from 140 px, 12 3 6 9 from 200 px. */
function DialSvg({
  size,
  minute,
  second,
  ticks,
  label,
  numerals,
  font,
  weight,
}: FaceFontProps & {
  size: number;
  /** The time, read aloud, in the person's hour cycle. */
  label: string;
  /** Minutes into the day. */
  minute: number;
  second: number | null;
  ticks: boolean;
  numerals: boolean;
}) {
  const r = size / 2;
  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className="block shrink-0"
    >
      <circle cx={r} cy={r} r={r - 1} fill="none" strokeWidth={1} className="stroke-border" />
      <DialMarks size={size} ticks={ticks} />
      {numerals ? <DialNumerals size={size} font={font} weight={weight} /> : null}
      <DialHand
        size={size}
        turn={((minute / 60) % 12) / 12}
        length={0.5}
        width={Math.max(3, size * 0.026)}
        className="stroke-foreground"
      />
      <DialHand
        size={size}
        turn={(minute % 60) / 60}
        length={0.76}
        width={Math.max(2, size * 0.016)}
        className="stroke-foreground"
      />
      {second === null ? null : (
        <DialHand
          size={size}
          turn={second / 60}
          length={0.84}
          width={1}
          className="stroke-muted-foreground"
        />
      )}
      <circle cx={r} cy={r} r={Math.max(3, size * 0.024)} className="fill-foreground" />
      <circle cx={r} cy={r} r={Math.max(1.2, size * 0.009)} className="fill-card" />
    </svg>
  );
}

function Day({ settings, here, now, hour12, dateOrder }: ClockFaceProps) {
  const { font, weight } = settings;
  const room = useFaceRoom();
  const layout = dayLayout(room);
  const time = clockTime(now, here, hour12);
  const light = dayLight(here, now);
  const { probe, width } = useFaceWidths(font, weight, [time]);
  if (!width) return probe;
  const step = fitStep(width, time, room.width, layout.timeHeight);
  const line = light
    ? (sunLine(light.now, light.rise, light.set, hour12) ??
      (light.polar === "day" ? "Midnight sun" : "Polar night"))
    : clockDateShort(now, here, dateOrder);
  return (
    <>
      {probe}
      <div className="flex min-h-0 flex-1 flex-col justify-between gap-2.5">
        <div className="grid gap-1.5">
          {step ? (
            <FaceDigits text={time} step={step} font={font} weight={weight} />
          ) : (
            <FaceNumber text={time} size="2xl" font={font} weight={weight} />
          )}
          <span className={cn(CAPTION, "text-muted-foreground")}>
            <Keep>{line}</Keep>
          </span>
        </div>
        {light ? (
          <DayBand
            light={light}
            width={room.width}
            height={layout.bandHeight}
            labels={layout.labels}
          />
        ) : null}
      </div>
    </>
  );
}

function World({ settings, zones, here, now, hour12, size }: ClockFaceProps) {
  const { font, weight } = settings;
  const room = useFaceRoom();
  const places = clockPlaces(here, zones, now);
  const layout = worldLayout(room, places.length, size === "2x2");
  const shown = places.slice(0, layout.count);
  if (layout.narrow) {
    return (
      <div className="flex min-h-0 flex-1 flex-col justify-between">
        {shown.map((p) => (
          <div key={p.zone} className="grid gap-0.5">
            <span
              className={cn(CAPTION, p.here ? "text-muted-foreground" : "text-subtle-foreground")}
            >
              {p.city}
            </span>
            <FaceNumber
              text={clockTime(now, p.zone, hour12)}
              size="xl"
              font={font}
              weight={p.here ? atLeastRegular(weight) : weight}
            />
          </div>
        ))}
      </div>
    );
  }
  const bandWidth = Math.max(40, Math.min(room.width * 0.34, 260));
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-center">
      {shown.map((p) => {
        const light = layout.bands ? dayLight(p.zone, now) : null;
        return (
          <div
            key={p.zone}
            className="flex shrink-0 items-center gap-3.5"
            // The row's height is geometry from the layout, not a design value.
            style={{ height: layout.rowHeight }}
          >
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span
                className={cn(
                  "truncate text-sm leading-4.5",
                  p.here ? "font-medium text-foreground" : "text-muted-foreground",
                )}
              >
                {p.city}
              </span>
              {layout.relative ? (
                <span className={cn(CAPTION, "text-subtle-foreground")}>{p.relative}</span>
              ) : null}
            </span>
            {light ? <DayBand light={light} width={bandWidth} height={6} /> : null}
            <FaceNumber
              text={clockTime(now, p.zone, hour12)}
              size={layout.timeStep || "xl"}
              font={font}
              weight={p.here ? atLeastRegular(weight) : weight}
              className="text-right"
            />
          </div>
        );
      })}
    </div>
  );
}

/** Now, redrawn on the minute, or each second while the second hand shows. */
function useNow(everySecond: boolean): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    const tick = () => {
      const t = new Date();
      setNow(t);
      const wait = everySecond ? 1000 - t.getMilliseconds() : 60_000 - (t.getTime() % 60_000);
      timer = window.setTimeout(tick, wait + 5);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [everySecond]);
  return now;
}

/** Clock on Home. */
export function ClockWidget({ widget, size }: WidgetComponentProps) {
  const settings = readFaceSettings("clock", widget.config);
  const { zones, seconds } = readClockConfig(widget.config);
  const region = useTimeRegion();
  const reduced = useReducedMotion();
  const secondHand = seconds && settings.face === "dial" && !reduced;
  const now = useNow(secondHand);
  return (
    <ClockFace
      settings={settings}
      zones={zones}
      here={region.deviceZone ?? region.timeZone}
      now={now}
      hour12={region.hour12}
      dateOrder={region.dateOrder}
      size={size}
      seconds={secondHand}
    />
  );
}

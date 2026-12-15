// DB-6 → HW-41 — Weather (W45, studio-group4.js `weatherW`): three faces at
// 1×1 and 2×1. Number (the default), Sky and Chart, in the face's font and
// weight, with no title row (H75 a). Its data is Home's `weather` source (one
// reading per place, the last one kept when a read fails), never a fetch of
// its own. Its states: not set up ("Pick a place"), never loaded ("Couldn't
// load the weather", Try again), and kept from earlier ("Offline, from
// 08:40"). Icons are drawn, never emoji. `WeatherFace` draws one moment from
// props (stories, the picker's thumbnails); `WeatherWidget` is the tile on
// Home. Loaded lazily (weather-lazy.tsx).

import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudOff,
  CloudRain,
  CloudSnow,
  CloudSun,
  type LucideIcon,
  Moon,
  Sun,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { useOnline } from "@/components/app/bar/new/use-online";
import { useTimeRegion } from "@/lib/time-region";
import { cn } from "@/lib/utils";

import { useDashboardSource } from "../../context/dashboard-data-context";
import {
  FaceDigits,
  type FaceFontProps,
  FaceNumber,
  FaceTile,
  useFaceRoom,
  useFaceWidths,
} from "../../faces/face-tile";
import { type FaceSettings, readFaceSettings } from "../../faces/faces";
import { type DisplayStep, pickDisplayStep } from "../../kit/fit";
import { ILL_DETAIL, ILL_LINE } from "../../kit/illustrations";
import { SetUpState } from "../../kit/set-up";
import { Keep } from "../../kit/tile";
import { TileBoxProvider, useTileBox } from "../../kit/tile-box";
import { WidgetState } from "../../kit/widget-state";
import type { WidgetComponentProps } from "../../registry/types";
import {
  CHART_LABELS,
  chartLayout,
  chartTicks,
  defaultTempUnit,
  degrees,
  nextChange,
  numberCaptions,
  numberLayout,
  placeNow,
  readWeatherConfig,
  shortCity,
  skyCaption,
  skyLayout,
  skyState,
  STALE_FULL_MIN,
  STATE_BUTTON_MIN,
  type TempUnit,
  toUnit,
  upcomingHours,
  wallHour,
  wallTime,
  WEATHER_COPY,
  weatherIcon,
  type WeatherIconKey,
  weatherLabel,
  type WeatherReading,
  type WeatherStatus,
  weatherStatus,
} from "../../weather";

export interface WeatherFaceProps {
  settings: FaceSettings;
  units: TempUnit;
  /** The place as picked ("Warsaw, Poland"); the tile names the city alone. */
  city: string;
  status: WeatherStatus;
  /** Now (ms). */
  now: number;
  hour12: boolean;
  /** The browser is offline: the stale line says so. */
  offline?: boolean;
  /** Monochrome: the sky's hues drop (H32 b). */
  mono?: boolean;
  /** Try again, after a first failure. */
  onRetry?: () => void;
}

/** A face caption: 12 px, the app font, one line (studio `.fcap`). */
const CAPTION = "block truncate text-xs leading-4 tabular-nums";

const ICONS: Record<WeatherIconKey, LucideIcon> = {
  sun: Sun,
  moon: Moon,
  cloudSun: CloudSun,
  cloudMoon: CloudMoon,
  cloud: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  snow: CloudSnow,
  storm: CloudLightning,
};

/** The sky as a drawn icon (studio `.g4wic`: 22 px, a 1.6 stroke); the words beside it name it. */
function SkyIcon({ reading }: { reading: WeatherReading }) {
  const Icon = ICONS[weatherIcon(reading.code, reading.isDay)];
  return <Icon aria-hidden strokeWidth={1.6} className="size-5.5 shrink-0 text-muted-foreground" />;
}

export function WeatherFace(props: WeatherFaceProps) {
  const { status, mono } = props;
  return (
    <FaceTile mono={mono}>
      {status.state === "ready" ? (
        props.settings.face === "sky" ? (
          <Sky {...props} reading={status.reading} staleFrom={status.staleFrom} />
        ) : props.settings.face === "chart" ? (
          <Chart {...props} reading={status.reading} staleFrom={status.staleFrom} />
        ) : (
          <NumberFace {...props} reading={status.reading} staleFrom={status.staleFrom} />
        )
      ) : (
        <WeatherState state={status.state} onRetry={props.onRetry} />
      )}
    </FaceTile>
  );
}

/** Not set up, never loaded, or on its way: centred and quiet, the studio's drawings. */
function WeatherState({
  state,
  onRetry,
}: {
  state: "unset" | "loading" | "error";
  onRetry?: () => void;
}) {
  const box = useTileBox();
  const room = useFaceRoom();
  // A face has no title row: the state has the whole room inside the padding.
  // Set up and Try again leave the tile under 160 px inside (a click still expands it).
  const button = room.width === 0 || room.width >= STATE_BUTTON_MIN;
  return (
    // The box sizes the layout; the element stays inside the padding (max-w/max-h).
    <TileBoxProvider box={box} titleHidden className="max-h-full max-w-full">
      {state === "unset" ? (
        <SetUpState title={WEATHER_COPY.unset} illustration={UNSET_DRAWING} showButton={button} />
      ) : state === "error" ? (
        <WidgetState
          kind="error"
          title={WEATHER_COPY.error}
          illustration={ERROR_DRAWING}
          retryLabel={WEATHER_COPY.retry}
          onRetry={button ? onRetry : undefined}
        />
      ) : (
        <WidgetState kind="loading" />
      )}
    </TileBoxProvider>
  );
}

const line = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.25,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;
const CLOUD = "M62 50H30a12 12 0 1 1 3.8-23.4A15 15 0 0 1 62 33a8.5 8.5 0 0 1 0 17Z";

/** A cloud with a plus (studio `g4wxSet`). */
const UNSET_DRAWING = (
  <>
    <path className={ILL_LINE} {...line} d={CLOUD} />
    <circle
      className={cn(ILL_DETAIL, "fill-card")}
      stroke="currentColor"
      strokeWidth={1.25}
      cx="72"
      cy="56"
      r="11"
    />
    <path className={ILL_DETAIL} {...line} strokeWidth={1.5} d="M72 51v10M67 56h10" />
  </>
);

/** A cloud that couldn't come through (studio `g4wxErr`). */
const ERROR_DRAWING = (
  <>
    <path className={ILL_LINE} {...line} d={CLOUD} />
    <path className={ILL_DETAIL} {...line} d="M40 58l4-4m8 4 4-4" />
  </>
);

/**
 * Kept from earlier (studio): "Offline, from 08:40" (the place's time) with the cloud struck
 * through, or the time alone when narrow. Online, a read that failed says
 * "Updated 08:40" (the kit's words): it isn't offline.
 */
function WeatherStale({ time, offline }: { time: string; offline: boolean }) {
  const room = useFaceRoom();
  const full = room.width === 0 || room.width >= STALE_FULL_MIN;
  const lead = offline ? WEATHER_COPY.offlineFrom : WEATHER_COPY.updated;
  return (
    <span
      data-stale=""
      className={cn(CAPTION, "flex min-w-0 items-center gap-1.5 text-subtle-foreground")}
    >
      {offline ? <CloudOff aria-hidden className="size-3.5 shrink-0" /> : null}
      {full ? (
        <Keep>{`${lead} ${time}`}</Keep>
      ) : (
        <>
          <span className="sr-only">{`${lead} `}</span>
          <Keep>{time}</Keep>
        </>
      )}
    </span>
  );
}

interface ReadingProps extends WeatherFaceProps {
  reading: WeatherReading;
  staleFrom: number | null;
}

/** The read's time at the place, like every other time on the tile, in the app's clock. */
function staleLine({ staleFrom, offline, reading, hour12 }: ReadingProps): ReactNode {
  if (staleFrom === null) return null;
  const time = wallTime(placeNow(reading, staleFrom), hour12);
  return <WeatherStale time={time} offline={offline ?? false} />;
}

/** "High 6°, low 1°". */
function highLow(reading: WeatherReading, units: TempUnit): string {
  return `High ${degrees(reading.highC, units)}, low ${degrees(reading.lowC, units)}`;
}

/** The big temperature, at the step that fits, else a 24 px number. */
function Temperature({
  text,
  step,
  font,
  weight,
}: FaceFontProps & { text: string; step: DisplayStep | null }) {
  return step ? (
    <FaceDigits text={text} step={step} font={font} weight={weight} />
  ) : (
    <FaceNumber text={text} size="2xl" font={font} weight={weight} />
  );
}

function NumberFace(props: ReadingProps) {
  const { settings, units, city, reading, now, hour12 } = props;
  const { font, weight } = settings;
  const room = useFaceRoom();
  const temp = degrees(reading.tempC, units);
  const hiLo = highLow(reading, units);
  const { probe, width, caption } = useFaceWidths(font, weight, [temp], [hiLo]);
  if (!width) return probe;
  const layout = numberLayout(room);
  const step = pickDisplayStep((s) => width(temp, s), layout.numberWidth, layout.numberHeight);
  const place = shortCity(city);
  const stale = staleLine(props);

  if (layout.wide) {
    const next = nextChange(reading, now, hour12);
    return (
      <>
        {probe}
        <div className="flex min-h-0 flex-1 items-center gap-6">
          <div className="flex shrink-0 flex-col justify-center gap-1.5">
            <Temperature text={temp} step={step} font={font} weight={weight} />
            {place ? <span className={cn(CAPTION, "text-muted-foreground")}>{place}</span> : null}
          </div>
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
            <SkyIcon reading={reading} />
            <span className="truncate text-sm leading-4.5 font-medium text-foreground">
              {weatherLabel(reading.code)}
            </span>
            <span className={cn(CAPTION, "text-muted-foreground")}>
              <Keep>{hiLo}</Keep>
            </span>
            {next ? <span className={cn(CAPTION, "text-subtle-foreground")}>{next}</span> : null}
            {stale}
          </div>
        </div>
      </>
    );
  }

  // Stacked: the sky in words, High and low (when it fits whole), the place.
  const lines = [
    weatherLabel(reading.code),
    ...(caption && caption(hiLo) <= room.width ? [hiLo] : []),
    ...(place ? [place] : []),
  ];
  const shown = numberCaptions(lines, layout.lines, stale !== null);
  return (
    <>
      {probe}
      <div className="flex min-h-0 flex-1 flex-col justify-between">
        <div className="flex items-start justify-between gap-1.5">
          <Temperature text={temp} step={step} font={font} weight={weight} />
          <SkyIcon reading={reading} />
        </div>
        <div className="grid gap-0.5">
          {shown.map((text, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: the lines are fixed slots (sky, high and low, place)
              key={i}
              className={cn(CAPTION, i ? "text-subtle-foreground" : "text-muted-foreground")}
            >
              {text === hiLo ? <Keep>{text}</Keep> : text}
            </span>
          ))}
          {stale}
        </div>
      </div>
    </>
  );
}

/** The temperature and a caption over Sky and Chart (studio: 26 px). */
function FaceHead({
  settings,
  text,
  caption,
}: {
  settings: FaceSettings;
  text: string;
  caption: ReactNode;
}) {
  return (
    <div className="flex h-6.5 shrink-0 items-baseline justify-between gap-2">
      <FaceNumber text={text} size="xl" font={settings.font} weight={settings.weight} />
      <span className={cn(CAPTION, "min-w-0 text-muted-foreground")}>{caption}</span>
    </div>
  );
}

function Sky(props: ReadingProps) {
  const { settings, units, reading, now, hour12, staleFrom } = props;
  const room = useFaceRoom();
  const layout = skyLayout(room, staleFrom !== null);
  const sky = skyState(reading, now);
  const up = sky.phase === "day" || sky.phase === "midnightSun";
  const { width: W, height: H } = layout;
  // The arc from sunrise (left) to sunset (right), the sun on it where it is now.
  const cx = W / 2;
  const rx = W / 2 - 8;
  const ry = Math.max(16, H - 20);
  const base = H - 6;
  const sx = cx - rx * Math.cos(Math.PI * sky.progress);
  const sy = base - ry * Math.sin(Math.PI * sky.progress);
  const arc = `M${cx - rx},${base} A${rx},${ry} 0 0 1 ${cx + rx},${base}`;
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-between">
      <FaceHead
        settings={settings}
        text={degrees(reading.tempC, units)}
        caption={skyCaption(reading, sky)}
      />
      <svg
        aria-hidden="true"
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        className="block shrink-0"
      >
        <path d={`${arc} Z`} className={cn(up ? "fill-sky-day" : "fill-sky-night", "opacity-70")} />
        <path
          d={arc}
          fill="none"
          strokeWidth={1.25}
          strokeDasharray="3 4"
          className="stroke-subtle-foreground"
        />
        <line x1={0} x2={W} y1={base} y2={base} className="stroke-border" />
        {up ? (
          <>
            <circle cx={sx} cy={sy} r={7} className="fill-foreground" />
            <circle cx={sx} cy={sy} r={11} fill="none" className="stroke-foreground/25" />
          </>
        ) : null}
      </svg>
      {staleLine(props) ??
        (layout.labels && reading.sunrise !== null && reading.sunset !== null ? (
          <div className={cn(CAPTION, "flex justify-between gap-2 text-subtle-foreground")}>
            <Keep>{`Sunrise ${wallTime(reading.sunrise, hour12)}`}</Keep>
            <Keep>{`Sunset ${wallTime(reading.sunset, hour12)}`}</Keep>
          </div>
        ) : null)}
    </div>
  );
}

function Chart(props: ReadingProps) {
  const { settings, units, reading, now, hour12 } = props;
  const room = useFaceRoom();
  const layout = chartLayout(room, props.staleFrom !== null);
  const hours = upcomingHours(reading, now, layout.points);
  const n = hours.length;
  const values = hours.map((h) => toUnit(h.tempC, units));
  const { width: W, height: H } = layout;
  const total = H + (layout.hourLabels ? CHART_LABELS : 0);
  const lo = Math.min(...values) - 1;
  const hi = Math.max(...values) + 1;
  const px = (i: number) => 4 + (n > 1 ? (i / (n - 1)) * (W - 8) : 0);
  const py = (v: number) => 14 + (1 - (v - lo) / (hi - lo)) * (H - 22);
  const path = values
    .map((v, i) => `${i ? "L" : "M"}${px(i).toFixed(1)},${py(v).toFixed(1)}`)
    .join(" ");
  const anchor = (i: number) => (i === 0 ? "start" : i === n - 1 ? "end" : "middle");
  const span = Math.max(0, layout.points - 1);
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-between">
      <FaceHead
        settings={settings}
        text={degrees(reading.tempC, units)}
        caption={<Keep>{layout.longCaption ? `Next ${span} hours` : `${span} h`}</Keep>}
      />
      {n > 1 ? (
        <svg
          aria-hidden="true"
          width={W}
          height={total}
          viewBox={`0 0 ${W} ${total}`}
          className="block shrink-0"
        >
          <path
            d={path}
            fill="none"
            strokeWidth={1.8}
            strokeLinejoin="round"
            strokeLinecap="round"
            className="stroke-foreground"
          />
          <circle cx={px(0)} cy={py(values[0] ?? 0)} r={3.5} className="fill-foreground" />
          {layout.hourLabels
            ? chartTicks(layout.points)
                .filter((i) => i < n)
                .map((i) => (
                  <g key={i} textAnchor={anchor(i)} className="text-2xs tabular-nums">
                    <text x={px(i)} y={H + 14} className="fill-subtle-foreground">
                      {wallHour(hours[i]?.t ?? 0, hour12)}
                    </text>
                    {layout.values ? (
                      <text x={px(i)} y={py(values[i] ?? 0) - 6} className="fill-muted-foreground">
                        {`${values[i]}°`}
                      </text>
                    ) : null}
                  </g>
                ))
            : null}
        </svg>
      ) : null}
      {staleLine(props)}
    </div>
  );
}

/** Now, redrawn on the minute (the sun moves along Sky's arc; Chart's hours roll on). */
function useMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer = 0;
    const tick = () => {
      const t = Date.now();
      setNow(t);
      timer = window.setTimeout(tick, 60_000 - (t % 60_000) + 5);
    };
    timer = window.setTimeout(tick, 60_000 - (Date.now() % 60_000) + 5);
    return () => window.clearTimeout(timer);
  }, []);
  return now;
}

/** A new tile's unit, from the person's locale. */
export function localeTempUnit(): TempUnit {
  return defaultTempUnit(typeof navigator === "undefined" ? undefined : navigator.language);
}

/** Weather on Home: its place's reading from Home's `weather` source. */
export function WeatherWidget({ widget }: WidgetComponentProps) {
  const settings = readFaceSettings("weather", widget.config);
  const { city, place, units } = readWeatherConfig(widget.config, localeTempUnit());
  const source = useDashboardSource("weather");
  const region = useTimeRegion();
  const online = useOnline();
  const now = useMinute();
  let status = weatherStatus(place, source.data);
  // The source's own read failed (its code couldn't load, offline): never loaded.
  if (status.state === "loading" && source.error) status = { state: "error" };
  return (
    <WeatherFace
      settings={settings}
      units={units}
      city={city}
      status={status}
      now={now}
      hour12={region.hour12}
      offline={!online}
      onRetry={() => void source.reload()}
    />
  );
}

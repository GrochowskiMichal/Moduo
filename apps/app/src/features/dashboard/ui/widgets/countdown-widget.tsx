// HW-42 — Countdown (W46, studio-group4.js `countW`): four faces at 1×1 and
// 2×1. Number (the default), Days (a dot a day since it was set), Ring (the
// share of time gone) and Since (counts up), in the face's font and weight,
// with no title row (H75 a). It counts to a date or to an item (an event, a
// booking's event, a task's due date). The day itself says Today; a day that
// passed says so quietly, with Count up or Remove (H77 a), and never flips on
// its own. It counts whole days, so it redraws only when the day changes.
// `CountdownFace` draws one moment from props (stories, thumbnails);
// `CountdownWidget` is the tile on Home. Loaded lazily (countdown-lazy.tsx).

import { Calendar, CircleCheck } from "lucide-react";
import { type ReactNode, useMemo } from "react";

import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import { useToday } from "@/features/tasks/use-today";
import { useTimeRegion } from "@/lib/time-region";
import { cn } from "@/lib/utils";

import { useDashboardSource } from "../../context/dashboard-data-context";
import {
  COUNTDOWN_GONE,
  COUNTDOWN_UNSET,
  type CountdownCount,
  countdownCount,
  type CountdownItemKind,
  type CountdownTarget,
  countdownTarget,
  daysGrid,
  daysToLabel,
  dayWord,
  dayWords,
  PASSED_BUTTONS,
  passedLabel,
  readCountdownConfig,
  ringLayout,
  SET_UP_FROM,
  sinceLabel,
  WIDE_FROM,
} from "../../countdown";
import { type ClockDateOrder, fitStep } from "../../faces/clock";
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
  faceSettingsPatch,
  type FaceWeight,
  readFaceSettings,
} from "../../faces/faces";
import { ILL_DETAIL, ILL_LINE } from "../../kit/illustrations";
import { Keep } from "../../kit/tile";
import { useTileActions } from "../../kit/tile-actions";
import { WidgetState } from "../../kit/widget-state";
import type { WidgetComponentProps } from "../../registry/types";

/** A face caption: 12 px, the app font, one line (studio `.fcap`). */
const CAPTION = "block truncate text-xs leading-4 tabular-nums";

/** Where an item lives, said after its date in a wide tile. */
const ITEM_HOME: Record<CountdownItemKind, string> = { event: "Calendar", task: "Tasks" };
const ITEM_ICON = { event: Calendar, task: CircleCheck } as const;

/** Small numbers in a face stand out: never lighter than Regular (studio `fnum`). */
function atLeastRegular(weight: FaceWeight): FaceWeight {
  return weight === "light" ? "regular" : weight;
}

export interface CountdownFaceProps {
  settings: FaceSettings;
  target: CountdownTarget;
  /** Today, in the person's zone ("YYYY-MM-DD"). */
  today: string;
  /** The day it was set (Days and Ring count from it). */
  setOn: string | null;
  dateOrder: ClockDateOrder;
  /** Monochrome: nothing here has a hue, kept for the face API. */
  mono?: boolean;
  /** Passed: count up from its day (the Since face). */
  onCountUp?: () => void;
  /** Passed: take it off Home. */
  onRemove?: () => void;
}

export function CountdownFace(props: CountdownFaceProps) {
  const { target, mono } = props;
  if (target.state !== "set") {
    return (
      <FaceTile mono={mono}>
        <CountdownState target={target} />
      </FaceTile>
    );
  }
  const count = countdownCount({
    on: target.on,
    today: props.today,
    setOn: props.setOn,
    face: props.settings.face,
  });
  return (
    <FaceTile mono={mono}>
      {count === null ? (
        <CountdownState target={{ state: "unset" }} />
      ) : (
        <CountdownBody {...props} target={target} count={count} />
      )}
    </FaceTile>
  );
}

type SetTarget = Extract<CountdownTarget, { state: "set" }>;
type BodyProps = CountdownFaceProps & { target: SetTarget; count: CountdownCount };

function CountdownBody(props: BodyProps) {
  const { count } = props;
  if (count.phase === "today") return <TodayBody {...props} />;
  if (count.phase === "passed") return <PassedBody {...props} />;
  if (count.phase === "since") return <SinceBody {...props} />;
  if (count.face === "days") return <DaysBody {...props} />;
  if (count.face === "ring") return <RingBody {...props} />;
  return <NumberBody {...props} />;
}

/** The unset and gone states: centred, a calendar drawn in lines, one Set up from 160 px. */
function CountdownState({ target }: { target: Exclude<CountdownTarget, SetTarget> }) {
  const room = useFaceRoom();
  const { openSettings } = useTileActions();
  const unset = target.state === "unset";
  return (
    <WidgetState
      kind="empty"
      title={unset ? COUNTDOWN_UNSET : COUNTDOWN_GONE[target.kind]}
      illustration={<CalendarDrawing plus={unset} />}
      action={
        room.width >= SET_UP_FROM ? (
          <Button type="button" variant="secondary" size="sm" onClick={openSettings}>
            Set up
          </Button>
        ) : undefined
      }
    />
  );
}

/** The studio's `g4cdSet`: a calendar, with a plus while it's unset. */
function CalendarDrawing({ plus }: { plus: boolean }) {
  return (
    <>
      <g
        className={ILL_LINE}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.25}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="16" y="14" width="52" height="46" rx="4" />
        <path d="M16 26h52M30 8v10M54 8v10M28 38h6M40 38h6M52 38h6M28 48h6" />
      </g>
      {plus ? (
        <>
          <circle
            className={cn(ILL_DETAIL, "fill-card")}
            cx="72"
            cy="56"
            r="11"
            stroke="currentColor"
            strokeWidth={1.25}
          />
          <path
            className={ILL_DETAIL}
            d="M72 51v10M67 56h10"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinecap="round"
          />
        </>
      ) : null}
    </>
  );
}

/** What it counts to, strong, with the item's icon (studio `fz on`). */
function What({ target, fallback }: { target: SetTarget; fallback: string }) {
  const Icon = target.kind ? ITEM_ICON[target.kind] : null;
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-sm leading-4.5 font-medium text-foreground">
      {Icon ? <Icon aria-hidden className="size-3.5 shrink-0 text-subtle-foreground" /> : null}
      <span className="min-w-0 truncate">{target.what || fallback}</span>
    </span>
  );
}

/** A face's column: what at the top, the count at the bottom (studio `g4face`). */
function Column({ top, children }: { top: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col justify-between gap-2">
      {top}
      <div className="grid min-w-0 gap-1">{children}</div>
    </div>
  );
}

function NumberBody({ settings, target, count, dateOrder }: BodyProps) {
  const { font, weight } = settings;
  const room = useFaceRoom();
  const n = String(count.days);
  const unit = dayWord(count.days);
  const words = dayWords(target.on, dateOrder);
  const wide = room.width >= WIDE_FROM;
  const home = target.kind ? `, in ${ITEM_HOME[target.kind]}` : "";
  // An unnamed date names itself, so its caption doesn't say the date again.
  const named = Boolean(target.what);
  const candidates = named
    ? [`${unit}, ${words.long}${home}`, `${unit}, ${words.short}`, unit]
    : [unit];
  const { probe, width, caption } = useFaceWidths(font, weight, [n], candidates);
  if (!width) return probe;
  const f: FaceFontProps = { font, weight };

  if (wide) {
    const step = fitStep(width, n, room.width * 0.42, room.height);
    const besideRoom = room.width - (step ? width(n, step) : 0) - 24;
    const when =
      candidates.find((c) => caption !== null && caption(c) <= besideRoom) ??
      candidates[candidates.length - 1];
    return (
      <>
        {probe}
        <div className="flex min-h-0 min-w-0 flex-1 items-center gap-6">
          {step ? (
            <FaceDigits text={n} step={step} {...f} />
          ) : (
            <FaceNumber text={n} size="2xl" {...f} />
          )}
          <div className="flex min-w-0 flex-col gap-1">
            <What target={target} fallback={words.long} />
            <span className={cn(CAPTION, "text-muted-foreground")}>
              <Keep>{when}</Keep>
            </span>
          </div>
        </div>
      </>
    );
  }
  const step = fitStep(width, n, room.width, room.height - 48);
  return (
    <>
      {probe}
      <Column top={<What target={target} fallback={words.short} />}>
        {step ? (
          <FaceDigits text={n} step={step} {...f} />
        ) : (
          <FaceNumber text={n} size="2xl" {...f} />
        )}
        <span className={cn(CAPTION, "text-muted-foreground")}>
          <Keep>{room.height >= 150 && named ? `${unit}, ${words.short}` : unit}</Keep>
        </span>
      </Column>
    </>
  );
}

function TodayBody({ settings, target, dateOrder }: BodyProps) {
  const { font, weight } = settings;
  const room = useFaceRoom();
  const words = dayWords(target.on, dateOrder);
  const { probe, width } = useFaceWidths(font, weight, ["Today"]);
  if (!width) return probe;
  const step = fitStep(width, "Today", room.width, room.height - 50);
  const when = room.width >= WIDE_FROM ? words.long : words.short;
  return (
    <>
      {probe}
      <Column top={<What target={target} fallback={words.short} />}>
        {step ? (
          <FaceDigits text="Today" step={step} font={font} weight={weight} />
        ) : (
          <FaceNumber text="Today" size="2xl" font={font} weight={weight} />
        )}
        <span className={cn(CAPTION, "text-muted-foreground")}>
          <Keep>{when}</Keep>
        </span>
      </Column>
    </>
  );
}

function PassedBody({ target, count, dateOrder, onCountUp, onRemove }: BodyProps) {
  const room = useFaceRoom();
  const words = dayWords(target.on, dateOrder);
  const roomy = room.width >= PASSED_BUTTONS.width && room.height >= PASSED_BUTTONS.height;
  // Each button only where it acts: a preview, edit mode or a read-only tile has fewer.
  const buttons = roomy && (onCountUp || onRemove);
  return (
    <Column top={<What target={target} fallback={words.short} />}>
      <span className="block truncate text-sm leading-4.5 text-muted-foreground">
        <Keep>{passedLabel(count.days, room.width < 200, words)}</Keep>
      </span>
      {buttons ? (
        <div className="mt-1 flex gap-2">
          {onCountUp ? (
            <Button type="button" variant="secondary" size="sm" onClick={onCountUp}>
              Count up
            </Button>
          ) : null}
          {onRemove ? (
            <Button type="button" variant="secondary" size="sm" onClick={onRemove}>
              Remove
            </Button>
          ) : null}
        </div>
      ) : null}
    </Column>
  );
}

function SinceBody({ settings, target, count, dateOrder }: BodyProps) {
  const { font, weight } = settings;
  const room = useFaceRoom();
  const n = String(count.days);
  const { probe, width } = useFaceWidths(font, weight, [n]);
  if (!width) return probe;
  const step = fitStep(width, n, room.width, room.height - 64);
  const what = target.what || dayWords(target.on, dateOrder).short;
  return (
    <>
      {probe}
      <Column top={<Eyebrow as="span">Since</Eyebrow>}>
        {step ? (
          <FaceDigits text={n} step={step} font={font} weight={weight} />
        ) : (
          <FaceNumber text={n} size="2xl" font={font} weight={weight} />
        )}
        <span className="line-clamp-2 text-xs leading-4 text-muted-foreground">
          {sinceLabel(count.days, what)}
        </span>
      </Column>
    </>
  );
}

function DaysBody({ settings, target, count, dateOrder }: BodyProps) {
  const { font, weight } = settings;
  const room = useFaceRoom();
  const grid = daysGrid(room, count.total, count.gone);
  const dots: ReactNode[] = [];
  for (let i = 0; i < grid.shown; i++) {
    const day = grid.offset + i;
    const col = i % grid.cols;
    const row = Math.floor(i / grid.cols);
    const done = day < count.gone;
    const now = day === count.gone;
    dots.push(
      <circle
        key={day}
        cx={col * grid.pitch + grid.pitch / 2}
        cy={row * grid.pitch + grid.pitch / 2}
        r={(now ? grid.dot * 0.62 : grid.dot / 2) - 0.6}
        strokeWidth={done || now ? 0 : 1.2}
        className={
          done
            ? "fill-foreground opacity-30"
            : now
              ? "fill-foreground"
              : "fill-none stroke-muted-foreground"
        }
      />,
    );
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col justify-between gap-2">
      <svg
        aria-hidden
        width={grid.cols * grid.pitch}
        height={grid.rows * grid.pitch}
        className="block shrink-0"
      >
        {dots}
      </svg>
      <div className="grid min-w-0 gap-0.5">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <FaceNumber
            text={String(count.days)}
            size="xl"
            font={font}
            weight={atLeastRegular(weight)}
          />
          <span className={cn(CAPTION, "text-muted-foreground")}>{daysToLabel(count.days)}</span>
        </span>
        <span className={cn(CAPTION, "text-subtle-foreground")}>
          {target.what || dayWords(target.on, dateOrder).short}
        </span>
      </div>
    </div>
  );
}

function RingBody({ settings, target, count, dateOrder }: BodyProps) {
  const { font, weight } = settings;
  const room = useFaceRoom();
  const layout = ringLayout(room);
  const n = String(count.days);
  const { probe, width } = useFaceWidths(font, weight, [n]);
  if (!width) return probe;
  const D = layout.size;
  const r = D / 2 - layout.stroke / 2;
  const c = 2 * Math.PI * r;
  const share = count.gone / count.total;
  const step = fitStep(width, n, D * 0.62, D * 0.42);
  const words = dayWords(target.on, dateOrder);
  const ring = (
    <div className="relative shrink-0">
      <svg aria-hidden width={D} height={D} className="block">
        <circle
          cx={D / 2}
          cy={D / 2}
          r={r}
          fill="none"
          strokeWidth={layout.stroke}
          className="stroke-border"
        />
        <circle
          cx={D / 2}
          cy={D / 2}
          r={r}
          fill="none"
          strokeWidth={layout.stroke}
          strokeLinecap="round"
          strokeDasharray={`${c * share} ${c}`}
          transform={`rotate(-90 ${D / 2} ${D / 2})`}
          className="stroke-foreground"
        />
      </svg>
      <div className="absolute inset-0 grid place-content-center justify-items-center gap-0.5">
        {step ? (
          <FaceDigits text={n} step={step} font={font} weight={weight} />
        ) : (
          <FaceNumber text={n} size="xl" font={font} weight={weight} />
        )}
        {layout.unit ? (
          <span className={cn(CAPTION, "text-subtle-foreground")}>{dayWord(count.days)}</span>
        ) : null}
      </div>
    </div>
  );
  if (layout.wide) {
    return (
      <>
        {probe}
        <div className="flex min-h-0 min-w-0 flex-1 items-center gap-5">
          {ring}
          <div className="flex min-w-0 flex-col gap-1">
            <What target={target} fallback={words.long} />
            <span className={cn(CAPTION, "text-muted-foreground")}>
              <Keep>{room.width >= WIDE_FROM ? words.long : words.short}</Keep>
            </span>
          </div>
        </div>
      </>
    );
  }
  return (
    <>
      {probe}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-1.5">
        {ring}
        {layout.caption ? (
          <span className={cn(CAPTION, "max-w-full text-muted-foreground")}>
            {target.what || words.short}
          </span>
        ) : null}
      </div>
    </>
  );
}

/**
 * What a placed Countdown counts to, today, in the person's zone: its config
 * resolved against Calendar and the task store (read only while it counts to
 * an item, `countdown-needs.ts`). The tile and its settings share it.
 */
export function useCountdownModel(config: Record<string, unknown>) {
  const region = useTimeRegion();
  const zone = region.timeZone;
  // Whole days in the person's zone: it redraws when the day changes, never by the second.
  const today = useToday(zone);
  const calendar = useDashboardSource("calendar");
  const shared = useDashboardSource("calendarShared");
  const tasks = useDashboardSource("tasks");
  const tasksComplete = useDashboardSource("tasksComplete") ?? false;
  const cfg = readCountdownConfig(config, zone);
  // An archived project's task still counts (its tasks travel apart).
  const archived = tasks.data.archivedTasks;
  const taskItems = useMemo(
    () => (archived?.length ? [...tasks.data.tasks, ...archived] : tasks.data.tasks),
    [tasks.data.tasks, archived],
  );
  const target = countdownTarget(cfg, {
    events: {
      items: calendar.data.events,
      answered:
        !calendar.loading &&
        !calendar.error &&
        calendar.updatedAt != null &&
        !calendar.data.degraded &&
        calendar.data.truncated.length === 0,
    },
    // Whole only once the server answered this session with every task, the rest included.
    tasks: { items: taskItems, answered: tasksComplete },
    zone,
    today,
  });
  return { cfg, target, today, zone, dateOrder: region.dateOrder, calendar, shared, tasks };
}

/** Countdown on Home. */
export function CountdownWidget({ widget, canWrite, updateConfig }: WidgetComponentProps) {
  const settings = readFaceSettings("countdown", widget.config);
  const { cfg, target, today, dateOrder } = useCountdownModel(widget.config);
  // Remove comes only from a live tile on Home (not edit mode, not a preview).
  const { remove } = useTileActions();
  return (
    <CountdownFace
      settings={settings}
      target={target}
      today={today}
      setOn={cfg.setOn}
      dateOrder={dateOrder}
      onCountUp={canWrite ? () => updateConfig(faceSettingsPatch({ face: "since" })) : undefined}
      onRemove={remove}
    />
  );
}

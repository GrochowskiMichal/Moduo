// HW-42 — Countdown's expanded view and settings (studio-group4.js
// `expanded4`): the tile as it sits on Home beside the face picker (Face,
// Font, Weight), then what it counts to: a date (its name and day) or an item
// (a coming event, a booking among them, or a task's due date). The same form
// is Countdown's settings under Size. Every change saves as you make it, and
// the live tile redraws (H24 a). Loaded lazily with the body (countdown-lazy.tsx).

import { createContext, useContext, useMemo, useState } from "react";

import { DateField } from "@/components/ui/date-field";
import { Eyebrow } from "@/components/ui/eyebrow";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { localDayKey, parseDayKey } from "@/features/calendar/lens";
import { useAuth } from "@/providers/auth-provider";

import {
  type CountdownChoice,
  countdownChoices,
  type CountdownMode,
  type CountdownTarget,
  dayPatch,
  dayWords,
  itemPatch,
} from "../../countdown";
import { FacePicker } from "../../faces/face-picker";
import type { FaceSettings } from "../../faces/faces";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import type { ExpandedSlotProps, SettingsFormProps } from "../../registry/widget-slots";
import { CountdownFace, CountdownWidget, useCountdownModel } from "./countdown-widget";

/** The 1440×900 window: where the expanded view draws the tile (studio `expanded4`). */
const HOME_WINDOW = TILE_BOXES[2];

const MODES: { value: CountdownMode; label: string }[] = [
  { value: "date", label: "A date" },
  { value: "item", label: "An item" },
];

type ThumbProps = {
  target: CountdownTarget;
  today: string;
  setOn: string | null;
  dateOrder: Parameters<typeof dayWords>[1];
};

const ThumbContext = createContext<ThumbProps | null>(null);

/** One face in the picker, drawn from the settings' live target. */
function CountdownThumb({ settings }: { settings: FaceSettings }) {
  const props = useContext(ThumbContext);
  if (!props) return null;
  return <CountdownFace settings={settings} {...props} />;
}

/** Countdown's settings: the face picker, then what it counts to. */
export function CountdownSettings({ widget, updateConfig }: SettingsFormProps) {
  const model = useCountdownModel(widget.config);
  const { cfg, target, today, dateOrder } = model;

  // The thumbnails read what they draw from context, so their component type
  // stays the same while the name is typed: they redraw, never remount.
  const thumb = useMemo(
    () => ({ target, today, setOn: cfg.setOn, dateOrder }),
    [target, today, cfg.setOn, dateOrder],
  );

  return (
    <ThumbContext.Provider value={thumb}>
      <FacePicker
        kind="countdown"
        config={widget.config}
        updateConfig={updateConfig}
        Thumb={CountdownThumb}
      >
        <Eyebrow as="p">Counts down to</Eyebrow>
        <SegmentedControl
          aria-label="Counts down to"
          size="sm"
          className="self-start"
          value={cfg.mode}
          items={MODES}
          onValueChange={(next) => {
            if (next && next !== cfg.mode) updateConfig({ countdownMode: next });
          }}
        />
        {cfg.mode === "date" ? (
          <DateTarget
            key={widget.id}
            title={cfg.title}
            on={cfg.on}
            onTitle={(title) => updateConfig({ countdownTitle: title })}
            onDay={(on) => updateConfig(dayPatch(on, today))}
          />
        ) : (
          <ItemTarget
            model={model}
            value={cfg.item ? `${cfg.item.kind}:${cfg.item.id}` : ""}
            onPick={(choice) => updateConfig(itemPatch(choice, today))}
            dateOrder={dateOrder}
          />
        )}
      </FacePicker>
    </ThumbContext.Provider>
  );
}

/** A date: what it is ("Lisbon trip") and its day. */
function DateTarget({
  title,
  on,
  onTitle,
  onDay,
}: {
  title: string;
  on: string | null;
  onTitle: (title: string) => void;
  onDay: (on: string) => void;
}) {
  // The draft keeps what's typed (a trailing space too); the tile gets it trimmed,
  // as you type (H24 a: the layout's write is debounced).
  const [draft, setDraft] = useState(title);
  return (
    <div className="mt-1 flex flex-col gap-2">
      <Input
        aria-label="What it counts to"
        placeholder="What it counts to"
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          if (e.target.value.trim() !== title) onTitle(e.target.value.trim());
        }}
      />
      <DateField
        aria-label="Date"
        variant="outline"
        className="self-start"
        placeholder="Pick a date"
        value={on ? parseDayKey(on) : null}
        onChange={(day) => {
          if (day) onDay(localDayKey(day));
        }}
      />
    </div>
  );
}

/** An item: a coming event (bookings are events) or a task with a due date. */
function ItemTarget({
  model,
  value,
  onPick,
  dateOrder,
}: {
  model: ReturnType<typeof useCountdownModel>;
  value: string;
  onPick: (choice: CountdownChoice) => void;
  dateOrder: ReturnType<typeof useCountdownModel>["dateOrder"];
}) {
  const { calendar, shared, tasks, today, zone } = model;
  const { userId } = useAuth();
  const [now] = useState(() => Date.now());
  const choices = useMemo(
    () =>
      countdownChoices({
        events: calendar.data.events,
        shared: shared.data,
        self: userId,
        tasks: tasks.data.tasks,
        today,
        zone,
        nowMs: now,
      }),
    [calendar.data.events, shared.data, userId, tasks.data.tasks, today, zone, now],
  );
  const all = [...choices.events, ...choices.tasks];
  const loading = (calendar.loading || shared.loading || tasks.loading) && all.length === 0;
  const picked = model.cfg.item;
  // The item it counts to stays listed even when it's no longer coming (passed, or gone).
  const listed = picked && !all.some((c) => c.kind === picked.kind && c.id === picked.id);

  const row = (c: CountdownChoice) => (
    <SelectItem key={`${c.kind}:${c.id}`} value={`${c.kind}:${c.id}`}>
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="min-w-0 truncate">{c.title}</span>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
          {dayWords(c.on, dateOrder).short}
        </span>
      </span>
    </SelectItem>
  );

  return (
    <div className="mt-1 flex flex-col gap-2">
      <Select
        value={value}
        onValueChange={(next) => {
          const choice = all.find((c) => `${c.kind}:${c.id}` === next);
          if (choice) onPick(choice);
        }}
      >
        <SelectTrigger size="sm" className="w-72" aria-label="Item">
          <SelectValue placeholder={loading ? "Loading" : "Pick an event or a task"} />
        </SelectTrigger>
        <SelectContent>
          {listed && picked ? <SelectGroup>{row(picked)}</SelectGroup> : null}
          {choices.events.length > 0 ? (
            <SelectGroup>
              <SelectLabel>Calendar</SelectLabel>
              {choices.events.map(row)}
            </SelectGroup>
          ) : null}
          {choices.tasks.length > 0 ? (
            <SelectGroup>
              <SelectLabel>Tasks</SelectLabel>
              {choices.tasks.map(row)}
            </SelectGroup>
          ) : null}
          {all.length === 0 && !listed ? (
            <SelectItem value="none" disabled>
              {loading ? "Loading" : "Nothing coming up"}
            </SelectItem>
          ) : null}
        </SelectContent>
      </Select>
    </div>
  );
}

/** Countdown's expanded view: the tile as on Home, then its settings. */
export function CountdownExpanded({ widget, canWrite, updateConfig }: ExpandedSlotProps) {
  const box = tileBoxFor(HOME_WINDOW, widget.size);
  return (
    <div className="flex items-start gap-10">
      <div className="flex shrink-0 flex-col gap-2.5">
        <p className="text-xs text-subtle-foreground">On your Home</p>
        <div inert className="overflow-hidden rounded-lg border border-border bg-card">
          <TileBoxProvider box={box}>
            <CountdownWidget
              widget={widget}
              size={widget.size}
              canWrite={canWrite}
              updateConfig={updateConfig}
            />
          </TileBoxProvider>
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <CountdownSettings widget={widget} updateConfig={updateConfig} />
      </div>
    </div>
  );
}

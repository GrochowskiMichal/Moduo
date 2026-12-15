// HW-40 — Clock's expanded view and settings (studio-group4.js `expanded4`):
// the tile as it sits on Home beside the face picker (Face, Font, Weight),
// then Places (here first, up to three more) and the second hand. The same
// form is Clock's settings under Size. Loaded lazily with the body
// (clock-lazy.tsx).

import { X } from "lucide-react";
import { useMemo, useState } from "react";

import { Eyebrow } from "@/components/ui/eyebrow";
import { IconButton } from "@/components/ui/icon-button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useTimeRegion } from "@/lib/time-region";

import { clockPlaces, MAX_CLOCK_PLACES, readClockConfig, zoneCity } from "../../faces/clock";
import { FacePicker } from "../../faces/face-picker";
import type { FaceSettings } from "../../faces/faces";
import { isOldZone } from "../../faces/solar";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import type { ExpandedSlotProps, SettingsFormProps } from "../../registry/widget-slots";
import { ClockFace, ClockWidget } from "./clock-widget";

/** The 1440×900 window: where the expanded view draws the tile (studio `expanded4`). */
const HOME_WINDOW = TILE_BOXES[2];

/** Every place this browser knows: no old ids (WebKit lists Asia/Calcutta) and no Etc/GMT±N. */
function knownZones(): string[] {
  try {
    const supported = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
    const all = supported ? supported("timeZone") : [];
    return all.filter((zone) => !zone.startsWith("Etc/") && !isOldZone(zone));
  } catch {
    return [];
  }
}

/** "New York, America": a zone in the add list. */
function zoneOption(zone: string): string {
  const area = zone.includes("/") ? zone.split("/")[0]?.replace(/_/g, " ") : null;
  const city = zoneCity(zone);
  return area && area !== city ? `${city}, ${area}` : city;
}

/** Clock's settings: the face picker, Places and the second hand. */
export function ClockSettings({ widget, updateConfig }: SettingsFormProps) {
  const region = useTimeRegion();
  const here = region.deviceZone ?? region.timeZone;
  const { zones, seconds } = readClockConfig(widget.config);
  // The thumbnails draw one fixed moment: now, when the form opened.
  const [now] = useState(() => new Date());
  // readClockConfig gives a new array each render: key the thumbnails on its contents,
  // or every render makes a new component type and remounts all four.
  const zonesKey = zones.join("\n");

  const Thumb = useMemo(
    () =>
      function ClockThumb({ settings }: { settings: FaceSettings }) {
        return (
          <ClockFace
            settings={settings}
            zones={zonesKey ? zonesKey.split("\n") : []}
            here={here}
            now={now}
            hour12={region.hour12}
            dateOrder={region.dateOrder}
            size="1x1"
          />
        );
      },
    [zonesKey, here, now, region.hour12, region.dateOrder],
  );

  return (
    <FacePicker kind="clock" config={widget.config} updateConfig={updateConfig} Thumb={Thumb}>
      <Places here={here} zones={zones} onChange={(next) => updateConfig({ timezones: next })} />
      <div className="mt-3 flex items-center justify-between gap-3">
        <label htmlFor={`clock-seconds-${widget.id}`} className="text-sm text-foreground">
          Second hand
        </label>
        <Switch
          id={`clock-seconds-${widget.id}`}
          checked={seconds}
          onCheckedChange={(on) => updateConfig({ seconds: on })}
        />
      </div>
    </FacePicker>
  );
}

/** Here, fixed first; up to three more places, each removable; add one from every zone. */
function Places({
  here,
  zones,
  onChange,
}: {
  here: string;
  zones: readonly string[];
  onChange: (next: string[]) => void;
}) {
  const [now] = useState(() => new Date());
  const places = clockPlaces(here, zones, now);
  const extras = places.filter((p) => !p.here).map((p) => p.zone);
  const room = places.length < MAX_CLOCK_PLACES;
  const options = useMemo(() => {
    const taken = new Set([here, ...zones]);
    return knownZones()
      .filter((z) => !taken.has(z))
      .map((z) => ({ value: z, label: zoneOption(z) }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [here, zones]);

  return (
    <div className="flex flex-col gap-2">
      <Eyebrow as="p">Places</Eyebrow>
      <ul className="flex flex-col">
        {places.map((p) => (
          <li key={p.zone} className="flex h-8.5 items-center gap-2.5">
            <span className="min-w-0 flex-1 truncate text-sm text-foreground">{p.city}</span>
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
              {p.relative}
            </span>
            {p.here ? (
              <span className="size-(--ctrl-h-sm) shrink-0" aria-hidden />
            ) : (
              <IconButton
                icon={X}
                label={`Remove ${p.city}`}
                onClick={() => onChange(extras.filter((z) => z !== p.zone))}
              />
            )}
          </li>
        ))}
      </ul>
      {room && options.length > 0 ? (
        <Select value="" onValueChange={(zone) => zone && onChange([...extras, zone])}>
          <SelectTrigger size="sm" className="w-56" aria-label="Add a place">
            <SelectValue placeholder="Add a place" />
          </SelectTrigger>
          <SelectContent>
            {options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </div>
  );
}

/** Clock's expanded view: the tile as on Home, then its settings. */
export function ClockExpanded({ widget, canWrite, updateConfig }: ExpandedSlotProps) {
  const box = tileBoxFor(HOME_WINDOW, widget.size);
  return (
    <div className="flex items-start gap-10">
      <div className="flex shrink-0 flex-col gap-2.5">
        <p className="text-xs text-subtle-foreground">On your Home</p>
        <div inert className="overflow-hidden rounded-lg border border-border bg-card">
          <TileBoxProvider box={box}>
            <ClockWidget
              widget={widget}
              size={widget.size}
              canWrite={canWrite}
              updateConfig={updateConfig}
            />
          </TileBoxProvider>
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <ClockSettings widget={widget} updateConfig={updateConfig} />
      </div>
    </div>
  );
}

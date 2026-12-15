// HW-41 — Weather's expanded view and settings (studio-group4.js `expanded4`):
// the tile as it sits on Home beside the face picker (Face, Font, Weight),
// then the place and °C or °F. The same form is Weather's settings under
// Size (it replaces HW-3's city-only form). Loaded lazily with the body
// (weather-lazy.tsx). Writes go through `updateConfig` only.

import { parseOrError } from "@contracts/errors";
import { openMeteoGeocodeSchema } from "@contracts/rows";
import { MapPin } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Eyebrow } from "@/components/ui/eyebrow";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useTimeRegion } from "@/lib/time-region";
import { cn } from "@/lib/utils";

import { useDashboardSource } from "../../context/dashboard-data-context";
import { FacePicker } from "../../faces/face-picker";
import type { FaceSettings } from "../../faces/faces";
import { ROW_FOCUS_RING } from "../../kit/focus-ring";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import type { ExpandedSlotProps, SettingsFormProps } from "../../registry/widget-slots";
import {
  geocodeUrl,
  readWeatherConfig,
  TEMP_UNIT_LABELS,
  TEMP_UNITS,
  type TempUnit,
  weatherStatus,
} from "../../weather";
import { SAMPLE_CITY, SAMPLE_NOW, SAMPLE_READING } from "./weather-sample";
import { localeTempUnit, WeatherFace, WeatherWidget } from "./weather-widget";

/** The 1440×900 window: where the expanded view draws the tile (studio `expanded4`). */
const HOME_WINDOW = TILE_BOXES[2];

type GeoResult = { name: string; country: string; latitude: number; longitude: number };

/** A city by name (open-meteo's geocoding, no key), as you type. */
function PlaceSearch({ onPick }: { onPick: (r: GeoResult) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeoResult[]>([]);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      // A search still on its way must not refill the list under an empty field.
      seq.current++;
      setResults([]);
      setLoading(false);
      return;
    }
    const mine = ++seq.current;
    const t = window.setTimeout(() => {
      setLoading(true);
      void fetch(geocodeUrl(q))
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (mine !== seq.current) return;
          const parsed = parseOrError(openMeteoGeocodeSchema, data);
          const list = parsed.success ? (parsed.data.results ?? []) : [];
          setResults(
            list.map((r) => ({
              name: r.name,
              country: r.country ?? "",
              latitude: r.latitude,
              longitude: r.longitude,
            })),
          );
        })
        .catch(() => {
          if (mine === seq.current) setResults([]);
        })
        .finally(() => {
          if (mine === seq.current) setLoading(false);
        });
    }, 300);
    return () => window.clearTimeout(t);
  }, [query]);

  return (
    <div className="flex flex-col gap-1.5">
      <Input
        size="sm"
        value={query}
        aria-label="Search a place"
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search a city…"
      />
      <ul className="max-h-48 overflow-y-auto scrollbar-thin">
        {loading && results.length === 0 ? (
          <li className="px-2 py-1 text-xs text-muted-foreground">Searching…</li>
        ) : null}
        {results.map((r, i) => (
          <li key={`${r.latitude},${r.longitude},${i}`}>
            <button
              type="button"
              onClick={() => {
                onPick(r);
                setQuery("");
              }}
              className={cn(
                "flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-sm text-foreground hover:bg-state-hover",
                ROW_FOCUS_RING,
              )}
            >
              <MapPin className="size-icon-xs shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 truncate">
                {r.name}
                {r.country ? <span className="text-muted-foreground">, {r.country}</span> : null}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Weather's settings: the face picker, the place, and °C or °F. */
export function WeatherSettings({ widget, updateConfig }: SettingsFormProps) {
  const region = useTimeRegion();
  const source = useDashboardSource("weather");
  const config = readWeatherConfig(widget.config, localeTempUnit());
  // The thumbnails draw the tile's own sky, or the studio's sample until it has one.
  const own = weatherStatus(config.place, source.data);
  const [opened] = useState(() => Date.now());
  const live = own.state === "ready";
  const reading = live ? own.reading : SAMPLE_READING;
  const city = live ? config.city : SAMPLE_CITY;
  const now = live ? opened : SAMPLE_NOW;
  const { units } = config;

  const Thumb = useMemo(
    () =>
      function WeatherThumb({ settings }: { settings: FaceSettings }) {
        return (
          <WeatherFace
            settings={settings}
            units={units}
            city={city}
            status={{ state: "ready", reading, staleFrom: null }}
            now={now}
            hour12={region.hour12}
          />
        );
      },
    [units, city, reading, now, region.hour12],
  );

  return (
    <FacePicker kind="weather" config={widget.config} updateConfig={updateConfig} Thumb={Thumb}>
      <div className="flex flex-col gap-2">
        <Eyebrow as="p">Place</Eyebrow>
        {config.city ? <p className="text-sm text-foreground">{config.city}</p> : null}
        <PlaceSearch
          onPick={(r) =>
            updateConfig({
              weatherCity: r.country ? `${r.name}, ${r.country}` : r.name,
              weatherLat: r.latitude,
              weatherLon: r.longitude,
            })
          }
        />
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="text-sm text-foreground">Units</span>
        <SegmentedControl
          aria-label="Units"
          size="sm"
          value={units}
          items={TEMP_UNITS.map((u) => ({ value: u, label: TEMP_UNIT_LABELS[u] }))}
          onValueChange={(next) => {
            if (next) updateConfig({ units: next as TempUnit });
          }}
        />
      </div>
    </FacePicker>
  );
}

/** Weather's expanded view: the tile as on Home, then its settings. */
export function WeatherExpanded({ widget, canWrite, updateConfig }: ExpandedSlotProps) {
  const box = tileBoxFor(HOME_WINDOW, widget.size);
  return (
    <div className="flex items-start gap-10">
      <div className="flex shrink-0 flex-col gap-2.5">
        <p className="text-xs text-subtle-foreground">On your Home</p>
        <div inert className="overflow-hidden rounded-lg border border-border bg-card">
          <TileBoxProvider box={box}>
            <WeatherWidget
              widget={widget}
              size={widget.size}
              canWrite={canWrite}
              updateConfig={updateConfig}
            />
          </TileBoxProvider>
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <WeatherSettings widget={widget} updateConfig={updateConfig} />
      </div>
    </div>
  );
}

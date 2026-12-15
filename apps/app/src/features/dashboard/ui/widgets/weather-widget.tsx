// DB-6 — "Weather" widget (Large / Extra large). Current conditions from open-meteo (no API key).
// The city is picked in its settings (HW-3: `WeatherSettings`, in the expanded
// view); unset, the tile shows one "Set up". Persisted via updateConfig;
// refetched every 10 minutes. Degrades to a quiet retry on failure.

import { parseOrError } from "@contracts/errors";
import { openMeteoForecastSchema, openMeteoGeocodeSchema } from "@contracts/rows";
import { MapPin } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Eyebrow } from "@/components/ui/eyebrow";
import { cn } from "@/lib/utils";

import { SetUpState } from "../../kit/set-up";
import type { WidgetComponentProps } from "../../registry/types";
import type { SettingsFormProps } from "../../registry/widget-slots";
import { forecastUrl, geocodeUrl, weatherEmoji, weatherLabel } from "../../weather";
import { WidgetLoading } from "./widget-primitives";

type GeoResult = { name: string; country: string; latitude: number; longitude: number };
type Current = { tempC: number; code: number; isDay: boolean };

function num(config: Record<string, unknown>, key: string): number | null {
  const v = config[key];
  return typeof v === "number" ? v : null;
}
function str(config: Record<string, unknown>, key: string): string {
  const v = config[key];
  return typeof v === "string" ? v : "";
}

function CitySearch({ onPick }: { onPick: (r: GeoResult) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeoResult[]>([]);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    const mine = ++seq.current;
    const t = window.setTimeout(() => {
      setLoading(true);
      void fetch(geocodeUrl(q))
        .then((r) => r.json())
        .then((data) => {
          if (mine !== seq.current) return;
          const parsed = parseOrError(openMeteoGeocodeSchema, data);
          if (!parsed.success) {
            setResults([]);
            return;
          }
          const list = parsed.data.results ?? [];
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
      <input
        value={query}
        aria-label="Search a city"
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search a city…"
        className="h-[var(--ctrl-h-sm)] w-full shrink-0 rounded-md border border-border bg-muted px-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:border-ring"
      />
      <ul className="max-h-48 overflow-y-auto scrollbar-thin">
        {loading && results.length === 0 ? (
          <li className="px-2 py-1 text-xs text-muted-foreground">Searching…</li>
        ) : null}
        {results.map((r, i) => (
          <li key={`${r.latitude},${r.longitude},${i}`}>
            <button
              type="button"
              onClick={() => onPick(r)}
              className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-sm text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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

/** The city, in the widget's settings (HW-3; was the tile's inline search). */
export function WeatherSettings({ widget, updateConfig }: SettingsFormProps) {
  const city = str(widget.config, "weatherCity");
  return (
    <div className="flex flex-col gap-2">
      <Eyebrow as="p">City</Eyebrow>
      {city ? <p className="text-sm text-foreground">{city}</p> : null}
      <CitySearch
        onPick={(r) =>
          updateConfig({
            weatherCity: r.country ? `${r.name}, ${r.country}` : r.name,
            weatherLat: r.latitude,
            weatherLon: r.longitude,
          })
        }
      />
    </div>
  );
}

export function WeatherWidget({ widget, size }: WidgetComponentProps) {
  const lat = num(widget.config, "weatherLat");
  const lon = num(widget.config, "weatherLon");
  const city = str(widget.config, "weatherCity");
  const [current, setCurrent] = useState<Current | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const seq = useRef(0);

  const load = useCallback(() => {
    if (lat == null || lon == null) return;
    const mine = ++seq.current;
    setState("loading");
    void fetch(forecastUrl(lat, lon))
      .then((r) => r.json())
      .then((data) => {
        if (mine !== seq.current) return;
        const parsed = parseOrError(openMeteoForecastSchema, data);
        const cw = parsed.success ? parsed.data.current_weather : undefined;
        if (!cw || typeof cw.temperature !== "number") throw new Error("no data");
        setCurrent({ tempC: cw.temperature, code: cw.weathercode ?? 0, isDay: cw.is_day !== 0 });
        setState("ok");
      })
      .catch(() => {
        if (mine === seq.current) setState("error");
      });
  }, [lat, lon]);

  useEffect(() => {
    if (lat == null || lon == null) return;
    load();
    const interval = window.setInterval(load, 10 * 60 * 1000);
    return () => window.clearInterval(interval);
  }, [lat, lon, load]);

  if (lat == null || lon == null) return <SetUpState title="Pick a city" />;

  if (state === "loading" && !current) return <WidgetLoading />;

  if (state === "error" && !current) {
    return (
      <div className="grid h-full place-items-center gap-1.5 px-3 text-center">
        <p className="text-sm text-muted-foreground">Weather unavailable.</p>
        <button
          type="button"
          onClick={load}
          className="rounded-sm text-xs text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Retry
        </button>
      </div>
    );
  }

  const cur = current!;
  return (
    <div className={cn("grid h-full place-items-center px-3 text-center")}>
      <div className={cn("flex items-center", size === "2x2" ? "flex-col gap-0.5" : "gap-3")}>
        <span className={size === "2x2" ? "text-4xl" : "text-5xl"} aria-hidden>
          {weatherEmoji(cur.code, cur.isDay)}
        </span>
        <div className="flex flex-col items-center">
          <p className="font-display text-3xl font-semibold tabular-nums text-foreground">
            {Math.round(cur.tempC)}°
          </p>
          <p className="text-xs text-muted-foreground">{weatherLabel(cur.code)}</p>
          {city ? (
            <p className="max-w-full truncate text-2xs text-subtle-foreground">{city}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

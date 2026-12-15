// DB-6 — "Countdown" widget (S). Counts down to a target date/time, set in its
// settings (HW-3: `CountdownSettings`, in the expanded view; unset, the tile
// shows one "Set up") and persisted via updateConfig; ticks at 250ms.

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";

import { computeCountdown, parseLocalDateTime, toDateTimeLocalValue } from "../../countdown";
import { SetUpState } from "../../kit/set-up";
import type { WidgetComponentProps } from "../../registry/types";
import type { SettingsFormProps } from "../../registry/widget-slots";

function str(config: Record<string, unknown>, key: string): string {
  const v = config[key];
  return typeof v === "string" ? v : "";
}

function SetupForm({
  initialTitle,
  initialIso,
  onSave,
}: {
  initialTitle: string;
  initialIso: string;
  onSave: (title: string, iso: string) => void;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [when, setWhen] = useState(() => toDateTimeLocalValue(initialIso));

  const save = () => {
    const ms = parseLocalDateTime(when);
    if (ms == null) return;
    onSave(title.trim(), new Date(ms).toISOString());
  };

  return (
    <div className="flex flex-col gap-2">
      <Eyebrow as="p">Counts down to</Eyebrow>
      <input
        value={title}
        aria-label="Title"
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Title (optional)"
        className="h-[var(--ctrl-h-sm)] w-full rounded-md border border-border bg-muted px-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:border-ring"
      />
      <input
        type="datetime-local"
        aria-label="Date and time"
        value={when}
        onChange={(e) => setWhen(e.target.value)}
        className="h-[var(--ctrl-h-sm)] w-full rounded-md border border-border bg-muted px-2 text-sm text-foreground focus-visible:outline-none focus-visible:border-ring"
      />
      <Button
        size="sm"
        className="self-start"
        onClick={save}
        disabled={parseLocalDateTime(when) == null}
      >
        Set countdown
      </Button>
    </div>
  );
}

/** The target, in the widget's settings (HW-3; was the tile's inline form). */
export function CountdownSettings({ widget, updateConfig }: SettingsFormProps) {
  return (
    <SetupForm
      initialTitle={str(widget.config, "countdownTitle")}
      initialIso={str(widget.config, "countdownTargetIso")}
      onSave={(nextTitle, iso) =>
        updateConfig({ countdownTitle: nextTitle, countdownTargetIso: iso })
      }
    />
  );
}

export function CountdownWidget({ widget }: WidgetComponentProps) {
  const targetIso = str(widget.config, "countdownTargetIso");
  const title = str(widget.config, "countdownTitle");
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!targetIso) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [targetIso]);

  if (!targetIso) return <SetUpState title="Pick a date to count down to" />;

  const targetMs = new Date(targetIso).getTime();
  const parts = computeCountdown(now, targetMs);

  return (
    <div className="grid h-full place-items-center px-3 text-center">
      <div className="flex flex-col items-center gap-1">
        {title ? (
          <p className="max-w-full truncate text-xs text-muted-foreground">{title}</p>
        ) : null}
        {parts.isComplete ? (
          <p className="font-display text-2xl font-semibold text-foreground">🎉 Done</p>
        ) : parts.days > 0 ? (
          <>
            <p className="font-display text-4xl font-semibold tabular-nums text-foreground">
              {parts.days}
            </p>
            <p className="text-xs text-muted-foreground">
              {parts.days === 1 ? "day" : "days"} · {parts.hours}h {parts.minutes}m
            </p>
          </>
        ) : (
          <p className="font-display text-3xl font-semibold tabular-nums text-foreground">
            {String(parts.hours).padStart(2, "0")}:{String(parts.minutes).padStart(2, "0")}:
            {String(parts.seconds).padStart(2, "0")}
          </p>
        )}
      </div>
    </div>
  );
}

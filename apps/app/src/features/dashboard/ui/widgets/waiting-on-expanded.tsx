// HW-20 — Waiting on's expanded view (studio `expanded2`, H23 a): every wait
// as a two-line row, oldest first, with Got it and Nudge, the clicked row
// highlighted (H26 a). A row opens its task in Tasks or its mail in Mail. The
// states are the tile's: loading, a first failure with Retry, "Updated" when
// stale, the empty hourglass, and on the web the line that mail is on your Mac.
//
// Settings (the approved expanded-widgets drawing, H24): what it includes,
// Tasks and Mail, and "Waiting at least" any time, a day or three days.

import { Eyebrow } from "@/components/ui/eyebrow";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";

import { SourceGate } from "../../kit/source-gate";
import { TileBoxProvider } from "../../kit/tile-box";
import type { ExpandedSlotProps, SettingsFormProps } from "../../registry/widget-slots";
import { WaitingOnEmpty, WaitingOnExpandedView } from "./waiting-on-parts";
import { MIN_DAYS, useWaitingOn, waitingOnConfig } from "./waiting-on-widget";

const EMPTY_TITLE = "Nobody owes you anything";

export function WaitingOnExpanded({ widget, canWrite, item }: ExpandedSlotProps) {
  const { rows, actions, source, nowMs, web } = useWaitingOn(widget.id, widget.config, canWrite);
  return (
    <TileBoxProvider titleHidden>
      <SourceGate
        source={source}
        isEmpty={false}
        empty={{ title: EMPTY_TITLE }}
        errorTitle="Couldn't load what you're waiting on"
      >
        {(stale) =>
          rows.length === 0 ? (
            <WaitingOnEmpty title={EMPTY_TITLE} />
          ) : (
            <WaitingOnExpandedView
              rows={rows}
              actions={actions}
              canWrite={canWrite}
              nowMs={nowMs}
              web={web}
              stale={stale}
              item={item}
            />
          )
        }
      </SourceGate>
    </TileBoxProvider>
  );
}

const MIN_DAYS_LABELS: Record<(typeof MIN_DAYS)[number], string> = {
  0: "Any time",
  1: "1 day",
  3: "3 days",
};

export function WaitingOnSettings({ widget, updateConfig }: SettingsFormProps) {
  const config = waitingOnConfig(widget.config);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <Eyebrow as="p">Include</Eyebrow>
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={`waiting-on-tasks-${widget.id}`} className="text-sm text-foreground">
            Tasks
          </label>
          <Switch
            id={`waiting-on-tasks-${widget.id}`}
            checked={config.include.tasks !== false}
            onCheckedChange={(on) => updateConfig({ tasks: on })}
          />
        </div>
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={`waiting-on-mail-${widget.id}`} className="text-sm text-foreground">
            Mail
          </label>
          <Switch
            id={`waiting-on-mail-${widget.id}`}
            checked={config.include.mail !== false}
            onCheckedChange={(on) => updateConfig({ mail: on })}
          />
        </div>
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-foreground">Waiting at least</span>
        <SegmentedControl
          aria-label="Waiting at least"
          size="sm"
          value={String(config.minDays)}
          items={MIN_DAYS.map((d) => ({ value: String(d), label: MIN_DAYS_LABELS[d] }))}
          onValueChange={(next) => {
            const days = MIN_DAYS.find((d) => String(d) === next);
            if (days !== undefined) updateConfig({ minDays: days });
          }}
        />
      </div>
    </div>
  );
}

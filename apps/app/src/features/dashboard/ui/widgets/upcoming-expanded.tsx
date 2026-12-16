// HW-50 — Upcoming's expanded view (studio `expanded5`): every day and every
// task as two-line rows, the clicked one highlighted (H26 a), checks and
// hover's Start and Unschedule as on the tile. The header's switch names the
// next 7 or 14 days one by one (the rest is Later); it's kept in the tile's
// config. The tasks' states are the tile's.

import { SegmentedControl } from "@/components/ui/segmented-control";

import { SourceGate, TileBoxProvider, WidgetState } from "../../kit";
import type { ExpandedSlotProps } from "../../registry/widget-slots";
import { ExpandedHeaderExtra } from "../expanded-view";
import { TASKS_DONE_DRAWING } from "./focus-widget";
import { UPCOMING_EMPTY, UPCOMING_ERROR, UpcomingExpandedView } from "./upcoming-parts";
import { upcomingSpanOf, useUpcomingScope, useUpcomingWidget } from "./upcoming-widget";

const SPANS = [
  { value: "7", label: "Next 7 days" },
  { value: "14", label: "Next 14 days" },
];

export function UpcomingExpanded({ widget, canWrite, updateConfig, item }: ExpandedSlotProps) {
  const span = upcomingSpanOf(widget.config);
  const { days, actions, source } = useUpcomingWidget(widget.id, canWrite, span);
  const scope = useUpcomingScope();
  return (
    <TileBoxProvider titleHidden>
      <ExpandedHeaderExtra>
        <SegmentedControl
          aria-label="Days"
          size="sm"
          value={String(span)}
          onValueChange={(v) => updateConfig({ days: v === "14" ? 14 : 7 })}
          items={SPANS}
        />
      </ExpandedHeaderExtra>
      <SourceGate
        source={source}
        isEmpty={false}
        empty={{ title: UPCOMING_EMPTY }}
        errorTitle={UPCOMING_ERROR}
      >
        {(stale) =>
          days.length === 0 ? (
            <WidgetState kind="empty" title={UPCOMING_EMPTY} illustration={TASKS_DONE_DRAWING} />
          ) : (
            <UpcomingExpandedView
              days={days}
              actions={actions}
              canWrite={canWrite}
              stale={stale}
              scope={scope}
              item={item}
            />
          )
        }
      </SourceGate>
    </TileBoxProvider>
  );
}

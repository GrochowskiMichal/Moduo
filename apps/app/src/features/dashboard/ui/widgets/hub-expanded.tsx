// HW-30 — Hub's expanded view (the studio's `expanded3` Overview): the next
// meeting in a box with Join, then every open task and everything latest, the
// clicked row highlighted (H26 a). The studio's other tabs (Tasks, Mail, Chat,
// Notes, Files) and its Decisions block wait for their sources (Decisions is
// HW-D1): this draws Overview only, no tab that leads nowhere. A single item
// shows itself and opens in its module.

import { Video } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import { openExternalHttpUrl } from "@/lib/external-url";
import { formatTime } from "@/lib/time-format";

import { type HubFull, kindWord, meetingWhen, tasksLabel } from "../../hub";
import { Keep, SourceGate, TileBoxProvider, TileList, useRowHeights, WidgetState } from "../../kit";
import type { ExpandedSlotProps } from "../../registry/widget-slots";
import { openEntity } from "../../widget-nav";
import {
  HUB_PICK_DRAWING,
  HubTaskRow,
  LatestRow,
  openMeeting,
  startsIn,
  useHubView,
} from "./hub-widget";

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col">
      <div className="flex h-7 shrink-0 items-center">
        <Eyebrow>
          <Keep>{label}</Keep>
        </Eyebrow>
      </div>
      {children}
    </section>
  );
}

function Overview({ view, nowMs, item }: { view: HubFull; nowMs: number; item?: string }) {
  const { one } = useRowHeights();
  const m = view.meeting;
  const cap = m ? `Next meeting, ${startsIn(m, nowMs)}` : "No meeting booked";
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto">
      <div className="flex shrink-0 items-center gap-4 rounded-lg bg-muted p-4">
        <div className="flex min-w-0 flex-1 flex-col">
          <Eyebrow>
            <Keep>{cap}</Keep>
          </Eyebrow>
          {m ? (
            <>
              <button
                type="button"
                onClick={() => openMeeting(m)}
                className="mt-1 truncate text-left text-lg text-foreground hover:underline"
              >
                {m.title}
              </button>
              <span className="mt-1 truncate text-xs text-muted-foreground tabular-nums">
                {`${meetingWhen(m.startMs, new Date(nowMs))} to ${formatTime(m.endMs)}`}
                {m.where ? `, ${m.where}` : ""}
              </span>
            </>
          ) : null}
        </div>
        {m?.joinUrl ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => openExternalHttpUrl(m.joinUrl)}
          >
            <Video />
            <Keep>Join</Keep>
          </Button>
        ) : null}
      </div>
      <div className="grid min-w-0 grid-cols-2 gap-8">
        <Section label={tasksLabel(view.late)}>
          <TileList>
            {view.tasks.length === 0 ? (
              <span className="text-sm text-subtle-foreground">No open tasks</span>
            ) : (
              view.tasks.map((row) => (
                <HubTaskRow
                  key={row.task.id}
                  row={row}
                  height={one}
                  highlight={item === `task:${row.task.id}`}
                />
              ))
            )}
          </TileList>
        </Section>
        <Section label="Latest">
          <TileList>
            {view.latest.length === 0 ? (
              <span className="text-sm text-subtle-foreground">Nothing yet</span>
            ) : (
              view.latest.map((l) => (
                <LatestRow
                  key={l.key}
                  item={l}
                  height={one}
                  nowMs={nowMs}
                  highlight={item === l.key}
                />
              ))
            )}
          </TileList>
        </Section>
      </div>
    </div>
  );
}

export function HubExpanded({ widget, item, close }: ExpandedSlotProps) {
  const { view, hub, nowMs } = useHubView(widget.config);
  return (
    <TileBoxProvider titleHidden>
      {view.state === "pick" ? (
        <WidgetState
          kind="empty"
          title="Pick a client, project or person"
          illustration={HUB_PICK_DRAWING}
        />
      ) : (
        <SourceGate
          source={hub}
          isEmpty={false}
          empty={{ title: "Nothing here yet" }}
          errorTitle="Couldn't load this hub"
          now={new Date(nowMs)}
        >
          {(stale) => {
            if (view.state === "loading") return <WidgetState kind="loading" />;
            if (view.state === "deleted") {
              return (
                <WidgetState kind="empty" title={view.title} illustration={HUB_PICK_DRAWING} />
              );
            }
            if (view.state === "item") {
              // Its own words, not a state: a title may end with a full stop.
              const it = view.item;
              const kind = kindWord(it.type);
              return (
                <div className="flex flex-col items-start gap-2">
                  <Eyebrow>
                    <Keep>{kind}</Keep>
                  </Eyebrow>
                  <p className="text-lg text-foreground">{it.title}</p>
                  {it.fact && it.fact !== kind ? (
                    <p className="text-xs text-muted-foreground">{it.fact}</p>
                  ) : null}
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      openEntity(it.type, it.id);
                      close();
                    }}
                  >
                    <Keep>Open</Keep>
                  </Button>
                </div>
              );
            }
            return (
              <>
                <Overview view={view} nowMs={nowMs} item={item} />
                {stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null}
              </>
            );
          }}
        </SourceGate>
      )}
    </TileBoxProvider>
  );
}

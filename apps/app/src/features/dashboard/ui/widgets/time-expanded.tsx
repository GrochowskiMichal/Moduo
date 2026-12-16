// HW-43 — Time's expanded view (the studio's `expanded4`, "Time, last 7
// days"): the same 7 days the tile counts as a table, one row per project with
// its time on each day and in all, then "Every project". A row opens the
// project in Tasks; the clicked one is highlighted (H26 a). The report's states
// are the tile's: loading, a first failure with Retry, "Updated" when stale,
// and the empty drawing.

import type { ReactNode } from "react";

import { Eyebrow } from "@/components/ui/eyebrow";
import type { TimeDays, TimeProject } from "@/features/tasks/home";
import { PRIVATE_PROJECT_LABEL } from "@/features/tasks/model";
import { formatTracked } from "@/features/tasks/time-format";
import { cn } from "@/lib/utils";

import { Keep, SourceGate, TileBoxProvider, TileList, TileRow, useRowClick } from "../../kit";
import type { ExpandedSlotProps } from "../../registry/widget-slots";
import { ExpandedHeaderExtra } from "../expanded-view";
import {
  openProject,
  type ProjectColors,
  ProjectDot,
  TIME_RANGE,
  TimeEmpty,
  useTimeWeek,
} from "./time-widget";

/** A table row's height (the studio's 34 px). */
const ROW_H = 34;

/** One day's (or the total's) time; a day with nothing says "0", quieter. */
function Cell({ seconds, total }: { seconds: number; total?: boolean }) {
  return (
    <span
      className={cn(
        "shrink-0 text-right text-sm tabular-nums",
        total ? "w-20 text-foreground" : "w-16",
        !total && (seconds > 0 ? "text-muted-foreground" : "text-subtle-foreground"),
      )}
    >
      <Keep>{seconds > 0 ? formatTracked(seconds) : "0"}</Keep>
    </span>
  );
}

function ProjectLine({
  project,
  labels,
  colors,
  highlight,
}: {
  project: TimeProject;
  /** The weekday names, in the columns' order. */
  labels: readonly string[];
  colors: ProjectColors;
  highlight: boolean;
}) {
  const rowClick = useRowClick();
  const name = project.name ?? PRIVATE_PROJECT_LABEL;
  const color = project.projectId ? (colors.get(project.projectId) ?? null) : null;
  // The row's label stands for its cells, so it says each day's time too.
  const perDay = project.days
    .map((s, i) => (s > 0 ? `${labels[i]} ${formatTracked(s)}` : null))
    .filter(Boolean)
    .join(", ");
  return (
    <TileRow
      height={ROW_H}
      label={`${name}, ${formatTracked(project.seconds)}, ${perDay}`}
      onClick={rowClick(project.key, () => openProject(project))}
      className={cn(highlight && "bg-state-active")}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2.5">
        <ProjectDot color={color} />
        <span className="min-w-0 truncate text-base text-foreground">{name}</span>
      </span>
      {project.days.map((s, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a column is its day's position
        <Cell key={i} seconds={s} />
      ))}
      <Cell seconds={project.seconds} total />
    </TileRow>
  );
}

function Table({
  week,
  colors,
  item,
  stale,
}: {
  week: TimeDays;
  colors: ProjectColors;
  item?: string;
  stale: ReactNode;
}) {
  return (
    <TileList>
      <div className="-mx-2 flex h-7 shrink-0 items-center gap-3 px-2">
        <Eyebrow tone="muted" className="min-w-0 flex-1">
          Project
        </Eyebrow>
        {week.days.map((d) => (
          <Eyebrow key={d.day} tone="muted" className="w-16 shrink-0 text-right">
            <Keep>{d.label}</Keep>
          </Eyebrow>
        ))}
        <Eyebrow tone="muted" className="w-20 shrink-0 text-right">
          Total
        </Eyebrow>
      </div>
      {week.projects.map((p) => (
        <ProjectLine
          key={p.key}
          project={p}
          labels={week.days.map((d) => d.label)}
          colors={colors}
          highlight={p.key === item}
        />
      ))}
      <div className="-mx-2 mt-1.5 flex h-8.5 shrink-0 items-center gap-3 border-t border-border px-2">
        <span className="min-w-0 flex-1 truncate text-base text-muted-foreground">
          Every project
        </span>
        {week.days.map((d) => (
          <Cell key={d.day} seconds={d.seconds} />
        ))}
        <Cell seconds={week.totalSeconds} total />
      </div>
      {stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null}
    </TileList>
  );
}

export function TimeExpanded({ item }: ExpandedSlotProps) {
  const { week, colors, source } = useTimeWeek();
  return (
    <TileBoxProvider titleHidden>
      <ExpandedHeaderExtra>
        <span className="text-sm text-subtle-foreground">{TIME_RANGE}</span>
      </ExpandedHeaderExtra>
      <SourceGate
        source={source}
        isEmpty={false}
        empty={{ title: "Nothing tracked yet" }}
        errorTitle="Couldn't load your time"
      >
        {(stale) =>
          week.totalSeconds <= 0 ? (
            <TimeEmpty width={960} />
          ) : (
            <Table week={week} colors={colors} item={item} stale={stale} />
          )
        }
      </SourceGate>
    </TileBoxProvider>
  );
}

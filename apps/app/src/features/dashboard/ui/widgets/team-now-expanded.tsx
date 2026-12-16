// HW-23 — Team now's expanded view (H23 a) and settings. The box lists
// everyone the tile reads as two-line rows, the clicked row highlighted
// (H26 a); a row opens that person's tasks. Settings pick one team or
// everyone (TV-H1); the live tile beside the form redraws as you pick.

import type { ReactNode } from "react";

import { Eyebrow } from "@/components/ui/eyebrow";
import { cn } from "@/lib/utils";

import { useDashboardSource } from "../../context/dashboard-data-context";
import { SourceGate, TileBoxProvider, TileList, useRowHeights } from "../../kit";
import type { ExpandedSlotProps, SettingsFormProps } from "../../registry/widget-slots";
import {
  openPersonTasks,
  TEAM_EMPTY,
  TEAM_ERROR,
  TeamNowEmpty,
  type TeamNowRow,
  TeamPersonRow,
  useTeamNow,
} from "./team-now-widget";

function All({
  rows,
  item,
  stale,
}: {
  rows: readonly TeamNowRow[];
  item?: string;
  stale: ReactNode;
}) {
  const heights = useRowHeights();
  return (
    <TileList>
      {rows.map((row) => (
        <TeamPersonRow
          key={row.userId}
          row={row}
          variant={{ lines: 2, height: heights.two }}
          highlight={row.userId === item}
          onOpen={openPersonTasks}
        />
      ))}
      {stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null}
    </TileList>
  );
}

export function TeamNowExpanded({ widget, item }: ExpandedSlotProps) {
  const { rows, source, solo, onInvite, teamName } = useTeamNow(widget);
  return (
    <TileBoxProvider titleHidden>
      <SourceGate
        source={source}
        isEmpty={false}
        empty={{ title: TEAM_EMPTY }}
        errorTitle={TEAM_ERROR}
      >
        {(stale) =>
          solo || rows.length === 0 ? (
            <TeamNowEmpty solo={solo} team={Boolean(teamName)} onInvite={onInvite} />
          ) : (
            <All rows={rows} item={item} stale={stale} />
          )
        }
      </SourceGate>
    </TileBoxProvider>
  );
}

/** One team, or everyone (TV-H1): a picked team's name becomes the title. */
export function TeamNowSettings({ widget, updateConfig }: SettingsFormProps) {
  const tasks = useDashboardSource("tasks");
  const teams = tasks.data.teams ?? [];
  const selected = typeof widget.config.teamId === "string" ? widget.config.teamId : null;
  const choices = [
    { id: null, name: "Everyone" },
    ...teams.map((t) => ({ id: t.id as string | null, name: t.name })),
  ];

  return (
    <div className="flex flex-col gap-2">
      <Eyebrow as="p">Show</Eyebrow>
      <ul className="flex max-h-48 flex-col gap-0.5 overflow-y-auto scrollbar-thin">
        {choices.map((choice) => {
          const on =
            choice.id === selected || (choice.id === null && !teams.some((t) => t.id === selected));
          return (
            <li key={choice.id ?? "everyone"}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => updateConfig({ teamId: choice.id })}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  on ? "text-foreground" : "text-muted-foreground",
                )}
              >
                <span
                  className={cn(
                    "size-2 shrink-0 rounded-full border",
                    on ? "border-primary bg-primary" : "border-border",
                  )}
                  aria-hidden
                />
                <span className="min-w-0 truncate">{choice.name}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

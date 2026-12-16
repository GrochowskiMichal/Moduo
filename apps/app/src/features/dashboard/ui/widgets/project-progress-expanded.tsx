// HW-48 — Project progress's expanded view (H23 a, the studio's `expanded4`
// progress branch): the project's name with its open against done and the
// bar, then every task due next as two-line rows, the clicked one highlighted
// (H26 a). A row opens its task in Tasks. And its settings: which project,
// and which face.

import { Eyebrow } from "@/components/ui/eyebrow";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { openCaption } from "@/features/tasks/home-progress";
import { viewProjects } from "@/features/tasks/home-view";

import { useDashboardSource } from "../../context/dashboard-data-context";
import { usePageScope } from "../../context/page-scope";
import { Keep, SourceGate, TileBoxProvider, TileList, useRowHeights, WidgetState } from "../../kit";
import { readProgressConfig } from "../../project-progress-config";
import type { ExpandedSlotProps, SettingsFormProps } from "../../registry/widget-slots";
import { NextRow, useProgress } from "./project-progress-widget";

function Rows({
  model,
  item,
}: {
  model: Extract<ReturnType<typeof useProgress>["model"], { kind: "ready" }>;
  item?: string;
}) {
  const rows = useRowHeights();
  const { progress } = model;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline gap-2">
          <span className="truncate text-base font-semibold text-foreground">{progress.name}</span>
          <span className="flex gap-1 text-xs text-subtle-foreground tabular-nums">
            <Keep>{String(progress.open)}</Keep>
            <Keep>{openCaption(progress, false)}</Keep>
          </span>
        </div>
        <div
          role="progressbar"
          aria-label={`${progress.name}: ${progress.pct}% done`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress.pct}
          className="h-1 overflow-hidden rounded-full bg-foreground/15"
        >
          {/* The bar's length is geometry from the counts, not a design value. */}
          <div
            className="h-full rounded-full bg-foreground/70"
            style={{ width: `${progress.pct}%` }}
          />
        </div>
      </div>
      <div className="flex flex-col">
        <Eyebrow as="p" className="flex h-7 items-center">
          Next due
        </Eyebrow>
        {progress.next.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {progress.open === 0 ? "All done" : "Nothing due"}
          </p>
        ) : (
          <TileList>
            {progress.next.map((row) => (
              <NextRow
                key={row.task.id}
                row={row}
                height={rows.two}
                two
                highlight={row.task.id === item}
              />
            ))}
          </TileList>
        )}
      </div>
    </div>
  );
}

export function ProjectProgressExpanded({ widget, item }: ExpandedSlotProps) {
  const { model, source } = useProgress(widget.config);
  return (
    <TileBoxProvider titleHidden>
      {model.kind === "unset" ? (
        <WidgetState kind="empty" title="Pick a project in settings" />
      ) : model.kind === "gone" ? (
        <WidgetState kind="empty" title="This project was deleted" />
      ) : (
        <SourceGate
          source={source}
          isEmpty={false}
          empty={{ title: "Nothing open or done yet" }}
          errorTitle="Couldn't load your tasks"
        >
          {(stale) =>
            model.kind === "ready" ? (
              <>
                <Rows model={model} item={item} />
                {stale ? <div className="mt-2 flex h-5 items-end">{stale}</div> : null}
              </>
            ) : (
              <WidgetState kind="empty" title="Can't find this project" />
            )
          }
        </SourceGate>
      )}
    </TileBoxProvider>
  );
}

/** "Follow the page" when the tile has no pick of its own. */
const FOLLOW = "page";

/** Which project, and which face. */
export function ProjectProgressSettings({ widget, updateConfig }: SettingsFormProps) {
  const tasks = useDashboardSource("tasks").data;
  const { scope } = usePageScope();
  const { projectId, face } = readProgressConfig(widget.config);
  const live = viewProjects(tasks.buckets).map((b) => ({ id: b.id, name: b.name }));
  // A picked project that was archived stays picked (the tile still shows it).
  const archived = (tasks.archivedBuckets ?? []).find((b) => b.id === projectId && !b.deletedAt);
  const projects =
    archived && !live.some((p) => p.id === archived.id)
      ? [...live, { id: archived.id, name: `${archived.name}, archived` }]
      : live;
  const onProjectPage = scope?.kind === "project";
  const known = projectId !== null && projects.some((p) => p.id === projectId);
  const value = projectId ? (known ? projectId : "") : onProjectPage ? FOLLOW : "";
  return (
    <>
      <div className="flex flex-col gap-2">
        <Eyebrow as="p">Project</Eyebrow>
        <Select
          value={value}
          onValueChange={(next) => updateConfig({ projectId: next === FOLLOW ? null : next })}
        >
          <SelectTrigger className="w-64" aria-label="Project">
            <SelectValue placeholder="Pick a project" />
          </SelectTrigger>
          <SelectContent>
            {onProjectPage ? <SelectItem value={FOLLOW}>This page's project</SelectItem> : null}
            {projects.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-2">
        <Eyebrow as="p">Shows</Eyebrow>
        <SegmentedControl
          aria-label="Shows"
          size="sm"
          className="self-start"
          value={face}
          items={[
            { value: "open", label: "Open against done" },
            { value: "timedone", label: "Time against done" },
          ]}
          onValueChange={(next) =>
            updateConfig({ face: next === "timedone" ? "timedone" : "open" })
          }
        />
        {face === "timedone" ? (
          <p className="text-xs text-subtle-foreground">
            From the project's start and target dates; draws at 2×1 and 2×2
          </p>
        ) : null}
      </div>
    </>
  );
}

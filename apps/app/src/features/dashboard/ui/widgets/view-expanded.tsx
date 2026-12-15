// HW-15 — View's expanded view and settings (studio-group1.js `viewW`, H23 a,
// H24 a): every item of the list as a two-line row, drawn with its module's
// row; "by urgency" opens on the box you clicked, the list in its four parts.
// The header's "Open in Tasks" or "Open in Chat" is the box's own (`linkFor`).
// Settings: which list (Tasks views and places, Chat channels; HW-15b adds
// Notes folders as one more group) and, for a Tasks list, how it's drawn.

import { type ReactNode, useContext, useEffect, useMemo, useRef } from "react";

import { Eyebrow } from "@/components/ui/eyebrow";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { channelLabel, type ChatViewRow, viewChannels } from "@/features/chat/home/view";
import type { FocusRow } from "@/features/tasks/home";
import {
  urgencyBoxes,
  VIEW_TASK_PLACES,
  viewChoices,
  viewProjects,
} from "@/features/tasks/home-view";
import { WorkspaceContext } from "@/features/workspaces/workspace-context";
import { useAuth } from "@/providers/auth-provider";

import { useDashboardSource } from "../../context/dashboard-data-context";
import type { RowVariant } from "../../kit/fit";
import { useRowHeights } from "../../kit/tile-box";
import { WidgetState } from "../../kit/widget-state";
import type { ExpandedSlotProps, SettingsFormProps } from "../../registry/widget-slots";
import {
  decodeViewSource,
  encodeViewSource,
  offersUrgency,
  readViewSource,
  URGENCY_SIZES,
  viewSourcePatch,
} from "../../view-source";
import { ExpandedHeaderExtra } from "../expanded-view";
import { FocusTaskRow } from "./focus-parts";
import { FOCUS_ERROR_TITLE, TASKS_DONE_DRAWING } from "./focus-widget";
import { useViewModel } from "./view-model";
import {
  ChatRow,
  VIEW_CHAT_ERROR_TITLE,
  VIEW_EMPTY_TITLE,
  viewIcon,
  viewStateOf,
} from "./view-widget";

export function ViewExpanded({ widget, canWrite, item }: ExpandedSlotProps) {
  const model = useViewModel(widget, canWrite);
  const heights = useRowHeights();
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!item) return;
    list.current
      ?.querySelector(`[data-view-item="${CSS.escape(item)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [item]);

  const state = viewStateOf(model);
  if (state) return <>{state}</>;
  if (model.kind !== "tasks" && model.kind !== "chat") return null;
  const { signals } = model;
  if (signals.loading && signals.updatedAt === null && model.rows.length === 0) {
    return <WidgetState kind="loading" />;
  }
  if (signals.error && signals.updatedAt === null && model.rows.length === 0) {
    return (
      <WidgetState
        kind="error"
        title={model.kind === "tasks" ? FOCUS_ERROR_TITLE : VIEW_CHAT_ERROR_TITLE}
        onRetry={() => void signals.reload().catch(() => {})}
      />
    );
  }

  const two: RowVariant = { lines: 2, height: heights.two };
  const header = (
    <ExpandedHeaderExtra>
      <span className="flex min-w-0 items-center gap-1.5 text-base text-muted-foreground">
        {viewIcon(model)}
        <span className="truncate">{model.name}</span>
      </span>
    </ExpandedHeaderExtra>
  );
  if (model.rows.length === 0) {
    return (
      <>
        {header}
        <WidgetState kind="empty" title={VIEW_EMPTY_TITLE} illustration={TASKS_DONE_DRAWING} />
      </>
    );
  }

  if (model.kind === "chat") {
    return (
      <div ref={list} className="flex flex-col">
        {header}
        {model.rows.map((row: ChatViewRow) => (
          <div key={row.id} data-view-item={row.id} className="flex flex-col">
            <ChatRow row={row} variant={two} highlight={item === row.id} />
          </div>
        ))}
      </div>
    );
  }

  const taskRow = (row: FocusRow, index: number) => (
    <div key={row.task.id} data-view-item={row.task.id} className="flex flex-col">
      <FocusTaskRow
        row={row}
        index={index}
        variant={two}
        showProject
        canWrite={model.canCheck}
        actions={model.actions}
        hover={false}
        hoverActions={false}
        highlight={item === row.task.id}
      />
    </div>
  );

  if (model.face === "urgency") {
    const index = new Map(model.rows.map((r, i) => [r.task.id, i]));
    return (
      <div ref={list} className="flex flex-col gap-5">
        {header}
        {urgencyBoxes(model.rows, new Date()).map((box) => (
          <section
            key={box.key}
            data-view-item={`urgency:${box.key}`}
            aria-label={box.name}
            className="flex flex-col gap-1"
          >
            <h3 className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <span>{box.name}</span>
              <span className="tabular-nums">{box.rows.filter((r) => !r.done).length}</span>
            </h3>
            {box.rows.length === 0 ? (
              <p className="py-2 text-sm text-subtle-foreground">Nothing here</p>
            ) : (
              box.rows.map((row) => taskRow(row, index.get(row.task.id) ?? 0))
            )}
          </section>
        ))}
      </div>
    );
  }

  return (
    <div ref={list} className="flex flex-col">
      {header}
      {model.rows.map(taskRow)}
    </div>
  );
}

/** Which list, and (a Tasks list) how it's drawn. */
export function ViewSettings({ widget, updateConfig }: SettingsFormProps) {
  const read = readViewSource(widget.config);
  const source = read.state === "known" ? read.source : null;
  const views = useDashboardSource("taskViews").data;
  const buckets = useDashboardSource("tasks").data.buckets;
  const channels = useDashboardSource("viewChannels").data;
  const ws = useContext(WorkspaceContext);
  const tasksOn = (ws?.modulePermissions.tasks ?? "edit") !== "none";
  const anwOn = ws?.anwEnabled ?? false;
  const { userId } = useAuth();

  // One group per module's lists; HW-15b adds Notes folders as one more.
  const groups = useMemo<Record<"places" | "saved" | "projects" | "chat", PickItem[]>>(
    () => ({
      places: tasksOn
        ? VIEW_TASK_PLACES.map((p) => ({
            value: encodeViewSource({ kind: "tasks-place", place: p.place }),
            label: p.name,
          }))
        : [],
      saved: tasksOn
        ? viewChoices(views, userId).map((v) => ({
            value: encodeViewSource({ kind: "tasks-view", viewId: v.id }),
            label: v.name,
          }))
        : [],
      projects: tasksOn
        ? viewProjects(buckets).map((b) => ({
            value: encodeViewSource({ kind: "tasks-place", place: b.id }),
            label: b.name,
          }))
        : [],
      chat: viewChannels(channels, anwOn).map((c) => ({
        value: encodeViewSource({ kind: "chat-channel", channelId: c.id }),
        label: channelLabel(c) ?? "Channel",
      })),
    }),
    [tasksOn, views, userId, buckets, channels, anwOn],
  );

  const value = source ? encodeViewSource(source) : undefined;
  const known =
    value !== undefined && Object.values(groups).some((g) => g.some((i) => i.value === value));
  const urgencyHere = URGENCY_SIZES.includes(widget.size);

  return (
    <>
      <div className="flex flex-col gap-2">
        <Eyebrow as="p">List</Eyebrow>
        <Select
          value={known ? value : ""}
          onValueChange={(next) => {
            const picked = decodeViewSource(next);
            if (picked) updateConfig(viewSourcePatch(picked));
          }}
        >
          <SelectTrigger className="w-64" aria-label="List">
            <SelectValue placeholder="Pick a saved list" />
          </SelectTrigger>
          <SelectContent>
            <PickGroup items={groups.places} label={<SelectLabel>Tasks</SelectLabel>} />
            <PickGroup items={groups.saved} label={<SelectLabel>Saved views</SelectLabel>} />
            <PickGroup items={groups.projects} label={<SelectLabel>Projects</SelectLabel>} />
            <PickGroup items={groups.chat} label={<SelectLabel>Chat</SelectLabel>} />
          </SelectContent>
        </Select>
      </div>

      {offersUrgency(source) ? (
        <div className="flex flex-col gap-2">
          <Eyebrow as="p">Shows</Eyebrow>
          <SegmentedControl
            aria-label="Shows"
            size="sm"
            className="self-start"
            value={widget.config.face === "urgency" ? "urgency" : "list"}
            items={[
              { value: "list", label: "List" },
              { value: "urgency", label: "By urgency" },
            ]}
            onValueChange={(next) =>
              updateConfig({ face: next === "urgency" ? "urgency" : "list" })
            }
          />
          {!urgencyHere ? (
            <p className="text-xs text-subtle-foreground">By urgency draws at 2×2 and 4×2</p>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

type PickItem = { value: string; label: string };

/** One module's lists in the picker; nothing when it has none. */
function PickGroup({ items, label }: { items: readonly PickItem[]; label: ReactNode }) {
  if (items.length === 0) return null;
  return (
    <SelectGroup>
      {label}
      {items.map((i) => (
        <SelectItem key={i.value} value={i.value}>
          {i.label}
        </SelectItem>
      ))}
    </SelectGroup>
  );
}

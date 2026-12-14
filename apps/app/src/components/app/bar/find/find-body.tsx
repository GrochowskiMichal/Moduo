// The bar's Search body (SN-3): what sits under the line once you type, drawn to the frames
// #find-results (everywhere: Top result, then a group per module in tab order),
// #find-everywhere / scoped (one module's rows, its filters above), #find-nothing (nothing
// here, the first three from everywhere), #find-mail (Mail's filters and "See all in Email"),
// #find-loading, #find-error and #find-offline (one quiet line, what's here stays).
// Pure presentation over useFind's answer.

import type { SearchAllRow, SearchHit } from "@contracts/search";
import type { TaskStatusCategory } from "@contracts/vocabularies";
import { Search } from "lucide-react";

import { Button } from "../../../ui/button";
import { ChipButton } from "../../../ui/chip";
import { CommandGroup, CommandItem } from "../../../ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../../../ui/dropdown-menu";
import { RecentGroup, ResultRow } from "../../result-row";
import type { BarModuleId, BarTab } from "../scope";
import { moduleOfRow, showAllText } from "./find-view";
import {
  applyLensChip,
  DUE_LABEL,
  type DueChoice,
  LENS,
  type LensChip,
  lensChipOn,
  STATUS_LABEL,
  type TaskLens,
  type TaskLensKey,
} from "./lens";
import type { FindData, TaskChoices } from "./use-find";

const NOTICE_TEXT = {
  offline: "Offline. Showing what's on this device.",
  error: "Search couldn't reach the server. Showing Recent and what's on this device.",
  timeout: "Search took too long. Try fewer words.",
} as const;

const SEE_ALL_TEXT = { email: "See all in Email", chat: "See all in Chat" } as const;

function QuietLine({
  children,
  slot,
  role = "status",
}: {
  children: React.ReactNode;
  slot: string;
  role?: "status" | "alert";
}) {
  return (
    <div
      role={role}
      data-slot={slot}
      className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground"
    >
      {children}
    </div>
  );
}

/** The Tasks filters: menus over this computer's copy (status, assignee, project, due). */
function TaskLensMenu({
  chip,
  lens,
  choices,
  onLens,
  refocus,
}: {
  chip: Extract<LensChip, { kind: "menu" }>;
  lens: TaskLens;
  choices: TaskChoices;
  onLens: (lens: TaskLens) => void;
  refocus: () => void;
}) {
  const key: TaskLensKey = chip.id;
  const value = lens[key] ?? "";
  const options: Array<{ value: string; label: string }> =
    key === "status"
      ? (Object.keys(STATUS_LABEL) as TaskStatusCategory[]).map((s) => ({
          value: s,
          label: STATUS_LABEL[s],
        }))
      : key === "due"
        ? (Object.keys(DUE_LABEL) as DueChoice[]).map((d) => ({ value: d, label: DUE_LABEL[d] }))
        : key === "assignee"
          ? [
              { value: "none", label: "Unassigned" },
              ...choices.members.map((m) => ({ value: m.id, label: m.name })),
            ]
          : choices.projects.map((p) => ({ value: p.id, label: p.name }));
  const picked = options.find((o) => o.value === value);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <ChipButton size="xs" active={!!picked} onMouseDown={(e) => e.preventDefault()}>
          {picked ? `${chip.label}: ${picked.label}` : chip.label}
        </ChipButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          refocus();
        }}
      >
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(v) => {
            const next = { ...lens };
            if (v === value) delete next[key];
            else (next as Record<string, string>)[key] = v;
            onLens(next);
          }}
        >
          {options.map((o) => (
            <DropdownMenuRadioItem key={o.value} value={o.value}>
              {o.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function LensRow({
  module,
  query,
  onQuery,
  lens,
  onLens,
  choices,
  onPage,
  refocus,
}: {
  module: BarModuleId;
  query: string;
  onQuery: (q: string) => void;
  lens: TaskLens;
  onLens: (lens: TaskLens) => void;
  choices: TaskChoices;
  onPage: () => void;
  refocus: () => void;
}) {
  const chips = LENS[module];
  if (!chips || chips.length === 0) return null;
  return (
    <div data-slot="bar-lens" className="flex flex-wrap items-center gap-1 px-2 pt-1 pb-1.5">
      {chips.map((chip) =>
        chip.kind === "menu" ? (
          <TaskLensMenu
            key={chip.id}
            chip={chip}
            lens={lens}
            choices={choices}
            onLens={onLens}
            refocus={refocus}
          />
        ) : (
          <ChipButton
            key={chip.id}
            size="xs"
            active={chip.kind !== "page" && lensChipOn(chip, query)}
            aria-pressed={chip.kind === "toggle" ? lensChipOn(chip, query) : undefined}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (chip.kind === "page") onPage();
              else onQuery(applyLensChip(chip, query));
            }}
          >
            {chip.label}
          </ChipButton>
        ),
      )}
    </div>
  );
}

export type FindBodyProps = {
  data: FindData;
  query: string;
  onQuery: (q: string) => void;
  scope: BarModuleId;
  tabs: readonly BarTab[];
  /** "Show all N" and "Everywhere": scope the bar to that module. */
  onScope: (scope: BarModuleId) => void;
  numberLabel: (n: number) => string;
  lens: TaskLens;
  onLens: (lens: TaskLens) => void;
  refocus: () => void;
  now?: Date;
};

export function FindBody({
  data,
  query,
  onQuery,
  scope,
  tabs,
  onScope,
  numberLabel,
  lens,
  onLens,
  refocus,
  now,
}: FindBodyProps) {
  const trimmed = query.trim();
  const { view } = data;
  const tabOf = (m: BarModuleId) => tabs.find((t) => t.id === m) ?? null;

  const row = (r: SearchAllRow, opts: { isTop?: boolean; trailing?: React.ReactNode } = {}) => (
    <ResultRow
      key={`${r.entity_type}:${r.entity_id}`}
      row={r}
      query={trimmed}
      isTop={!!opts.isTop}
      taskId={r.entity_type === "task" ? data.taskIds?.get(r.entity_id) : undefined}
      fileCount={data.fileCounts?.get(r.entity_id) ?? 0}
      now={now}
      onOpen={(hit: SearchHit) => data.openRow(hit)}
      ageAt={r.updated_at}
      trailing={opts.trailing}
    />
  );

  // Before typing: Recent, scoped to the module you're in (SN-4 adds the actions).
  if (!data.searching) {
    const rows = data.recent
      ? scope === "home"
        ? data.recent.rows
        : data.recent.rows.filter((r) => moduleOfRow(r) === scope)
      : [];
    if (!data.recent || rows.length === 0) return null;
    return (
      <RecentGroup
        recent={{ ...data.recent, rows }}
        taskIds={data.taskIds}
        now={now}
        onOpen={data.openRow}
      />
    );
  }

  const busyText =
    scope === "email" && data.mailOnDevice
      ? "Still searching the server. Mail on this computer so far:"
      : "Still searching the server. Results so far:";

  return (
    <>
      {data.notice ? (
        <QuietLine slot="bar-notice">
          <span>{NOTICE_TEXT[data.notice]}</span>
          {data.notice === "error" ? (
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto"
              onMouseDown={(e) => e.preventDefault()}
              onClick={data.retry}
            >
              Retry
            </Button>
          ) : null}
        </QuietLine>
      ) : data.busy ? (
        <QuietLine slot="bar-busy">{busyText}</QuietLine>
      ) : null}

      {view.kind !== "everywhere" ? (
        <LensRow
          module={view.module}
          query={query}
          onQuery={onQuery}
          lens={lens}
          onLens={onLens}
          choices={data.taskChoices}
          onPage={() => data.seeAll("chat")}
          refocus={refocus}
        />
      ) : null}

      {view.kind === "everywhere" ? (
        <>
          {view.top ? (
            <CommandGroup heading="Top result">{row(view.top, { isTop: true })}</CommandGroup>
          ) : null}
          {view.groups.map((group) => (
            <CommandGroup
              key={group.module}
              heading={
                <span className="flex items-center gap-2">
                  <span>{group.heading}</span>
                  <span className="font-mono normal-case">{numberLabel(group.n)}</span>
                </span>
              }
            >
              {group.rows.map((r) => row(r))}
              {group.more ? (
                <CommandItem
                  value={`show-all:${group.module}`}
                  onSelect={() => onScope(group.module)}
                  className="text-muted-foreground"
                >
                  <Search />
                  <span>{showAllText(group.total)}</span>
                </CommandItem>
              ) : null}
            </CommandGroup>
          ))}
        </>
      ) : null}

      {view.kind === "scoped" ? (
        <CommandGroup>
          {view.rows.map((r) => row(r))}
          {view.seeAll && data.canSeeAll(view.seeAll) ? (
            <CommandItem
              value={`action:see-all-in-${view.seeAll}`}
              onSelect={() => view.seeAll && data.seeAll(view.seeAll)}
            >
              <Search />
              <span>{SEE_ALL_TEXT[view.seeAll]}</span>
            </CommandItem>
          ) : null}
        </CommandGroup>
      ) : null}

      {view.kind === "nothing" && !data.busy && !data.notice ? (
        <>
          <QuietLine slot="bar-nothing">
            No matches in {tabOf(view.module)?.label ?? "this module"} for “{trimmed}”
          </QuietLine>
          {view.everywhere.length > 0 ? (
            <CommandGroup
              heading={
                <span className="flex items-center gap-2">
                  <span>Everywhere</span>
                  <span className="font-mono normal-case">{numberLabel(1)}</span>
                </span>
              }
            >
              {view.everywhere.map((r) => {
                const m = moduleOfRow(r);
                const label = m ? tabOf(m)?.label : undefined;
                return row(r, {
                  trailing: label ? (
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">{label}</span>
                  ) : undefined,
                });
              })}
            </CommandGroup>
          ) : null}
        </>
      ) : null}
    </>
  );
}

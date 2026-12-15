// The bar's Search body (SN-3): what sits under the line once you type, drawn to the frames
// #find-results (everywhere: Top result, then a group per module in tab order),
// #find-everywhere / scoped (one module's rows, its filters above), #find-nothing (nothing
// here, the first three from everywhere), #find-mail (Mail's filters and "See all in Email"),
// #find-loading, #find-error and #find-offline (one quiet line, what's here stays).
// Pure presentation over useFind's answer.

import type { SearchAllRow, SearchFilterChoice, SearchHit } from "@contracts/search";
import type { TaskStatusCategory } from "@contracts/vocabularies";
import { Search } from "lucide-react";

import { contactStatusMeta } from "../../../../features/contacts/status";
import { cn } from "../../../../lib/utils";
import { Button } from "../../../ui/button";
import { ChipButton } from "../../../ui/chip";
import { CommandGroup, CommandItem } from "../../../ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../../../ui/dropdown-menu";
import { RecentGroup, ResultRow } from "../../result-row";
import type { BarModuleId, BarTab } from "../scope";
import { type FindView, moduleOfRow, showAllText } from "./find-view";
import {
  applyLensChip,
  DATE_LABEL,
  DUE_LABEL,
  type DueChoice,
  EDITED_LABEL,
  type FindLens,
  FOLDER_SECTIONS,
  LENS,
  type LensChip,
  lensChipOn,
  NO_STATUS,
  STATUS_LABEL,
  type TaskLensKey,
} from "./lens";
import type { ServerChoices } from "./server-choices";
import type { FindData, TaskChoices } from "./use-find";

const NOTICE_TEXT = {
  offline: "Offline. Showing what's on this device.",
  error: "Search couldn't reach the server. Showing Recent and what's on this device.",
  timeout: "Search took too long. Try fewer words.",
} as const;

/** A group's heading: the module's name and its number (⌘3), as the frame draws it. */
function groupTitle(label: string, key: string) {
  return (
    <span className="flex items-center gap-2">
      <span>{label}</span>
      <span className="font-mono normal-case">{key}</span>
    </span>
  );
}

/** The frame's group headings: sentence case at the small text size, not small caps. */
const GROUP = cn(
  "[&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:normal-case",
  "[&_[cmdk-group-heading]]:tracking-normal",
);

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
  lens: FindLens;
  choices: TaskChoices;
  onLens: (lens: FindLens) => void;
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

type MenuOption = { value: string; label: string; detail?: string | null };

/** A server chip's options: fixed spans, or the values the server listed (null: loading). */
function serverOptions(
  chip: Extract<LensChip, { kind: "server" }>,
  choices: readonly SearchFilterChoice[] | null,
): MenuOption[] | null {
  if (chip.id === "edited")
    return Object.entries(EDITED_LABEL).map(([value, label]) => ({ value, label }));
  if (chip.id === "date")
    return Object.entries(DATE_LABEL).map(([value, label]) => ({ value, label }));
  const listed: MenuOption[] | null = choices
    ? choices
        .filter((c) => c.filter === chip.choices)
        .map((c) => ({ value: c.value, label: c.label, detail: c.detail }))
    : null;
  if (chip.id === "folder") return [...FOLDER_SECTIONS, ...(listed ?? [])];
  if (chip.id === "contactStatus" && listed) {
    // Named as Contacts names them; "" is a person with no status: "No status", last.
    const none = listed.some((o) => o.value === "");
    const named = listed
      .filter((o) => o.value !== "")
      .map((o) => ({ ...o, label: contactStatusMeta(o.value).label }));
    return none ? [...named, { value: NO_STATUS, label: "No status" }] : named;
  }
  return listed;
}

/** Notes', Calendar's and Contacts' filters: menus the server filters by (SN-15). */
function ServerLensMenu({
  chip,
  lens,
  choices,
  onLens,
  refocus,
}: {
  chip: Extract<LensChip, { kind: "server" }>;
  lens: FindLens;
  choices: readonly SearchFilterChoice[] | null;
  onLens: (lens: FindLens) => void;
  refocus: () => void;
}) {
  const key = chip.id;
  const value = lens[key] ?? "";
  const options = serverOptions(chip, choices);
  const picked = options?.find((o) => o.value === value);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <ChipButton size="xs" active={!!value} onMouseDown={(e) => e.preventDefault()}>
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
        {options === null ? (
          <DropdownMenuItem disabled>Loading</DropdownMenuItem>
        ) : options.length === 0 ? (
          <DropdownMenuItem disabled>None yet</DropdownMenuItem>
        ) : (
          <DropdownMenuRadioGroup
            value={value}
            onValueChange={(v) => {
              const next = { ...lens };
              if (v === value) delete next[key];
              else next[key] = v;
              onLens(next);
            }}
          >
            {options.map((o) => (
              <DropdownMenuRadioItem key={o.value} value={o.value}>
                <span className="truncate">{o.label}</span>
                {o.detail ? (
                  <span className="ml-auto truncate pl-3 text-xs text-muted-foreground">
                    {o.detail}
                  </span>
                ) : null}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        )}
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
  serverChoices,
  onPage,
  refocus,
}: {
  module: BarModuleId;
  query: string;
  onQuery: (q: string) => void;
  lens: FindLens;
  onLens: (lens: FindLens) => void;
  choices: TaskChoices;
  serverChoices: ServerChoices;
  onPage: () => void;
  refocus: () => void;
}) {
  // A database that can't filter yet shows no server chips (one would only fail the search).
  const chips = LENS[module]?.filter((c) => c.kind !== "server" || serverChoices !== "missing");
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
        ) : chip.kind === "server" ? (
          <ServerLensMenu
            key={chip.id}
            chip={chip}
            lens={lens}
            choices={serverChoices === "missing" ? null : serverChoices}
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
  lens: FindLens;
  onLens: (lens: FindLens) => void;
  refocus: () => void;
  now?: Date;
};

type RowOpts = { isTop?: boolean; trailing?: React.ReactNode };
type DrawRow = (r: SearchAllRow, opts?: RowOpts) => React.ReactNode;

/** Before typing: Recent, scoped to the module you're in (SN-4 adds the actions). */
function RecentBody({ data, scope, now }: Pick<FindBodyProps, "data" | "scope" | "now">) {
  const recent = data.recent;
  if (!recent) return null;
  const rows = scope === "home" ? recent.rows : recent.rows.filter((r) => moduleOfRow(r) === scope);
  if (rows.length === 0) return null;
  return (
    <RecentGroup
      recent={{ ...recent, rows }}
      taskIds={data.taskIds}
      now={now}
      onOpen={data.openRow}
    />
  );
}

/** One quiet line: why the server's rows are missing, or that it's still asking. */
function FindNotice({ data, scope }: Pick<FindBodyProps, "data" | "scope">) {
  if (data.notice) {
    return (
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
    );
  }
  if (!data.busy) return null;
  const mail = scope === "email" && data.mailOnDevice;
  return (
    <QuietLine slot="bar-busy">
      {mail
        ? "Still searching the server. Mail on this computer so far:"
        : "Still searching the server. Results so far:"}
    </QuietLine>
  );
}

function EverywhereGroups({
  view,
  row,
  onScope,
  numberLabel,
}: {
  view: Extract<FindView, { kind: "everywhere" }>;
  row: DrawRow;
  onScope: (scope: BarModuleId) => void;
  numberLabel: (n: number) => string;
}) {
  return (
    <>
      {view.top ? (
        <CommandGroup className={GROUP} heading="Top result">
          {row(view.top, { isTop: true })}
        </CommandGroup>
      ) : null}
      {view.groups.map((group, i) => (
        <CommandGroup
          // A module can show twice when a late answer goes below the highlight.
          key={`${group.module}:${i}`}
          className={GROUP}
          heading={groupTitle(group.heading, numberLabel(group.n))}
        >
          {group.rows.map((r) => row(r))}
          {group.more ? (
            <CommandItem
              value={`show-all:${group.module}:${i}`}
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
  );
}

function ScopedRows({
  view,
  row,
  data,
}: {
  view: Extract<FindView, { kind: "scoped" }>;
  row: DrawRow;
  data: FindData;
}) {
  const seeAll = view.seeAll && data.canSeeAll(view.seeAll) ? view.seeAll : null;
  return (
    <CommandGroup>
      {view.rows.map((r) => row(r))}
      {seeAll ? (
        <CommandItem value={`action:see-all-in-${seeAll}`} onSelect={() => data.seeAll(seeAll)}>
          <Search />
          <span>{SEE_ALL_TEXT[seeAll]}</span>
        </CommandItem>
      ) : null}
    </CommandGroup>
  );
}

function NothingHere({
  view,
  row,
  query,
  tabs,
  numberLabel,
}: {
  view: Extract<FindView, { kind: "nothing" }>;
  row: DrawRow;
  query: string;
  tabs: readonly BarTab[];
  numberLabel: (n: number) => string;
}) {
  const labelOf = (m: BarModuleId | null) => (m ? tabs.find((t) => t.id === m)?.label : undefined);
  return (
    <>
      <QuietLine slot="bar-nothing">
        No matches in {labelOf(view.module) ?? "this module"} for “{query}”
      </QuietLine>
      {view.everywhere.length > 0 ? (
        <CommandGroup className={GROUP} heading={groupTitle("Everywhere", numberLabel(1))}>
          {view.everywhere.map((r) => {
            const label = labelOf(moduleOfRow(r));
            return row(r, {
              trailing: label ? (
                <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
              ) : undefined,
            });
          })}
        </CommandGroup>
      ) : null}
    </>
  );
}

export function FindBody(props: FindBodyProps) {
  const { data, query, onQuery, scope, tabs, onScope, numberLabel, lens, onLens, refocus, now } =
    props;
  const trimmed = query.trim();
  const { view } = data;

  const row: DrawRow = (r, opts = {}) => (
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

  if (!data.searching) return <RecentBody data={data} scope={scope} now={now} />;

  return (
    <>
      <FindNotice data={data} scope={scope} />
      {data.notice === "error" ? <RecentBody data={data} scope={scope} now={now} /> : null}
      {view.kind !== "everywhere" ? (
        <LensRow
          module={view.module}
          query={query}
          onQuery={onQuery}
          lens={lens}
          onLens={onLens}
          choices={data.taskChoices}
          serverChoices={data.serverChoices}
          onPage={() => data.seeAll("chat")}
          refocus={refocus}
        />
      ) : null}
      {view.kind === "everywhere" ? (
        <EverywhereGroups view={view} row={row} onScope={onScope} numberLabel={numberLabel} />
      ) : null}
      {view.kind === "scoped" ? <ScopedRows view={view} row={row} data={data} /> : null}
      {view.kind === "nothing" && !data.pending && !data.notice ? (
        <NothingHere view={view} row={row} query={trimmed} tabs={tabs} numberLabel={numberLabel} />
      ) : null}
    </>
  );
}

// GS-3 — ⌘K's look (specs/global-search.md §Product behavior 3–7, §Edge cases):
// the input, the type chips under it (Tab and Shift+Tab move between them, focus
// stays in the input), one Top result, the groups in their fixed order with
// "Show all N", then the matching actions. Pure presentation: the container
// (`global-command-palette.tsx`) owns the search and passes the answer in, so
// the stories can draw every state. GS-8: with an empty query, Recent (what you
// opened last, each removable, and "Clear recent") sits above the actions.

import type { SearchAllRow, SearchHit } from "@contracts/search";
import { Search } from "lucide-react";
import { type ComponentType, type KeyboardEvent, useState } from "react";

import {
  type PaletteChip,
  type PaletteChipKey,
  type PaletteGroupKey,
  type PaletteView,
  showAllLabel,
  stepChip,
} from "../../lib/palette-search";
import { ChipButton } from "../ui/chip";
import {
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "../ui/command";
import { type PaletteRecent, RecentGroup, ResultRow } from "./result-row";

export type { PaletteRecent } from "./result-row";

const DEFAULT_PLACEHOLDER = "Search messages, tasks, notes, contacts… or jump to a page";
/** With the Email chip on, the input teaches the mail operators (specs/mail-v3.md §11, AC37). */
export const MAIL_PLACEHOLDER = "Search mail: from: subject: has:attachment is:unread";
const placeholderFor = (chip: PaletteChipKey) =>
  chip === "email" ? MAIL_PLACEHOLDER : DEFAULT_PLACEHOLDER;

export type PaletteAction = {
  id: string;
  label: string;
  icon: ComponentType;
  shortcut?: string;
  run: () => void;
};

export type PaletteActionGroup = { heading: string; actions: PaletteAction[] };

/** Why the server's answer is missing: offline (or any error), or it gave up. */
export type PaletteNotice = "offline" | "timeout" | null;

const NOTICE_TEXT: Record<Exclude<PaletteNotice, null>, string> = {
  offline: "Search needs a connection; showing what's on this device",
  timeout: "Search took too long, try fewer words",
};

export type GlobalSearchPaletteProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  query: string;
  onQueryChange: (query: string) => void;
  chips: PaletteChip[];
  chip: PaletteChipKey;
  onChipChange: (chip: PaletteChipKey) => void;
  /** The laid-out answer (`buildPaletteView`). */
  view: PaletteView;
  /** The query is searched (two characters, a word that isn't excluded). */
  searching: boolean;
  /** A reply is taking longer than 300 ms: draw the thin progress line. */
  slow: boolean;
  notice: PaletteNotice;
  /** The search finished and found nothing (no rows, no actions). */
  noResults: boolean;
  actionGroups: PaletteActionGroup[];
  /** Shown while the query isn't searched (GS-8). */
  recent?: PaletteRecent | null;
  /** Chat's own search for the same words (filters, paging); null without Chat. */
  onSeeAllInChat?: (() => void) | null;
  onOpenRow: (row: SearchHit) => void;
  onShowAll: (group: PaletteGroupKey) => void;
  onSearchEverything: () => void;
  /** A task's ID by task id, from the workspace's Tasks copy (MOD-144). */
  taskIds?: ReadonlyMap<string, string> | null;
  /** A task's file count (AT-3). */
  fileCounts?: ReadonlyMap<string, number> | null;
  /** "Now" for the ages (stories pin it). */
  now?: Date;
};


function TypeChips({
  chips,
  chip,
  onChipChange,
}: Pick<GlobalSearchPaletteProps, "chips" | "chip" | "onChipChange">) {
  if (chips.length < 2) return null;
  return (
    <div
      role="radiogroup"
      aria-label="Filter by type"
      className="flex flex-wrap gap-1 border-b border-border px-3 py-2"
    >
      {chips.map((c) => (
        <ChipButton
          key={c.key}
          role="radio"
          aria-checked={c.key === chip}
          active={c.key === chip}
          size="xs"
          shape="full"
          // Tab moves the chips from the input; the chips themselves are not
          // tab stops, and a click keeps focus in the input.
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onChipChange(c.key)}
        >
          {c.label}
        </ChipButton>
      ))}
    </div>
  );
}

function NoResults({
  query,
  narrowed,
  onSearchEverything,
}: {
  query: string;
  narrowed: boolean;
  onSearchEverything: () => void;
}) {
  return (
    <>
      {/* Not cmdk's Empty: it hides itself while any item (an action,
          "Search everything") is listed. */}
      <div role="status" className="py-6 text-center text-sm text-muted-foreground">
        No matches for '{query}'
      </div>
      {narrowed ? (
        <CommandGroup>
          <CommandItem value="action:search-everything" onSelect={onSearchEverything}>
            <Search />
            <span>Search everything</span>
          </CommandItem>
        </CommandGroup>
      ) : null}
    </>
  );
}

/** Actions whose label matches, below the results (Q4). */
function ActionGroups({ groups }: { groups: PaletteActionGroup[] }) {
  return groups.map((group) =>
    group.actions.length > 0 ? (
      <CommandGroup key={group.heading} heading={group.heading}>
        {group.actions.map(({ id, label, icon: Icon, shortcut, run }) => (
          <CommandItem key={id} value={`action:${id}`} onSelect={run}>
            <Icon />
            <span>{label}</span>
            {shortcut ? <CommandShortcut>{shortcut}</CommandShortcut> : null}
          </CommandItem>
        ))}
      </CommandGroup>
    ) : null,
  );
}

/** A thin line, only once a reply takes longer than 300 ms (Q22). */
function ProgressLine({ slow }: { slow: boolean }) {
  return (
    <div className="h-px">
      {slow ? (
        <div
          data-slot="palette-progress"
          role="progressbar"
          aria-label="Searching"
          className="track-pulse h-px w-full bg-muted-foreground"
        />
      ) : null}
    </div>
  );
}

export function GlobalSearchPalette({
  open,
  onOpenChange,
  query,
  onQueryChange,
  chips,
  chip,
  onChipChange,
  view,
  searching,
  slow,
  notice,
  noResults,
  actionGroups,
  recent,
  onSeeAllInChat,
  onOpenRow,
  onShowAll,
  onSearchEverything,
  taskIds,
  fileCounts,
  now,
}: GlobalSearchPaletteProps) {
  const trimmed = query.trim();
  const results = searching ? view : { top: null, groups: [] };

  // cmdk keeps its highlight on whatever was first when the list last changed
  // (an action) while the server's answer is on its way:
  // when a new answer arrives, Enter opens its first row (the Top result, or
  // with a chip the first of its groups).
  const first = results.top ?? results.groups[0]?.rows[0] ?? null;
  const topValue = first ? `entity:${first.entity_type}:${first.entity_id}` : null;
  const [selected, setSelected] = useState("");
  const [seenTop, setSeenTop] = useState<string | null>(null);
  if (topValue !== seenTop) {
    setSeenTop(topValue);
    if (topValue) setSelected(topValue);
  }

  // Tab and Shift+Tab move between the chips; focus never leaves the input.
  const onInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Tab" || e.altKey || e.metaKey || e.ctrlKey || chips.length < 2) return;
    e.preventDefault();
    onChipChange(stepChip(chips, chip, e.shiftKey ? -1 : 1));
  };

  const row = (r: SearchAllRow, isTop = false) => (
    <ResultRow
      key={`${r.entity_type}:${r.entity_id}`}
      row={r}
      query={trimmed}
      isTop={isTop}
      taskId={r.entity_type === "task" ? taskIds?.get(r.entity_id) : undefined}
      fileCount={fileCounts?.get(r.entity_id) ?? 0}
      now={now}
      onOpen={onOpenRow}
      ageAt={r.updated_at}
    />
  );
  const groups = (list: PaletteView["groups"]) =>
    list.map((group) => (
      <CommandGroup key={group.key} heading={group.heading}>
        {group.rows.map((r) => row(r))}
        {group.more ? (
          <CommandItem
            value={`show-all:${group.key}`}
            onSelect={() => onShowAll(group.key)}
            className="text-muted-foreground"
          >
            <Search />
            <span>{showAllLabel(group.total)}</span>
          </CommandItem>
        ) : null}
      </CommandGroup>
    ));

  const showSeeAllInChat = onSeeAllInChat && searching && (chip === "all" || chip === "chat");
  const showRecent = !searching && !!recent && recent.rows.length > 0;

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      className="max-w-xl"
      commandProps={{ shouldFilter: false, value: selected, onValueChange: setSelected }}
    >
      <CommandInput
        value={query}
        onValueChange={onQueryChange}
        onKeyDown={onInputKeyDown}
        placeholder={placeholderFor(chip)}
      />
      <TypeChips chips={chips} chip={chip} onChipChange={onChipChange} />
      <ProgressLine slow={slow} />
      <CommandList>
        {searching && notice ? (
          <div
            role="status"
            data-slot="palette-notice"
            className="px-3 py-2 text-xs text-muted-foreground"
          >
            {NOTICE_TEXT[notice]}
          </div>
        ) : null}
        {results.top ? (
          <CommandGroup heading="Top result">{row(results.top, true)}</CommandGroup>
        ) : null}
        {groups(results.groups)}
        {showSeeAllInChat ? (
          <CommandGroup>
            <CommandItem value="action:see-all-in-chat" onSelect={onSeeAllInChat}>
              <Search />
              <span>See all in Chat</span>
            </CommandItem>
          </CommandGroup>
        ) : null}
        {noResults ? (
          <NoResults
            query={trimmed}
            narrowed={chip !== "all"}
            onSearchEverything={onSearchEverything}
          />
        ) : null}
        {showRecent ? (
          <RecentGroup recent={recent} taskIds={taskIds} now={now} onOpen={onOpenRow} />
        ) : null}
        <ActionGroups groups={actionGroups} />
      </CommandList>
    </CommandDialog>
  );
}

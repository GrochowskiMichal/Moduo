// Mail's search in the list header (specs/mail-v4.md §10; #search, 2a:search-suggest):
// the query field, "+ Save as search" and "Close Esc". While you type it is a plain
// field with the suggestions under it (arrows and ↵ pick one; the first Esc closes only
// them, the next the search: call 99); once the query runs it
// reads as drawn, words as text and recognised filters and dates as chips. Every piece
// renders as text, never as HTML.

import { FileText, History, Plus, Search } from "lucide-react";
import { type KeyboardEvent, useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";

import {
  applySuggestion,
  flatSuggestions,
  type V4Suggestion,
  type V4SuggestionGroup,
  v4Suggestions,
} from "../search/v4-query";
import { V4HeaderRow } from "./mail-list-header";
import type { V4Search } from "./use-v4-search";

const CHIP =
  "inline-flex h-(--ctrl-h-xs) shrink-0 items-center rounded-sm bg-state-hover px-2 text-2xs font-medium whitespace-nowrap text-foreground ring-1 ring-hairline ring-inset";

/** The query as it ran: words as text, filters and dates as chips. */
function QueryText({ search }: { search: V4Search }) {
  if (search.parsed.parts.length === 0)
    return <span className="truncate text-muted-foreground">Search mail</span>;
  return (
    <>
      {search.parsed.parts.map((p, i) =>
        p.chip ? (
          <span key={i} data-search-chip className={CHIP}>
            {p.chip}
          </span>
        ) : (
          <span key={i} className="shrink-0 whitespace-nowrap">
            {p.text}
          </span>
        ),
      )}
    </>
  );
}

function Option({
  s,
  id,
  on,
  alone,
  onPick,
}: {
  s: V4Suggestion;
  id: string;
  on: boolean;
  /** The row's only option: the row shows it highlighted, not the words. */
  alone: boolean;
  onPick: (s: V4Suggestion) => void;
}) {
  return (
    // An option of the field's listbox: the field keeps focus (aria-activedescendant).
    <span
      id={id}
      role="option"
      aria-selected={on}
      data-search-option={s.id}
      onMouseDown={(e) => e.preventDefault()}
      onClick={alone ? undefined : () => onPick(s)}
      className={cn(
        "cursor-default rounded-sm py-0.5",
        alone ? "flex-1" : "px-0.5",
        !alone && (on ? "bg-state-active text-foreground" : "hover:bg-state-hover"),
      )}
    >
      {s.label}
    </span>
  );
}

/** One row of the list: a date with its range, a few filters, a recent search. */
function SuggestionRow({
  row,
  ids,
  active,
  onPick,
}: {
  row: V4Suggestion[];
  ids: (s: V4Suggestion) => { id: string; on: boolean };
  active: boolean;
  onPick: (s: V4Suggestion) => void;
}) {
  const lead = row[0]!;
  const Icon = lead.icon === "history" ? History : lead.icon === "file" ? FileText : null;
  return (
    <div
      className={cn(
        "flex min-h-(--row-h-sm) items-center gap-2 rounded-sm px-2 text-sm",
        lead.icon === "history" ? "text-muted-foreground" : "text-foreground",
        row.length === 1 && (active ? "bg-state-active" : "hover:bg-state-hover"),
      )}
      onMouseDown={(e) => e.preventDefault()}
      onClick={row.length === 1 ? () => onPick(lead) : undefined}
    >
      {Icon ? <Icon aria-hidden className="size-icon-sm shrink-0 text-muted-foreground" /> : null}
      <span className="flex min-w-0 flex-1 flex-wrap items-center">
        {row.map((s, i) => (
          <span key={s.id} className="flex items-center">
            <Option s={s} {...ids(s)} alone={row.length === 1} onPick={onPick} />
            {i < row.length - 1 ? <span aria-hidden>,&nbsp;</span> : null}
          </span>
        ))}
      </span>
      {lead.hint ? (
        <span className="shrink-0 text-xs text-subtle-foreground">{lead.hint}</span>
      ) : null}
    </div>
  );
}

function Suggestions({
  listId,
  groups,
  active,
  onPick,
}: {
  listId: string;
  groups: readonly V4SuggestionGroup[];
  active: number | null;
  onPick: (s: V4Suggestion) => void;
}) {
  const flat = flatSuggestions(groups);
  const at = (s: V4Suggestion) => flat.indexOf(s);
  return (
    <div
      id={listId}
      role="listbox"
      aria-label="Suggestions"
      data-search-suggestions
      className="absolute top-full left-0 z-(--z-dropdown) mt-1 flex w-96 max-w-full flex-col gap-px rounded-md border border-hairline bg-popover p-1 text-popover-foreground shadow-(--shadow-md)"
    >
      {groups.map((g, gi) => (
        <div
          key={g.id}
          className={cn("flex flex-col gap-px", gi > 0 && "mt-1 border-t border-hairline pt-1")}
        >
          {g.rows.map((row) => (
            <SuggestionRow
              key={row[0]!.id}
              row={row}
              active={row.some((s) => at(s) === active)}
              ids={(s) => ({ id: `${listId}-${at(s)}`, on: at(s) === active })}
              onPick={onPick}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

/** The highlighted suggestion: the one the arrows moved to, else the default. */
function useActive(
  search: V4Search,
  groups: readonly V4SuggestionGroup[],
  fallback: number | null,
) {
  const [moved, setMoved] = useState<{ text: string; index: number } | null>(null);
  const flat = flatSuggestions(groups);
  const firstDate = flat.findIndex((s) =>
    groups
      .find((g) => g.id === "dates")
      ?.rows.flat()
      .includes(s),
  );
  const base = search.narrowing && firstDate >= 0 ? firstDate : fallback;
  const active = moved && moved.text === search.text ? moved.index : base;
  const move = (delta: 1 | -1) => {
    if (flat.length === 0) return;
    const from = active ?? (delta > 0 ? -1 : flat.length);
    setMoved({ text: search.text, index: Math.min(flat.length - 1, Math.max(0, from + delta)) });
  };
  return { active, move, flat };
}

export function V4SearchHead({
  search,
  recents,
  count,
  onSave,
  onClose,
}: {
  search: V4Search;
  recents: readonly string[];
  /** "86 files" beside the field (a Files search). */
  count: string | null;
  /** "+ Save as search", when the query can be saved. */
  onSave: (() => void) | null;
  onClose: () => void;
}) {
  const listId = useId();
  const { groups, active: fallback } = v4Suggestions(search.text, search.ctx, recents);
  const { active: highlighted, move, flat } = useActive(search, groups, fallback);
  // Esc closed the suggestions (call 99): typing or an arrow brings them back.
  const [closed, setClosed] = useState(false);
  const showing = search.editing && flat.length > 0 && !closed;
  const active = showing ? highlighted : null;
  const pick = (s: V4Suggestion) => {
    const next = applySuggestion(search.text, s);
    if (s.whole) search.commit(next);
    else search.setText(next);
  };
  const enter = () => {
    const s = active !== null ? flat[active] : undefined;
    if (s) pick(s);
    else search.commit();
  };
  // While Esc has closed the suggestions, an arrow brings them back (call 99).
  const arrow = (delta: 1 | -1) => (showing ? move(delta) : setClosed(false));
  const keys: Record<string, () => void> = {
    ArrowDown: () => arrow(1),
    ArrowUp: () => arrow(-1),
    Enter: enter,
    // The first Esc closes only the suggestions; the next closes the search (call 99).
    Escape: () => (showing ? setClosed(true) : onClose()),
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // A key the input method is still composing (Japanese, Chinese…) is its own (S21).
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    const run = keys[e.key];
    if (!run) return;
    run();
    e.preventDefault();
    e.stopPropagation();
  };
  const activeId = active !== null ? `${listId}-${active}` : undefined;
  return (
    <V4HeaderRow>
      <div data-mail-search className="relative min-w-0 flex-1">
        <div className="flex h-(--ctrl-h) min-w-0 items-center gap-1.5 rounded-md border border-border bg-input px-2 text-sm text-foreground focus-within:border-ring">
          <Search aria-hidden className="size-icon-sm shrink-0 text-muted-foreground" />
          {search.editing ? (
            <input
              autoFocus
              role="combobox"
              aria-label="Search mail"
              aria-expanded={showing}
              aria-controls={showing ? listId : undefined}
              aria-autocomplete="list"
              aria-activedescendant={activeId}
              value={search.text}
              onChange={(e) => {
                setClosed(false);
                search.setText(e.target.value);
              }}
              onKeyDown={onKeyDown}
              onFocus={() => setClosed(false)}
              onBlur={() => search.setEditing(false)}
              placeholder="Search mail"
              className="h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
            />
          ) : (
            <button
              type="button"
              aria-label={`Search mail: ${search.text.trim() || "empty"}`}
              onClick={() => search.setEditing(true)}
              className="flex h-full min-w-0 flex-1 items-center gap-1.5 overflow-hidden text-left outline-none"
            >
              <QueryText search={search} />
            </button>
          )}
        </div>
        {showing ? (
          <Suggestions listId={listId} groups={groups} active={active} onPick={pick} />
        ) : null}
      </div>
      {count ? (
        <span className="shrink-0 px-1 text-sm text-subtle-foreground tabular-nums">{count}</span>
      ) : null}
      {onSave ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={onSave}
          className="shrink-0 gap-1.5 px-2 text-sm text-muted-foreground"
        >
          <Plus aria-hidden />
          Save as search
        </Button>
      ) : null}
      <Button
        variant="ghost"
        size="sm"
        onClick={onClose}
        className="shrink-0 gap-1.5 px-2 text-sm text-muted-foreground"
      >
        Close
        <Kbd tone="inherit">Esc</Kbd>
      </Button>
    </V4HeaderRow>
  );
}

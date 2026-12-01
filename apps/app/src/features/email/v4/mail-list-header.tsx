// Mail v4's list header (specs/mail-v4.md §2; #default, #long, 2a:inbox-groupopen):
// the place's name, the Inbox tabs (Tabs only) and Display, the header's only
// button besides the tabs. No count line (§0.7): counts sit on the tabs. A tab made
// from a saved search has an × (removes it at once; Undo in the toast); "+" makes a
// tab from a saved search; tabs that don't fit fold into "+N"; the Newsletters tab's
// menu holds "Manage subscriptions" (call 63 a). An opened grouped sender swaps the
// header for Back, its name and count, "Done all ⇧E" and ⋯.

import { ChevronDown, ChevronLeft, Globe, Layers, MoreHorizontal, Plus, X } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { type DisplayControl, DisplayMenu } from "@/components/ui/display-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import type { MailTab } from "@/lib/runtime.types.mail-engine";
import { cn } from "@/lib/utils";

import type { SavedSearch } from "../search/palette";
import { useRoving } from "../shell/roving";
import { foldTabs, sameTab } from "../ui/mail-tabs";
import type { GroupedRow } from "../views/newsletter-groups";
import type { MailDisplay } from "./display";
import { isCompanyDomain } from "./grouped-senders";
import { keyText } from "./keys-platform";
import { MAX_SEARCH_TABS } from "./saved-tabs";
import type { V4TabDef } from "./use-v4-tabs";

const DISPLAY_CONTROLS: readonly DisplayControl<MailDisplay>[] = [
  {
    type: "segmented",
    id: "layout",
    label: "Layout",
    options: [
      { value: "full", label: "Full" },
      { value: "split", label: "Split" },
    ],
  },
  {
    type: "segmented",
    id: "inbox",
    label: "Inbox",
    options: [
      { value: "tabs", label: "Tabs" },
      { value: "sections", label: "Sections" },
      { value: "cards", label: "Cards" },
      { value: "simple", label: "Simple list" },
    ],
  },
  {
    type: "segmented",
    id: "density",
    label: "Density",
    options: [
      { value: "comfortable", label: "Comfortable" },
      { value: "compact", label: "Compact" },
      { value: "dense", label: "Dense" },
    ],
  },
];

/** Display: Layout, Inbox and Density (labelled as Settings → Mail → Display draws them). */
export function V4DisplayMenu({
  value,
  onChange,
}: {
  value: MailDisplay;
  onChange: (next: Partial<MailDisplay>) => void;
}) {
  return (
    <DisplayMenu controls={DISPLAY_CONTROLS} value={value} onValueChange={(next) => onChange(next)}>
      <Button
        variant="ghost"
        size="sm"
        className="shrink-0 gap-1.5 px-2 text-sm text-muted-foreground data-[state=open]:bg-state-active"
      >
        <Layers aria-hidden />
        Display
      </Button>
    </DisplayMenu>
  );
}

/** The header row: aligned with the side cards' title rows. */
export function V4HeaderRow({ children }: { children: ReactNode }) {
  return (
    <div
      data-mail-list-header
      className="flex min-w-0 shrink-0 items-center gap-1 py-(--panel-pad) pr-(--panel-pad) pl-(--panel-inset)"
    >
      <div className="flex min-h-(--row-h) min-w-0 flex-1 items-center gap-1">{children}</div>
    </div>
  );
}

const sameList = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

/** Which tabs fold into "+N" (measured after every render, on resize and fonts). */
function useFold(selected: number) {
  const wrap = useRef<HTMLDivElement | null>(null);
  const more = useRef<HTMLButtonElement | null>(null);
  const tabEls = useRef<(HTMLElement | null)[]>([]);
  const [hidden, setHidden] = useState<number[]>([]);
  const [, remeasure] = useReducer((n: number) => n + 1, 0);
  useLayoutEffect(() => {
    const box = wrap.current;
    if (!box) return;
    const list = box.firstElementChild as HTMLElement | null;
    const gap = list ? parseFloat(getComputedStyle(list).columnGap) || 0 : 0;
    const widths = tabEls.current.map((el) => el?.offsetWidth ?? 0);
    const next = foldTabs(widths, box.clientWidth, selected, more.current?.offsetWidth ?? 32, gap);
    setHidden((prev) => (sameList(prev, next) ? prev : next));
  });
  useEffect(() => {
    let gone = false;
    void document.fonts?.ready.then(() => !gone && remeasure());
    const box = wrap.current;
    const observer =
      box && typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => remeasure()) : null;
    if (box) observer?.observe(box);
    return () => {
      gone = true;
      observer?.disconnect();
    };
  }, []);
  return { wrap, more, tabEls, hidden };
}

const OUT_OF_FLOW = "invisible absolute pointer-events-none";

/** The control on a tab's right: × on your tabs, the menu on Newsletters. */
function TabEnd({
  def,
  onRemove,
  onManageSubscriptions,
}: {
  def: V4TabDef;
  onRemove: (def: V4TabDef) => void;
  onManageSubscriptions?: () => void;
}) {
  const end =
    "invisible absolute top-1/2 right-px flex size-6 -translate-y-1/2 items-center justify-center rounded-sm bg-card text-subtle-foreground group-focus-within/tab:visible group-hover/tab:visible group-data-[on]/tab:visible hover:bg-state-active hover:text-foreground";
  if (def.search)
    return (
      <button
        type="button"
        aria-label={`Remove the ${def.label} tab`}
        onClick={() => onRemove(def)}
        className={end}
      >
        <X aria-hidden className="size-3" />
      </button>
    );
  if (def.tab.kind !== "newsletters" || !onManageSubscriptions) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label="Newsletters tab menu" className={end}>
          <ChevronDown aria-hidden className="size-3" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-48">
        <DropdownMenuItem onSelect={onManageSubscriptions}>Manage subscriptions</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** "+": make a tab from a saved search (up to six). */
function AddTab({
  candidates,
  used,
  onAdd,
}: {
  candidates: readonly SavedSearch[];
  used: number;
  onAdd: (search: SavedSearch) => void;
}) {
  const full = used >= MAX_SEARCH_TABS;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Make a tab from a saved search"
          title="Make a tab"
          className="flex h-6.5 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-state-hover hover:text-foreground"
        >
          <Plus aria-hidden className="size-icon-xs" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56">
        {candidates.length === 0 ? (
          <DropdownMenuItem disabled>No saved search to make a tab of</DropdownMenuItem>
        ) : (
          candidates.map((s) => (
            <DropdownMenuItem key={s.id} disabled={full} onSelect={() => onAdd(s)}>
              {s.name}
              <DropdownMenuShortcut>{`${used} of ${MAX_SEARCH_TABS} used`}</DropdownMenuShortcut>
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function V4Tabs({
  tabs,
  current,
  candidates,
  searchTabCount,
  onSelect,
  onRemove,
  onAdd,
  onManageSubscriptions,
}: {
  tabs: readonly V4TabDef[];
  current: MailTab;
  candidates: readonly SavedSearch[];
  searchTabCount: number;
  onSelect: (tab: MailTab) => void;
  onRemove: (def: V4TabDef) => void;
  onAdd: (search: SavedSearch) => void;
  onManageSubscriptions?: () => void;
}) {
  const selected = Math.max(
    0,
    tabs.findIndex((t) => sameTab(t.tab, current)),
  );
  const fold = useFold(selected);
  const strip = useRef<HTMLDivElement>(null);
  const roving = useRoving(strip, { axis: "horizontal", selector: "button[data-tab]" });
  const folded = fold.hidden.map((i) => tabs[i]).filter((t): t is V4TabDef => !!t);
  return (
    <div ref={fold.wrap} className="flex min-w-0 flex-1 items-center">
      <div
        ref={strip}
        role="group"
        aria-label="Inbox tabs"
        onKeyDown={roving.onKeyDown}
        onFocus={roving.onFocus}
        className="relative flex min-w-0 items-center gap-0.5"
      >
        {tabs.map((t, i) => {
          const on = i === selected;
          const hide = fold.hidden.includes(i);
          return (
            <span
              key={t.label + (t.tab.customTabId ?? t.tab.kind)}
              ref={(el) => {
                fold.tabEls.current[i] = el;
              }}
              data-on={on ? "" : undefined}
              aria-hidden={hide || undefined}
              className={cn(
                "group/tab relative inline-flex shrink-0 items-center rounded-md",
                on && "bg-state-active",
                hide && OUT_OF_FLOW,
              )}
            >
              <button
                type="button"
                data-tab
                aria-pressed={on}
                tabIndex={hide ? -1 : undefined}
                onClick={() => onSelect(t.tab)}
                className={cn(
                  "flex h-6.5 items-center gap-1.5 rounded-md px-2 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                  on ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                  on && (t.search || t.tab.kind === "newsletters") && "pr-7",
                )}
              >
                {t.label}
                {t.unread === null ? (
                  <>
                    <span className="sr-only">, </span>
                    <span aria-hidden className="h-2 w-3 rounded-sm bg-state-active" />
                  </>
                ) : t.unread > 0 ? (
                  <>
                    <span className="sr-only">,</span>
                    <span className="text-2xs text-subtle-foreground tabular-nums">{t.unread}</span>
                    <span className="sr-only"> unread</span>
                  </>
                ) : null}
              </button>
              <TabEnd def={t} onRemove={onRemove} onManageSubscriptions={onManageSubscriptions} />
            </span>
          );
        })}
      </div>
      {folded.length > 0 ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              ref={fold.more}
              type="button"
              aria-label={`${folded.length} more tabs`}
              className="ml-0.5 flex h-6.5 shrink-0 items-center rounded-md px-2 text-sm font-medium text-muted-foreground hover:bg-state-hover hover:text-foreground"
            >
              +{folded.length}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-44">
            {folded.map((t) => (
              <DropdownMenuItem key={t.label} onSelect={() => onSelect(t.tab)}>
                {t.label}
                {t.unread ? <DropdownMenuShortcut>{t.unread}</DropdownMenuShortcut> : null}
              </DropdownMenuItem>
            ))}
            {/* A folded Newsletters tab's menu stays reachable from here (S9). */}
            {onManageSubscriptions && folded.some((t) => t.tab.kind === "newsletters") ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={onManageSubscriptions}>
                  Manage subscriptions
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      <AddTab candidates={candidates} used={searchTabCount} onAdd={onAdd} />
    </div>
  );
}

/** An opened grouped sender: Back, its name and count, Done all and ⋯ (2a:inbox-groupopen). */
export function V4GroupHeader({
  backLabel,
  group,
  onBack,
  onDoneAll,
  onUngroup,
  onGroupDomain,
  onOpenSettings,
}: {
  backLabel: string;
  group: GroupedRow;
  onBack: () => void;
  onDoneAll: () => void;
  onUngroup: () => void;
  onGroupDomain: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <V4HeaderRow>
      <Button
        variant="ghost"
        size="sm"
        onClick={onBack}
        className="shrink-0 gap-1.5 px-2 text-muted-foreground"
      >
        <ChevronLeft aria-hidden />
        {backLabel}
        <Kbd>Esc</Kbd>
      </Button>
      <h2 className="ml-2 truncate font-display text-lg font-semibold text-foreground">
        {group.name}
      </h2>
      <span className="text-sm text-subtle-foreground tabular-nums">{group.rows.length}</span>
      <span className="flex-1" />
      <Button variant="secondary" size="sm" onClick={onDoneAll} className="shrink-0 gap-1.5">
        Done all
        <Kbd>{keyText("⇧E")}</Kbd>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label="More for this group"
            className="data-[state=open]:bg-state-active"
          >
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuItem onSelect={onUngroup}>
            <Layers aria-hidden />
            Ungroup {group.name}
          </DropdownMenuItem>
          {/* Not for gmail.com and the like: a free-mail domain is everyone (G1). */}
          {group.domain || !isCompanyDomain(group.email) ? null : (
            <DropdownMenuItem onSelect={onGroupDomain}>
              <Globe aria-hidden />
              Group the whole domain
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onOpenSettings} className="text-muted-foreground">
            Grouped senders in Settings → Mail
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </V4HeaderRow>
  );
}

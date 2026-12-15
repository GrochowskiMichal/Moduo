// The one bar for ⌘K and ⌘N (specs/search-and-new.md, SN-3), behind the search-and-new flag.
// A line, the scope tabs under it, the body, the hint line. Search is today's ⌘K search laid
// out by the grammar (find/); New draws the type's body under the shared top (new/, SN-8).
//
// Keys (frames #find-here, #find-hold, #keys-web):
// - ⌘K and ⌘N (⌥N in the browser) are verbs: the open one closes the bar, the other switches
//   to it and keeps the text.
// - ⌘1–⌘7 (⌥1–7 in the browser) pick a tab; holding ⌘ for 350 ms shows the numbers.
// - A tab's name then Tab scopes to it; Backspace on an empty line widens to Everywhere.
// - ↑ on an empty line recalls earlier searches, ↓ goes back.
// - ↵ opens the highlighted result, ⌘↵ opens it in the right panel, Tab lists its actions
//   (SN-5, frame #find-actions); in the actions ↵ runs one and Esc goes back to the results.
// - In New the same number again picks the tab's second type (23 a); the line is the type's
//   own (the Task body's title), so cmdk never sees its arrows, Home, End or ↵. Esc goes to
//   the body first (a menu, a pill), then closes; a task's words stay as its draft.
// - With the flag on, a task capture from anywhere ("+ New", chat's "Make a task") opens here.
// The keys are read on the line itself (element-local, before the app's global bindings on
// `document`, which skip a handled event), so the key table's global ⌘1–7 never fire here.
//
// The Dialog root stays mounted; its content mounts per opening (a forced mount would hide
// the app from screen readers while closed). Keys typed between the verb and the line taking
// focus are held and land in the line.

import type { SearchAllRow } from "@contracts/search";
import { useRouterState } from "@tanstack/react-router";
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { redirectCapture } from "../../../lib/capture-open";
import type { CaptureRequest } from "../../../lib/capture-registry";
import { isMacPlatform } from "../../../lib/hotkeys/use-app-hotkeys";
import type { PaletteChipKey } from "../../../lib/palette-search";
import { usePreferencesValue } from "../../../lib/preferences";
import { inDesktopShell, onShortcut } from "../../../lib/shortcuts";
import { cn } from "../../../lib/utils";
import { useAuth } from "../../../providers/auth-provider";
import { useWorkspace } from "../../../providers/workspace-provider";
import { CommandDialog, CommandInput, CommandList } from "../../ui/command";
import { Kbd } from "../../ui/kbd";
import type { ModuleNavItem } from "../app-chrome-types";
import { announceOverlayOpen, onOtherOverlayOpen } from "../global-overlay-events";
import { clearPanelPeek, dropPanelPeekOffPage } from "../panel-peek";
import { BAR_OPEN_EVENT, type OpenBarOptions } from "./bar-events";
import { useHeldEverywhere, useHoldNumbers, useSaidCount, useStableRows } from "./bar-hooks";
import { FindActions } from "./find/find-actions";
import { FindBody } from "./find/find-body";
import { viewRows } from "./find/find-view";
import { readHistory, rememberBarSearch } from "./find/history";
import type { TaskLens } from "./find/lens";
import { useFind } from "./find/use-find";
import { type ResultActionsOpen, useResultActions } from "./find/use-result-actions";
import { HintLine } from "./hint-line";
import {
  type BarKeyContext,
  holdKey,
  holdLabel,
  numberLabel as formatNumber,
  verbLabel,
} from "./keys";
import { barKeyStep, lineKeyStep } from "./line-keys";
import { NewBody } from "./new/new-body";
import {
  barHere,
  type BarModuleId,
  type BarTab,
  barTabs,
  type BarVerb,
  findTabLabel,
  newTabLabel,
  scopeOfChip,
  tabNamed,
} from "./scope";

const PALETTE_OPEN_EVENT = "moduo:palette:open";
const NO_ROWS: SearchAllRow[] = [];
const OVERLAY_ID = "palette";

/** Search's line (New's is the type's own, new/new-body.tsx). */
function placeholderFor(scope: BarModuleId, tabs: readonly BarTab[]): string {
  if (scope === "home") return "Search everything";
  const label = tabs.find((t) => t.id === scope)?.label ?? "";
  return `Search ${label.toLowerCase()}`;
}

function barKeyContext(): BarKeyContext {
  return { isMac: isMacPlatform(), web: !inDesktopShell() };
}

type BarState = {
  open: boolean;
  verb: BarVerb;
  scope: BarModuleId;
  query: string;
  /** Where ↑ has got to in the history (-1: your own line). */
  histAt: number;
  lens: TaskLens;
  /** Tab on a result: its actions, and the row to highlight again on Esc (SN-5). */
  actions: ResultActionsOpen | null;
  /** New is on the tab's second type (its number pressed again, 23 a). */
  second: boolean;
  /** New from an opener: where it files and what it's from (SN-8). */
  request: CaptureRequest | null;
  /** Bumped on every opening, and on every opener's request: New's body starts fresh. */
  openId: number;
};

const CLOSED: BarState = {
  open: false,
  verb: "find",
  scope: "home",
  query: "",
  histAt: -1,
  lens: {},
  actions: null,
  second: false,
  request: null,
  openId: 0,
};

export function SearchNewBar({ navItems }: { navItems: readonly ModuleNavItem[] }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { userId } = useAuth();
  // What ⌘↵ put in a panel belongs to the page it was opened on.
  useEffect(() => dropPanelPeekOffPage(pathname), [pathname]);
  // And to the workspace it was opened in.
  const { selectedWorkspaceId } = useWorkspace();
  useEffect(() => clearPanelPeek(), [selectedWorkspaceId]);
  const prefs = usePreferencesValue();
  const tabs = useMemo(
    () => barTabs(navItems, prefs.hiddenModules),
    [navItems, prefs.hiddenModules],
  );
  const [state, setState] = useState<BarState>(CLOSED);
  // Here, not in the content: the ⌘ that opened the bar went down before the content existed.
  const holding = useHoldNumbers(holdKey(barKeyContext()));
  // The highlighted row (cmdk's value), held here because cmdk keeps it on its root.
  const [selected, setSelected] = useState("");
  // What had focus before the bar opened: it gets focus back on close.
  const opener = useRef<HTMLElement | null>(null);
  // Keys typed after the verb but before the line has focus (#find-here, AC).
  const buffering = useRef(false);
  const latest = useRef({ pathname, tabs, userId });
  useEffect(() => {
    latest.current = { pathname, tabs, userId };
  }, [pathname, tabs, userId]);

  // The state as last drawn, for the open and close decisions (never decided inside an
  // updater, which may run later or twice).
  const current = useRef(state);
  useEffect(() => {
    current.current = state;
  }, [state]);

  const close = useCallback(() => {
    const prev = current.current;
    buffering.current = false;
    if (!prev.open) return;
    if (prev.verb === "find") rememberBarSearch(latest.current.userId, prev.query);
    current.current = { ...prev, open: false };
    setState((p) => ({ ...p, open: false }));
  }, []);

  const openBar = useCallback(
    (opts: OpenBarOptions) => {
      const prev = current.current;
      if (prev.open) {
        // The same verb again closes; the other one switches and keeps the text.
        if (prev.verb === opts.verb && opts.scope === undefined && opts.query === undefined) {
          close();
          return;
        }
        setState((p) => ({
          ...p,
          actions: null,
          verb: opts.verb,
          ...(opts.scope ? { scope: opts.scope, lens: {}, second: false } : {}),
          ...(opts.query !== undefined ? { query: opts.query, histAt: -1 } : {}),
          ...(opts.request ? { request: opts.request, openId: p.openId + 1 } : {}),
        }));
        return;
      }
      const here = barHere(latest.current.pathname, latest.current.tabs);
      const active = typeof document !== "undefined" ? document.activeElement : null;
      // Reopened during the close fade: the first opener still gets focus back.
      if (!opener.current?.isConnected) {
        opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
      }
      buffering.current = true;
      const next: BarState = {
        open: true,
        verb: opts.verb,
        scope: opts.scope ?? (opts.verb === "find" ? here.findScope : here.newScope),
        query: opts.query ?? "",
        histAt: -1,
        lens: {},
        actions: null,
        second: false,
        request: opts.request ?? null,
        openId: prev.openId + 1,
      };
      current.current = next;
      setState(next);
    },
    [close],
  );

  // ⌘K, the palette's own event (Mail's `/`, a saved search), and the bar's.
  useEffect(() => onShortcut("palette", () => openBar({ verb: "find" })), [openBar]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPalette = (event: Event) => {
      const detail = (event as CustomEvent<{ chip?: string; query?: string } | null>).detail;
      const scope = detail?.chip ? scopeOfChip(detail.chip as PaletteChipKey) : undefined;
      openBar({ verb: "find", scope, query: detail?.query ?? (scope ? "" : undefined) });
    };
    const onBar = (event: Event) => {
      const detail = (event as CustomEvent<OpenBarOptions | null>).detail;
      openBar(detail ?? { verb: "find" });
    };
    window.addEventListener(PALETTE_OPEN_EVENT, onPalette);
    window.addEventListener(BAR_OPEN_EVENT, onBar);
    return () => {
      window.removeEventListener(PALETTE_OPEN_EVENT, onPalette);
      window.removeEventListener(BAR_OPEN_EVENT, onBar);
    };
  }, [openBar]);

  // A task capture from anywhere opens in New (other types keep the capture until SN-9/10).
  useEffect(
    () =>
      redirectCapture((request) => {
        if (request?.type && request.type !== "task") return false;
        openBar({
          verb: "new",
          // A refused capture's Restore (with another draft kept) opens Task, not your Inbox.
          scope: request?.destination || request?.fromRefused ? "tasks" : "home",
          query: request?.draft ?? "",
          request: request ?? {},
        });
        return true;
      }),
    [openBar],
  );

  // What New's body claims Esc for first (a menu, a pill), research §5.
  const newEscape = useRef<(() => boolean) | null>(null);
  const registerEscape = useCallback((handler: (() => boolean) | null) => {
    newEscape.current = handler;
  }, []);

  // One global overlay at a time (DF-20): Quick capture closes the bar and the other way.
  useEffect(() => {
    if (state.open) announceOverlayOpen(OVERLAY_ID);
  }, [state.open]);
  useEffect(() => onOtherOverlayOpen(OVERLAY_ID, close), [close]);

  // Keys that arrive before the line has focus land in it.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!buffering.current) return;
      const target = e.target as HTMLElement | null;
      if (target?.dataset?.slot === "command-input") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.length === 1) {
        e.preventDefault();
        e.stopPropagation();
        setState((prev) => (prev.open ? { ...prev, query: prev.query + e.key } : prev));
      } else if (e.key === "Backspace") {
        e.preventDefault();
        e.stopPropagation();
        setState((prev) => (prev.open ? { ...prev, query: prev.query.slice(0, -1) } : prev));
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <CommandDialog
      open={state.open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      onEscapeKeyDown={(e) => {
        if (current.current.verb === "new" && newEscape.current?.()) {
          e.preventDefault();
          return;
        }
        // Esc in a result's actions goes back to the results; a second Esc closes.
        const back = current.current.actions;
        if (!back) return;
        e.preventDefault();
        setState((p) => ({ ...p, actions: null }));
        setSelected(back.from);
      }}
      title={state.verb === "find" ? "Search" : "New"}
      description="Search everything, or make something new."
      placement="top"
      className="flex max-h-(--bar-max-h) max-w-(--bar-w) flex-col gap-0"
      commandProps={{
        shouldFilter: false,
        // Ctrl N/J/P/K move cmdk's highlight; in New they're the line's.
        vimBindings: state.verb !== "new",
        className: "min-h-0 flex-1",
        value: selected,
        onValueChange: setSelected,
      }}
      onCloseAutoFocus={(e) => {
        e.preventDefault();
        // Reopened while the last close was still fading: the bar keeps focus.
        if (current.current.open) return;
        const back = opener.current;
        opener.current = null;
        // Something the bar opened may have taken focus already: leave it there.
        const now = document.activeElement;
        const lost = !now || now === document.body || !now.isConnected;
        if (lost && back?.isConnected) back.focus();
      }}
    >
      {state.open ? (
        <BarContent
          state={state}
          setState={setState}
          tabs={tabs}
          selected={selected}
          setSelected={setSelected}
          userId={userId ?? null}
          pathname={pathname}
          onClose={close}
          holding={holding}
          onLineFocus={() => {
            buffering.current = false;
          }}
          registerEscape={registerEscape}
        />
      ) : null}
    </CommandDialog>
  );
}

function BarContent({
  state,
  setState,
  tabs,
  selected,
  setSelected,
  userId,
  pathname,
  onClose,
  holding,
  onLineFocus,
  registerEscape,
}: {
  state: BarState;
  setState: React.Dispatch<React.SetStateAction<BarState>>;
  tabs: readonly BarTab[];
  selected: string;
  setSelected: (value: string) => void;
  userId: string | null;
  pathname: string;
  onClose: () => void;
  holding: boolean;
  onLineFocus: () => void;
  registerEscape: (handler: (() => boolean) | null) => void;
}) {
  const { verb, scope, query, lens } = state;
  const ctx = useMemo(() => barKeyContext(), []);
  const history = useMemo(() => readHistory(userId), [userId]);
  const lineRef = useRef<HTMLInputElement | null>(null);

  const setQuery = (q: string) =>
    setState((prev) => ({ ...prev, query: q, histAt: -1, actions: null }));
  const setScope = (next: BarModuleId) =>
    setState((prev) =>
      prev.scope === next ? prev : { ...prev, scope: next, lens: {}, actions: null, second: false },
    );
  const refocus = () => lineRef.current?.focus();
  // The line takes focus on every opening. Radix's own open focus runs only when its
  // content mounts, and a bar reopened during the close fade keeps the old content.
  useEffect(() => {
    lineRef.current?.focus();
  }, []);

  const find = useFind({
    open: verb === "find",
    scope,
    query,
    tabs,
    taskLens: lens,
    onLeave: onClose,
  });
  const searching = verb === "find" && find.searching;
  const searchKey = `${scope}|${JSON.stringify(lens)}|${query.trim()}`;
  const found = useHeldEverywhere(find.view, searchKey, selected);
  // While a result's actions show, a late answer never moves the highlight off them.
  const rows = useStableRows(
    searching ? viewRows(found) : NO_ROWS,
    searchKey,
    selected,
    state.actions ? ignoreHighlight : setSelected,
  );
  const said = useSaidCount(rows.length, searching && find.notice !== "error");
  const count = rows.length;

  const result = useResultActions({
    on: verb === "find",
    open: state.actions,
    setOpen: (actions) => setState((prev) => ({ ...prev, actions })),
    selected,
    setSelected,
    rows,
    find,
    pathname,
    userId,
    onClose,
    isMac: ctx.isMac,
  });

  const onLineKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // In a result's actions ↑ and ↓ move between them and Backspace does nothing: an empty
    // line there isn't one to recall a search into or widen.
    const listing = state.actions !== null && LIST_KEYS.has(e.key);
    const step = listing ? null : lineKeyStep(e, state, { ctx, tabs, history });
    if (step === null) {
      if (result.onKey(e)) e.preventDefault();
      return;
    }
    e.preventDefault();
    if (step === "close") onClose();
    else setState((prev) => ({ ...prev, ...step, actions: null }));
  };
  // Verbs and numbers work wherever focus is in the bar (a chip, Retry), not only on the
  // line, so ⌘1–7 never reach the app's Go to keys behind it. The line handles its own.
  const onBarKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // New's line is the body's own: cmdk's root would take its ↑ ↓ Home End and ↵.
    if (verb === "new" && CMDK_KEYS.has(e.key)) e.stopPropagation();
    if (e.defaultPrevented || e.target === lineRef.current) return;
    const step = barKeyStep(e, state, { ctx, tabs });
    if (step === null) return;
    e.preventDefault();
    if (step === "close") onClose();
    else setState((prev) => ({ ...prev, ...step, actions: null }));
  };

  const numberLabel = (n: number) => formatNumber(n, ctx);
  const view = searching ? withRows(found, rows) : found;
  const tabsRow = (
    <div
      role="radiogroup"
      aria-label={verb === "find" ? "Search in" : "Make in"}
      data-slot="bar-tabs"
      className="flex flex-wrap items-center gap-0.5 border-b border-border px-2 py-1"
    >
      {tabs.map((tab) => {
        const on = tab.id === scope;
        const key = numberLabel(tab.n);
        return (
          <button
            key={tab.id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-keyshortcuts={key}
            tabIndex={-1}
            title={tab.hidden ? `Hidden tab, keeps ${key}` : undefined}
            data-hidden={tab.hidden || undefined}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setScope(tab.id)}
            className={cn(
              "flex h-(--bar-tab-h) items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground",
              "transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-hover hover:text-foreground",
              "aria-checked:bg-state-active aria-checked:text-foreground",
              tab.hidden && "opacity-50",
            )}
          >
            <span>
              {verb === "find" ? findTabLabel(tab) : newTabLabel(tab, on && state.second)}
            </span>
            {holding ? <Kbd>{key}</Kbd> : null}
          </button>
        );
      })}
    </div>
  );

  if (verb === "new") {
    return (
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- only catches keys bubbling from the bar's controls
      <div className="contents" onKeyDown={onBarKeyDown}>
        <NewBody
          scope={scope}
          second={state.second}
          query={query}
          onQuery={(q) => setState((prev) => ({ ...prev, query: q, histAt: -1 }))}
          tabs={tabs}
          tabsRow={tabsRow}
          numberLabel={numberLabel}
          request={state.request}
          openId={state.openId}
          onPick={(next, second) =>
            setState((prev) => ({ ...prev, scope: next, lens: {}, second, actions: null }))
          }
          onClose={onClose}
          registerEscape={registerEscape}
          onLineFocus={onLineFocus}
          foot={(hints) => (
            <HintLine
              hold={holdLabel(ctx)}
              mode="new"
              canOpen={false}
              isMac={ctx.isMac}
              newHints={{ ...hints, searchKey: verbLabel("find", ctx) }}
            />
          )}
        />
      </div>
    );
  }

  return (
    // `contents`: the wrapper only listens; the bar's flex column is unchanged.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- only catches keys bubbling from the bar's controls
    <div className="contents" onKeyDown={onBarKeyDown}>
      <CommandInput
        ref={lineRef}
        value={query}
        onValueChange={setQuery}
        onKeyDown={onLineKeyDown}
        onFocus={onLineFocus}
        placeholder={placeholderFor(scope, tabs)}
        icon={false}
        className="h-(--bar-line-h) text-base"
      />
      {tabsRow}
      <CommandList className="max-h-none min-h-0 flex-1 p-1.5">
        {result.list ? (
          <FindActions
            item={result.list.item}
            actions={result.list.actions}
            isMac={ctx.isMac}
            onRun={result.run}
          />
        ) : (
          <FindBody
            data={{ ...find, view }}
            query={query}
            onQuery={setQuery}
            scope={scope}
            tabs={tabs}
            onScope={setScope}
            numberLabel={numberLabel}
            lens={lens}
            onLens={(l) => setState((prev) => ({ ...prev, lens: l }))}
            refocus={refocus}
          />
        )}
      </CommandList>
      <div role="status" aria-live="polite" className="sr-only">
        {said}
      </div>
      <HintLine
        hold={holdLabel(ctx)}
        mode={hintMode(verb, result.list !== null)}
        canOpen={count > 0 || result.highlighted !== null}
        onResult={result.highlighted !== null && !tabNamed(tabs, query)}
        canPanel={result.canPanel}
        isMac={ctx.isMac}
      />
    </div>
  );
}

const ignoreHighlight = () => {};
/** The keys cmdk's root takes for its list, which New's line keeps for itself. */
const CMDK_KEYS = new Set(["ArrowUp", "ArrowDown", "Home", "End", "Enter", "PageUp", "PageDown"]);
const LIST_KEYS = new Set(["ArrowUp", "ArrowDown", "Backspace"]);

function hintMode(verb: BarVerb, listing: boolean) {
  if (verb !== "find") return "new" as const;
  return listing ? ("actions" as const) : ("results" as const);
}

/** A scoped view drawn with its rows held under the highlight (the other views show as built). */
function withRows<V extends { kind: string }>(view: V, rows: SearchAllRow[]): V {
  return view.kind === "scoped" ? { ...view, rows } : view;
}

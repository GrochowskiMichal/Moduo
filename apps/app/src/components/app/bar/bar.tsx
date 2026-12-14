// The one bar for ⌘K and ⌘N (specs/search-and-new.md, SN-3), behind the search-and-new flag.
// A line, the scope tabs under it, the body, the hint line. Search is today's ⌘K search laid
// out by the grammar (find/); New opens on an empty body until SN-8.
//
// Keys (frames #find-here, #find-hold, #keys-web):
// - ⌘K and ⌘N (⌥N in the browser) are verbs: the open one closes the bar, the other switches
//   to it and keeps the text.
// - ⌘1–⌘7 (⌥1–7 in the browser) pick a tab; holding ⌘ for 350 ms shows the numbers.
// - A tab's name then Tab scopes to it; Backspace on an empty line widens to Everywhere.
// - ↑ on an empty line recalls earlier searches, ↓ goes back.
// The keys are read on the line itself (element-local, before the app's global bindings on
// `document`, which skip a handled event), so the key table's global ⌘1–7 never fire here.
//
// The Dialog root stays mounted; its content mounts per opening (a forced mount would hide
// the app from screen readers while closed). Keys typed between the verb and the line taking
// focus are held and land in the line.

import type { SearchAllRow } from "@contracts/search";
import { useRouterState } from "@tanstack/react-router";
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { isMacPlatform } from "../../../lib/hotkeys/use-app-hotkeys";
import type { PaletteChipKey } from "../../../lib/palette-search";
import { usePreferencesValue } from "../../../lib/preferences";
import { inDesktopShell, onShortcut } from "../../../lib/shortcuts";
import { cn } from "../../../lib/utils";
import { useAuth } from "../../../providers/auth-provider";
import { CommandDialog, CommandInput, CommandList } from "../../ui/command";
import { Kbd } from "../../ui/kbd";
import type { ModuleNavItem } from "../app-chrome-types";
import { BAR_OPEN_EVENT, type OpenBarOptions } from "./bar-events";
import { FindBody } from "./find/find-body";
import { keepAboveHighlight, rowKey, viewRows } from "./find/find-view";
import { readHistory, rememberBarSearch, stepHistory } from "./find/history";
import type { TaskLens } from "./find/lens";
import { useFind } from "./find/use-find";
import { HintLine } from "./hint-line";
import {
  barKeyAction,
  type BarKeyContext,
  holdKey,
  holdLabel,
  numberLabel as formatNumber,
} from "./keys";
import {
  type BarModuleId,
  type BarTab,
  type BarVerb,
  barHere,
  barTabs,
  findTabLabel,
  NEW_TYPES,
  newTabLabel,
  tabForNumber,
  scopeOfChip,
  tabNamed,
} from "./scope";
import { announceOverlayOpen, onOtherOverlayOpen } from "../global-overlay-events";

const PALETTE_OPEN_EVENT = "moduo:palette:open";
/** Holding the number key this long shows the numbers (#find-hold). */
export const HOLD_MS = 350;
/** The result count is said once the list has settled this long. */
const ANNOUNCE_MS = 500;
const OVERLAY_ID = "palette";

function placeholderFor(verb: BarVerb, scope: BarModuleId, tabs: readonly BarTab[]): string {
  if (verb === "new") {
    return scope === "home" ? "New in Inbox" : `New ${NEW_TYPES[scope].main.toLowerCase()}`;
  }
  if (scope === "home") return "Search everything";
  const label = tabs.find((t) => t.id === scope)?.label ?? "";
  return `Search ${label.toLowerCase()}`;
}

type BarState = {
  open: boolean;
  verb: BarVerb;
  scope: BarModuleId;
  query: string;
  /** Where ↑ has got to in the history (-1: your own line). */
  histAt: number;
  lens: TaskLens;
};

const CLOSED: BarState = {
  open: false,
  verb: "find",
  scope: "home",
  query: "",
  histAt: -1,
  lens: {},
};

export function SearchNewBar({ navItems }: { navItems: readonly ModuleNavItem[] }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { userId } = useAuth();
  const prefs = usePreferencesValue();
  const tabs = useMemo(
    () => barTabs(navItems, prefs.hiddenModules),
    [navItems, prefs.hiddenModules],
  );
  const [state, setState] = useState<BarState>(CLOSED);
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
          verb: opts.verb,
          ...(opts.scope ? { scope: opts.scope, lens: {} } : {}),
          ...(opts.query !== undefined ? { query: opts.query, histAt: -1 } : {}),
        }));
        return;
      }
      const here = barHere(latest.current.pathname, latest.current.tabs);
      const active = typeof document !== "undefined" ? document.activeElement : null;
      opener.current = active instanceof HTMLElement ? active : null;
      buffering.current = true;
      const next: BarState = {
        open: true,
        verb: opts.verb,
        scope: opts.scope ?? (opts.verb === "find" ? here.findScope : here.newScope),
        query: opts.query ?? "",
        histAt: -1,
        lens: {},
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
      title={state.verb === "find" ? "Search" : "New"}
      description="Search everything, or make something new."
      placement="top"
      className="flex max-h-(--bar-max-h) max-w-(--bar-w) flex-col gap-0"
      commandProps={{
        shouldFilter: false,
        className: "min-h-0 flex-1",
        value: selected,
        onValueChange: setSelected,
      }}
      onCloseAutoFocus={(e) => {
        e.preventDefault();
        const back = opener.current;
        opener.current = null;
        if (back?.isConnected) back.focus();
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
          onClose={close}
          onLineFocus={() => {
            buffering.current = false;
          }}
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
  onClose,
  onLineFocus,
}: {
  state: BarState;
  setState: React.Dispatch<React.SetStateAction<BarState>>;
  tabs: readonly BarTab[];
  selected: string;
  setSelected: (value: string) => void;
  userId: string | null;
  onClose: () => void;
  onLineFocus: () => void;
}) {
  const { verb, scope, query, histAt, lens } = state;
  const ctx = useMemo<BarKeyContext>(
    () => ({ isMac: isMacPlatform(), web: !inDesktopShell() }),
    [],
  );
  const history = useMemo(() => readHistory(userId), [userId]);
  const lineRef = useRef<HTMLInputElement | null>(null);
  const [holding, setHolding] = useState(false);

  const setQuery = (q: string) => setState((prev) => ({ ...prev, query: q, histAt: -1 }));
  const setScope = (next: BarModuleId) =>
    setState((prev) => (prev.scope === next ? prev : { ...prev, scope: next, lens: {} }));
  const refocus = () => lineRef.current?.focus();

  const find = useFind({
    open: verb === "find",
    scope,
    query,
    tabs,
    taskLens: lens,
    onLeave: onClose,
  });

  // Late results never move the highlighted row (AC17).
  const next = verb === "find" && find.searching ? viewRows(find.view) : [];
  const [stable, setStable] = useState<{
    q: string;
    src: SearchAllRow[];
    rows: SearchAllRow[];
  }>({ q: "", src: [], rows: [] });
  // The same search (query, scope and filters) keeps its rows under the highlight; a new
  // one shows as it came.
  const searchKey = `${scope}|${JSON.stringify(lens)}|${query.trim()}`;
  if (next !== stable.src && !sameRows(next, stable.src)) {
    const rows =
      stable.q === searchKey
        ? keepAboveHighlight(stable.rows, next, rowKey, selected || null)
        : next;
    setStable({ q: searchKey, src: next, rows });
  }
  const first = stable.rows[0] ?? null;
  const firstKey = first ? rowKey(first) : null;
  const [seenFirst, setSeenFirst] = useState<string | null>(null);
  if (firstKey !== seenFirst) {
    setSeenFirst(firstKey);
    if (firstKey) setSelected(firstKey);
  }

  // The count, said once the list settles (screen readers).
  const [said, setSaid] = useState("");
  const count = stable.rows.length;
  useEffect(() => {
    if (verb !== "find" || !find.searching) {
      setSaid("");
      return;
    }
    const t = setTimeout(
      () => setSaid(count === 0 ? "No results" : count === 1 ? "1 result" : `${count} results`),
      ANNOUNCE_MS,
    );
    return () => clearTimeout(t);
  }, [count, verb, find.searching]);

  // Holding ⌘ (⌥ in the browser) shows the numbers; letting go, leaving the window or
  // switching away hides them.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const key = holdKey(ctx);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      clearTimeout(timer);
      timer = undefined;
      setHolding(false);
    };
    const down = (e: globalThis.KeyboardEvent) => {
      if (e.key === key) {
        if (!e.repeat && timer === undefined) timer = setTimeout(() => setHolding(true), HOLD_MS);
        return;
      }
      clearTimeout(timer);
    };
    const up = (e: globalThis.KeyboardEvent) => {
      if (e.key === key) stop();
    };
    const hidden = () => {
      if (document.visibilityState !== "visible") stop();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", stop);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", stop);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [ctx]);

  const onLineKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const action = barKeyAction(e, ctx);
    if (action?.type === "verb") {
      e.preventDefault();
      if (action.verb === verb) onClose();
      else setState((prev) => ({ ...prev, verb: action.verb }));
      return;
    }
    if (action?.type === "number") {
      e.preventDefault();
      // Pressing New's number again picks the module's second type: SN-8.
      const tab = tabForNumber(tabs, action.n);
      if (tab) setScope(tab.id);
      return;
    }
    if (e.key === "Tab" && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
      const tab = tabNamed(tabs, query);
      if (tab) {
        e.preventDefault();
        setState((prev) => ({ ...prev, scope: tab.id, query: "", histAt: -1, lens: {} }));
      }
      return;
    }
    if (e.key === "Backspace" && query === "" && scope !== "home") {
      e.preventDefault();
      setScope("home");
      return;
    }
    if (verb !== "find") return;
    const recalled = histAt >= 0 && query === history[histAt];
    if (e.key === "ArrowUp" && (query === "" || recalled)) {
      const step = stepHistory(history, histAt, 1);
      if (step) {
        e.preventDefault();
        setState((prev) => ({ ...prev, query: step.text, histAt: step.at }));
      }
      return;
    }
    if (e.key === "ArrowDown" && recalled) {
      const step = stepHistory(history, histAt, -1);
      if (step) {
        e.preventDefault();
        setState((prev) => ({ ...prev, query: step.text, histAt: step.at }));
      }
    }
  };

  const numberLabel = (n: number) => formatNumber(n, ctx);
  const view = verb === "find" && find.searching ? withRows(find.view, stable.rows) : find.view;

  return (
    <>
      <CommandInput
        ref={lineRef}
        value={query}
        onValueChange={setQuery}
        onKeyDown={onLineKeyDown}
        onFocus={onLineFocus}
        placeholder={placeholderFor(verb, scope, tabs)}
        className="h-(--bar-line-h) text-base"
      />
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
              <span>{verb === "find" ? findTabLabel(tab) : newTabLabel(tab)}</span>
              {holding ? <Kbd>{key}</Kbd> : null}
            </button>
          );
        })}
      </div>
      <CommandList className="max-h-none min-h-0 flex-1 p-1.5">
        {verb === "find" ? (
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
        ) : (
          // New's body arrives with SN-8.
          <div data-slot="bar-new-body" />
        )}
      </CommandList>
      <div role="status" aria-live="polite" className="sr-only">
        {said}
      </div>
      <HintLine hold={holdLabel(ctx)} canOpen={verb === "find" && count > 0} />
    </>
  );
}

function sameRows(a: readonly SearchAllRow[], b: readonly SearchAllRow[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    if (!x || !y || rowKey(x) !== rowKey(y)) return false;
  }
  return true;
}

/** A scoped view drawn with its rows held under the highlight (the other views show as built). */
function withRows<V extends { kind: string }>(view: V, rows: SearchAllRow[]): V {
  return view.kind === "scoped" ? { ...view, rows } : view;
}

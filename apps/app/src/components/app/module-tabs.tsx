// The top bar's module tabs (T1, call 29a): each tab's right-click menu
// (Open in new window · Hide tab · Edit tabs), the person's hidden tabs, and
// the quiet "Show in top bar" offered while a hidden module is open.
//
// Hiding only takes the tab out of this row. `items` is still the permitted
// list, so a hidden module keeps its route (the unknown-route bounce reads the
// same list), its ⌘ number (spec, "Hide tab") and the hint in its tooltip.

import { AppWindow, Eye, EyeOff, Pencil } from "lucide-react";
import { type ComponentProps, type Ref, useEffect, useRef } from "react";
import { toast } from "sonner";

import { noteOpenedOnPurposeAt } from "../../features/first-visit/first-visit";
import { dispatchOpenSettings } from "../../features/settings/settings-events";
import { setKeymapModules, useKeyMap } from "../../lib/keymap/layers";
import {
  currentPreferences,
  HIDEABLE_MODULES,
  type HideableModule,
  updatePreferences,
  usePreferencesValue,
} from "../../lib/preferences";
import { type ShortcutId, shortcutLabel } from "../../lib/shortcuts";
import { undoToast } from "../../lib/undo-toast";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "../ui/context-menu";
import { Icon } from "../ui/icon";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import type { ModuleNavItem } from "./app-chrome-types";

/** Where Edit tabs lands: the Top bar list in Settings → Preferences. */
export const TOP_BAR_SETTINGS_SUB = "top-bar";

/** The id a tab can be hidden by; Home (and anything without one) has none. */
export function hideableModuleOf(item: ModuleNavItem): HideableModule | null {
  const id = item.module;
  return id && (HIDEABLE_MODULES as readonly string[]).includes(id) ? (id as HideableModule) : null;
}

const hideToastId = (id: HideableModule) => `hide-tab-${id}`;

/** Hide a module's tab, with the one Undo toast (call 29a's copy). */
export function hideModuleTab(item: ModuleNavItem): void {
  const id = hideableModuleOf(item);
  if (!id) return;
  const hidden = currentPreferences().hiddenModules;
  if (hidden.includes(id)) return;
  updatePreferences({ hiddenModules: [...hidden, id] });
  undoToast(`${item.label} is hidden. Open it from search or any link.`, {
    id: hideToastId(id),
    onUndo: () => showModuleTab(id),
  });
}

/** Put a hidden module's tab back in the top bar; its "is hidden" toast goes too. */
export function showModuleTab(id: HideableModule): void {
  const hidden = currentPreferences().hiddenModules;
  if (hidden.includes(id)) updatePreferences({ hiddenModules: hidden.filter((m) => m !== id) });
  toast.dismiss(hideToastId(id));
}

/** The desktop app has one window; a browser opens another tab of the app. */
function canOpenNewWindow(): boolean {
  return typeof window !== "undefined" && !("__TAURI_INTERNALS__" in window);
}

function openInNewWindow(href: string): void {
  // A path: the browser resolves it against the app it's in.
  window.open(href, "_blank", "noopener");
}

function isActive(item: ModuleNavItem, pathname: string): boolean {
  return pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
}

type ModuleTabProps = {
  item: ModuleNavItem;
  active: boolean;
  /** Its place in the permitted list: the ⌘ number it answers to. */
  index: number;
  onClick: () => void;
  /** Unread count for a badged tab (Email, AC3). 0 = no dot. */
  badgeCount?: number;
  ref?: Ref<HTMLButtonElement>;
} & Omit<ComponentProps<"button">, "onClick" | "ref">;

/** One tab. Extra props reach the button, so the context menu can wrap it. */
function ModuleTab({ item, active, index, onClick, badgeCount = 0, ref, ...rest }: ModuleTabProps) {
  const shortcutId = `module-${index + 1}` as ShortcutId;
  const hint = shortcutLabel(shortcutId);
  const ariaLabel = hint ? `${item.label} (${hint})` : item.label;
  return (
    <Tooltip>
      <TooltipTrigger
        {...rest}
        ref={ref}
        data-slot="module-tab"
        data-active={active}
        aria-current={active ? "page" : undefined}
        aria-label={ariaLabel}
        onClick={onClick}
        className={`flex h-8 flex-row items-center gap-2 rounded-md px-3 transition-colors duration-(--motion-fade) ease-(--ease-out) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? "bg-state-active text-foreground" : "bg-transparent text-muted-foreground hover:bg-state-hover hover:text-foreground"}`}
      >
        <span className="relative flex">
          <Icon name={item.iconName} size={14} />
          {badgeCount > 0 ? (
            <span className="absolute -right-1 -top-1 size-1.5 rounded-full bg-primary" aria-hidden>
              <span className="sr-only">{badgeCount} unread</span>
            </span>
          ) : null}
        </span>
        <span data-slot="module-tab-label" className="text-sm">
          {item.label}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        <span>{item.label}</span>
        {hint ? (
          <kbd data-key-hint="" className="ml-2 font-mono text-xs text-muted-foreground">
            {hint}
          </kbd>
        ) : null}
      </TooltipContent>
    </Tooltip>
  );
}

type MenuAction = "hide" | "edit";

type ModuleTabsProps = {
  /** The tabs this person may see (permissions, Chat's gate), in order. */
  items: ModuleNavItem[];
  pathname: string;
  onNavigate: (href: string) => void;
  badgeFor?: (item: ModuleNavItem) => number;
};

/** The centre of the top bar: the visible tabs, each with its menu. */
export function ModuleTabs({ items, pathname, onNavigate, badgeFor }: ModuleTabsProps) {
  const { hiddenModules } = usePreferencesValue();
  // The ⌘ numbers follow this list (hidden tabs keep theirs, AO-9), and so does a person's
  // own key for a module (SN-2): the keymap learns it here. Redraws when a key changes,
  // so each tab's tooltip shows the key that works now.
  const moduleList = items.map((item) => item.module ?? "home").join(" ");
  useEffect(() => setKeymapModules(moduleList.split(" ")), [moduleList]);
  useKeyMap();
  const rowRef = useRef<HTMLDivElement>(null);
  // Hide and Edit run once the menu has closed (rules/ui-radix: the closing
  // menu hands focus back to its trigger, which Hide just removed).
  const pending = useRef<{ action: MenuAction; item: ModuleNavItem; at: number } | null>(null);

  const isHidden = (item: ModuleNavItem) => {
    const id = hideableModuleOf(item);
    return !!id && hiddenModules.includes(id);
  };
  const current = items.find((item) => item.href !== "/" && isActive(item, pathname));
  const currentHidden = current ? hideableModuleOf(current) : null;
  const offerShow = !!currentHidden && hiddenModules.includes(currentHidden);

  const runPending = (event: Event) => {
    const next = pending.current;
    pending.current = null;
    if (!next) return;
    event.preventDefault();
    if (next.action === "edit") {
      dispatchOpenSettings({ section: "preferences", sub: TOP_BAR_SETTINGS_SUB });
      return;
    }
    hideModuleTab(next.item);
    // Its tab is gone: focus stays in the row, on the tab that took its place.
    focusTabAt(next.at);
  };

  const focusTabAt = (at: number) => {
    requestAnimationFrame(() => {
      const tabs = rowRef.current?.querySelectorAll<HTMLElement>('[data-slot="module-tab"]');
      if (!tabs || tabs.length === 0) return;
      tabs[Math.min(at, tabs.length - 1)]?.focus();
    });
  };

  const showCurrent = (id: HideableModule) => {
    showModuleTab(id);
    // The button goes; focus lands on the tab that came back.
    const at = items
      .filter((item) => !isHidden(item) || hideableModuleOf(item) === id)
      .findIndex((item) => hideableModuleOf(item) === id);
    focusTabAt(Math.max(at, 0));
  };

  const visible = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => !isHidden(item));

  return (
    <div ref={rowRef} className="flex flex-row items-center justify-center gap-1">
      {visible.map(({ item, index }, at) => {
        const hideable = hideableModuleOf(item) !== null;
        return (
          <ContextMenu key={item.href}>
            <ContextMenuTrigger asChild>
              <ModuleTab
                item={item}
                active={isActive(item, pathname)}
                index={index}
                onClick={() => {
                  // A tab is an on-purpose open: the module may show its
                  // first-visit modal (AO-10, call 31a).
                  noteOpenedOnPurposeAt(item.href);
                  onNavigate(item.href);
                }}
                badgeCount={badgeFor?.(item) ?? 0}
              />
            </ContextMenuTrigger>
            <ContextMenuContent className="min-w-50" onCloseAutoFocus={runPending}>
              {canOpenNewWindow() ? (
                <>
                  <ContextMenuItem onSelect={() => openInNewWindow(item.href)}>
                    <AppWindow aria-hidden />
                    Open in new window
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                </>
              ) : null}
              {hideable ? (
                <ContextMenuItem
                  onSelect={() => {
                    pending.current = { action: "hide", item, at };
                  }}
                >
                  <EyeOff aria-hidden />
                  Hide tab
                </ContextMenuItem>
              ) : null}
              <ContextMenuItem
                onSelect={() => {
                  pending.current = { action: "edit", item, at };
                }}
              >
                <Pencil aria-hidden />
                Edit tabs
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        );
      })}
      {offerShow && currentHidden ? (
        <Tooltip>
          <TooltipTrigger
            data-slot="show-in-top-bar"
            aria-label="Show in top bar"
            onClick={() => showCurrent(currentHidden)}
            className="flex h-8 flex-row items-center gap-2 rounded-md px-3 text-sm text-muted-foreground transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Eye aria-hidden size={14} />
            <span data-slot="module-tab-label">Show in top bar</span>
          </TooltipTrigger>
          <TooltipContent>Show {current?.label} in the top bar</TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  );
}

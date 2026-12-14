import { useEffect } from "react";

import {
  type AppHotkeyHandlers,
  type HotkeyId,
  HOTKEYS,
  isMacPlatform,
  keysFor,
  useAppHotkeys,
} from "./hotkeys";
import { liveDef } from "./hotkeys/live-def";
import { currentBindings } from "./keymap/bindings";
import { isYours } from "./keymap/effective";
import { formatKey } from "./keymap/format";
import { command, type CommandId } from "./keymap/table";

export { isMacPlatform };

/**
 * Global keyboard shortcuts. The keys live in the one key table
 * (lib/keymap/commands.json, SN-1) and reach the hotkey registry as scope "global";
 * the hook installed in app-chrome.tsx fires a `moduo:shortcut:<id>` DOM event for
 * each of these, and each feature listens for the events it cares about (palette,
 * notifications, workspace switcher, etc.). Zoom and full screen are global too but
 * act where they're bound (app-chrome), so they fire no event.
 *
 * Esc-to-close is delegated to Radix primitives (Dialog, Sheet, Popover,
 * DropdownMenu) and is not handled here.
 */
export const SHORTCUT_IDS = [
  "palette",
  "capture",
  "new-item",
  "new-note",
  "settings",
  "workspace-switcher",
  "notifications",
  "help",
  // ⌘1–⌘7: the Nth module tab you may use (the table's "Go to" commands, by place).
  // On the dev:web build these collide with the browser's own tab keys; Moduo is
  // desktop-first, so the collision is accepted and nothing fights the browser.
  "module-1",
  "module-2",
  "module-3",
  "module-4",
  "module-5",
  "module-6",
  "module-7",
] as const satisfies readonly HotkeyId[];

export type ShortcutId = (typeof SHORTCUT_IDS)[number];

const SHORTCUT_EVENT_PREFIX = "moduo:shortcut:";

export function shortcutEvent(id: ShortcutId): string {
  return `${SHORTCUT_EVENT_PREFIX}${id}`;
}

/** The desktop app's own window: no browser takes keys before the page. */
export function inDesktopShell(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * A binding's key as it reads here ("⌘K", "Ctrl Shift K"): its first key that works now
 * (the preset's or the person's own, SN-2) on this platform, or in a browser the key the
 * table gives the web build when the browser keeps the desktop one (⌘N opens a window,
 * so New item reads ⌥N) and the person hasn't given it their own (AC40).
 */
export function shortcutLabel(
  id: HotkeyId,
  isMac = isMacPlatform(),
  web = !inDesktopShell(),
): string {
  if (!(id in HOTKEYS)) return "";
  const slot = id.startsWith("module-");
  const own = !slot && isYours(id as CommandId, currentBindings());
  const webKey = web && !slot && !own ? command(id as CommandId).web?.[0] : undefined;
  const key = webKey ?? keysFor(liveDef(id), isMac)[0];
  return key ? formatKey(key, isMac) : "";
}

/**
 * Mount on AppChrome to dispatch shortcut events globally. Each binding above fires
 * its `moduo:shortcut:<id>` event; a page that binds the same key in its own scope
 * wins it (email's `?`), and a key a nearer handler already claimed
 * (`defaultPrevented`) never reaches here.
 */
export function useGlobalShortcuts(): void {
  const handlers: AppHotkeyHandlers = {};
  for (const id of SHORTCUT_IDS) {
    handlers[id] = () => {
      window.dispatchEvent(new CustomEvent(shortcutEvent(id)));
    };
  }
  useAppHotkeys(handlers);
}

/** Listen for a single shortcut event. Returns the cleanup function. */
export function onShortcut(id: ShortcutId, handler: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const name = shortcutEvent(id);
  window.addEventListener(name, handler);
  return () => window.removeEventListener(name, handler);
}

/** React-friendly variant of onShortcut for components. */
export function useShortcut(id: ShortcutId, handler: () => void): void {
  useEffect(() => onShortcut(id, handler), [id, handler]);
}

// ── Chat's keys its own elements bind (chat v2 §16, CV-22) ─────────────────
// The composer, a selected message and the chain panel bind these themselves (they
// own the focused element, so they stay outside the key table, registry.ts). The ?
// sheet lists them under Chat's table rows (⌥↑ ⌥↓, unread, Esc, Catch up), which come
// from the table. Keep this list in step with specs/chat-v2.md §16.

export type ChatKeyScope = "Anywhere in Chat" | "The composer" | "A message" | "The chain panel";

export type ChatKeyRow = { scope: ChatKeyScope; keys: string[]; desc: string };

export function chatKeyRows(isMac = isMacPlatform()): ChatKeyRow[] {
  const opt = isMac ? "⌥" : "Alt ";
  const mod = isMac ? "⌘" : "Ctrl ";
  const shift = isMac ? "⇧" : "Shift ";
  return [
    {
      scope: "Anywhere in Chat",
      keys: [shortcutLabel("new-item", isMac)],
      desc: "New conversation here",
    },
    {
      scope: "Anywhere in Chat",
      keys: ["Esc"],
      desc: "Step back: menu, quote, selection, panel, Catch up",
    },
    { scope: "The composer", keys: ["↵", `${mod}↵`], desc: "Send" },
    { scope: "The composer", keys: [`${shift}↵`], desc: "New line" },
    { scope: "The composer", keys: ["↑"], desc: "Edit your last message (empty box)" },
    { scope: "A message", keys: ["R", "E", "+"], desc: "Reply, edit, react" },
    {
      scope: "A message",
      keys: ["P", "T", "M", "H"],
      desc: "Pin, make a task, move, remind me",
    },
    { scope: "A message", keys: [`${mod}⌫`], desc: "Delete your message" },
    { scope: "A message", keys: [`${shift}↑`, `${shift}↓`], desc: "Select several" },
    { scope: "A message", keys: [`${opt}click`], desc: "Mark unread from here" },
    { scope: "The chain panel", keys: ["↵", "Esc"], desc: "Reply in the chain, back" },
  ];
}

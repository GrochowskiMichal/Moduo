// The window's own buttons on Windows (specs/mail-v4.md §15, AC67; #windows,
// #windows-draft): minimize, maximize and close at the right end of a title row, as
// the frames draw them. The top bar mounts them (lazily, only on Windows) and Mail's
// popped-out draft draws the same three on its own window. The real window chrome is
// the desktop app's (Tauri: a window without native decorations, the Engine lane);
// on the web, in the dev world's Windows look, they do nothing but close's question.
//
// Closing the last window counts as quitting (§6): `requestWindowClose` asks anyone
// with a reason to stay first. Mail's quit guard cancels the event when an email is
// scheduled within a day and asks its quit question; otherwise the window closes.

import { Minus, Square, X } from "lucide-react";

import { isTauriRuntime } from "@/lib/runtime";
import { cn } from "@/lib/utils";

/** Fired (cancelable) on window when the last window is about to close. */
export const WINDOW_CLOSE_REQUEST = "moduo:window:close-request";

async function currentWindow() {
  if (!isTauriRuntime()) return null;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  return getCurrentWindow();
}

/** Closes the window for good: Quit in the quit question. */
export async function quitWindow(): Promise<void> {
  await (await currentWindow())?.destroy();
}

/** Close on the last window: asks first when someone cancels the request. */
export async function requestWindowClose(): Promise<void> {
  const ask = new Event(WINDOW_CLOSE_REQUEST, { cancelable: true });
  if (!window.dispatchEvent(ask)) return;
  await (await currentWindow())?.close();
}

function WindowButton({
  icon: Icon,
  label,
  close,
  onClick,
}: {
  icon: typeof X;
  label: string;
  close?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      // Without an action (the popped-out draft's stand-in) it is drawn, not offered.
      aria-hidden={onClick ? undefined : true}
      aria-label={label}
      title={onClick ? label : undefined}
      onClick={onClick}
      className={cn(
        "grid h-full w-12 place-items-center text-muted-foreground outline-none transition-colors duration-(--motion-fade) ease-(--ease-out) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
        close ? "hover:bg-warning/30" : "hover:bg-state-active",
      )}
    >
      <Icon aria-hidden className="size-icon-sm" />
    </button>
  );
}

/** Minimize, maximize and close, filling their row's height. */
export function WindowButtons({
  onMinimize,
  onMaximize,
  onClose,
  closeLabel = "Close",
  className,
}: {
  onMinimize?: () => void;
  onMaximize?: () => void;
  onClose: () => void;
  closeLabel?: string;
  className?: string;
}) {
  return (
    <span data-window-buttons className={cn("flex self-stretch", className)}>
      <WindowButton icon={Minus} label="Minimize" onClick={onMinimize} />
      <WindowButton icon={Square} label="Maximize" onClick={onMaximize} />
      <WindowButton icon={X} label={closeLabel} close onClick={onClose} />
    </span>
  );
}

/** The main window's three, at the top bar's right end. */
export default function TopBarWindowButtons() {
  return (
    <WindowButtons
      className="-mr-5 ml-1 h-(--bar-h)"
      onMinimize={() => void currentWindow().then((w) => w?.minimize())}
      onMaximize={() => void currentWindow().then((w) => w?.toggleMaximize())}
      onClose={() => void requestWindowClose()}
    />
  );
}

// The app-wide keyboard-shortcuts help sheet (DF-16 / critique CC-10: there was
// no shortcuts legend anywhere in the shell). Opened by `?` from anywhere and by
// Help → Keyboard shortcuts in your menu (call 96, LC-3). Keys stay in lockstep with the canonical
// `SHORTCUTS` list so they can never drift from what actually fires; the
// descriptions are hand-written for clarity (the raw labels read "Module 1"…).
//
// A module can keep its own `?` legend (email's triage keys) by claiming `?` in
// the CAPTURE phase — it then beats the bubble-phase global handler and this
// sheet stays closed on that route. Mirrors the tasks/email Kbd + dialog pattern.

import { Fragment, type ReactNode, useEffect, useState } from "react";

import { CalendarKeysSection } from "../../features/calendar/ui/calendar-keys-section";
import { useReturnFocus } from "../../hooks/use-return-focus";
import {
  chatKeyRows,
  type ChatKeyScope,
  formatShortcut,
  isMacPlatform,
  onShortcut,
  type ShortcutId,
  SHORTCUTS,
} from "../../lib/shortcuts";
import { isZoomSupported } from "../../lib/zoom";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { Kbd } from "../ui/kbd";

const OPEN_EVENT = "moduo:shortcuts:open";

export function dispatchOpenShortcuts(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OPEN_EVENT));
}

/** Human-readable description per shortcut id (the raw labels are terse). */
const DESCRIPTIONS: Array<{ id: ShortcutId; desc: string }> = [
  { id: "palette", desc: "Search & jump to anything" },
  { id: "capture", desc: "Quick capture (a task; ⌘ + a module's number switches the type)" },
  { id: "new-item", desc: "New item in the current module" },
  { id: "new-note", desc: "New note from anywhere" },
  { id: "settings", desc: "Open settings" },
  { id: "workspace-switcher", desc: "Switch workspace" },
  { id: "notifications", desc: "Open notifications" },
  { id: "help", desc: "Show this help" },
];

function keyFor(id: ShortcutId): string {
  const entry = SHORTCUTS.find((s) => s.id === id);
  return entry ? formatShortcut(entry) : "";
}

// The ⌘1…⌘N module jumps collapse into one row. Both ends come from SHORTCUTS,
// so the row can't fall behind the tabs again (it read ⌘1–⌘6 after Chat
// became the 7th tab).
const MODULE_SHORTCUTS = SHORTCUTS.filter((s) => s.id.startsWith("module-"));

export function GlobalShortcutsDialog() {
  const [open, setOpen] = useState(false);
  const returnFocus = useReturnFocus(open);

  useEffect(() => onShortcut("help", () => setOpen(true)), []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  const rows: Array<{ keys: ReactNode; desc: string }> = DESCRIPTIONS.map(({ id, desc }) => ({
    keys: <Kbd>{keyFor(id)}</Kbd>,
    desc,
  }));
  const firstModule = MODULE_SHORTCUTS.at(0);
  const lastModule = MODULE_SHORTCUTS.at(-1);
  if (firstModule && lastModule) {
    rows.push({
      keys: (
        <span className="flex items-center gap-1">
          <Kbd>{formatShortcut(firstModule)}</Kbd>
          <span className="text-muted-foreground">–</span>
          <Kbd>{formatShortcut(lastModule)}</Kbd>
        </span>
      ),
      desc: "Jump to a module",
    });
  }

  // Desktop zoom (themes call 25): only where the keys are bound, the desktop
  // app; a browser keeps its own zoom. Kept out of SHORTCUTS, which dispatches.
  if (open && isZoomSupported()) {
    const mod = isMacPlatform() ? "⌘" : "Ctrl ";
    rows.push(
      {
        keys: (
          <span className="flex items-center gap-1">
            <Kbd>{`${mod}+`}</Kbd>
            <Kbd>{`${mod}−`}</Kbd>
          </span>
        ),
        desc: "Zoom in or out",
      },
      { keys: <Kbd>{`${mod}0`}</Kbd>, desc: "Actual size" },
    );
  }

  // Chat's key map (chat v2 §16, CV-22), grouped by where each key works.
  const chatGroups = new Map<ChatKeyScope, ReturnType<typeof chatKeyRows>>();
  for (const row of chatKeyRows()) {
    const list = chatGroups.get(row.scope) ?? [];
    list.push(row);
    chatGroups.set(row.scope, list);
  }

  // On Calendar its keys come first (CALR-4); elsewhere they follow Chat's.
  const onCalendar = open && window.location.pathname.startsWith("/calendar");

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        className="max-h-[85vh] max-w-md overflow-y-auto"
        onCloseAutoFocus={returnFocus}
      >
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>Move around Moduo without the mouse.</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1.5">
          {rows.map(({ keys, desc }) => (
            <Fragment key={desc}>
              <dt>{keys}</dt>
              <dd className="text-sm text-muted-foreground">{desc}</dd>
            </Fragment>
          ))}
        </dl>
        {onCalendar ? <CalendarKeysSection /> : null}
        <section aria-label="Chat" className="flex flex-col gap-2" data-shortcuts-chat="">
          <h3 className="font-display text-sm text-foreground">Chat</h3>
          {[...chatGroups.entries()].map(([scope, list]) => (
            <div key={scope} className="flex flex-col gap-1.5">
              <h4 className="text-xs text-muted-foreground">{scope}</h4>
              <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1.5">
                {list.map((row) => (
                  <Fragment key={`${scope}:${row.desc}`}>
                    <dt className="flex flex-wrap items-center gap-1">
                      {row.keys.map((k) => (
                        <Kbd key={k}>{k}</Kbd>
                      ))}
                    </dt>
                    <dd className="text-sm text-muted-foreground">{row.desc}</dd>
                  </Fragment>
                ))}
              </dl>
            </div>
          ))}
        </section>
        {onCalendar ? null : <CalendarKeysSection />}
      </DialogContent>
    </Dialog>
  );
}

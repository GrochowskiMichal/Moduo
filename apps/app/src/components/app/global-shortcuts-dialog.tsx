// The app-wide keyboard-shortcuts sheet (DF-16; SN-1, AC37, frame #keys-sheet). Opened by
// `?` from anywhere and by Help → Keyboard shortcuts in your menu (call 96, LC-3). Every
// row is generated from the one key table (lib/keymap/commands.json) through
// `keyboardSheet`: the keys that work now (a preset's where it moved one, the person's own
// marked "yours", SN-2), grouped as Settings → Keyboard groups them: Search and New, Go
// to, the module you're in, General. The header names the preset and how many keys the
// person changed, beside "Change in Settings → Keyboard" (call 18 a).
//
// Two parts stay hand-made, each reading the table for its keys: Calendar's section
// (its longer descriptions, features/calendar/keys-sheet.ts) and Chat's keys that its
// own elements bind (the composer, a message: `chatKeyRows`).
//
// A module can keep its own `?` legend (email's triage keys) by binding `?` in its scope
// with `overrides`; the narrower scope wins and this sheet stays closed there.

import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";

import { CalendarKeysSection } from "../../features/calendar/ui/calendar-keys-section";
import { V4_ONLY_KEYS } from "../../features/email/v4-keys";
import { readMailV4 } from "../../features/email/v4/flag";
import { dispatchOpenSettings } from "../../features/settings/settings-events";
import { useReturnFocus } from "../../hooks/use-return-focus";
import { keyPresetName } from "../../lib/hotkeys/preset-names";
import { changedCount } from "../../lib/keymap/effective";
import { useKeymapLayers } from "../../lib/keymap/layers";
import { keyboardSheet, type SheetGroup, type SheetRow } from "../../lib/keymap/sheet";
import { type CommandId, POSITIONAL_COMMANDS } from "../../lib/keymap/table";
import { usePreferencesValue } from "../../lib/preferences";
import {
  chatKeyRows,
  type ChatKeyScope,
  inDesktopShell,
  isMacPlatform,
  onShortcut,
} from "../../lib/shortcuts";
import { isZoomSupported } from "../../lib/zoom";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { Kbd } from "../ui/kbd";
import { YoursMark } from "./yours-mark";

const OPEN_EVENT = "moduo:shortcuts:open";

export function dispatchOpenShortcuts(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OPEN_EVENT));
}

/** Every module, in the table's order: the list when no shell hands one over. */
const ALL_MODULES = POSITIONAL_COMMANDS.map((c) => c.params?.module ?? "");

/** Mail v4's keys are bound only with Mail v4 on (features/email/v4-keys.ts). */
const mailBound = (id: CommandId) =>
  !(V4_ONLY_KEYS as readonly string[]).includes(id) || readMailV4();

function RowKeys({ row }: { row: SheetRow }) {
  if (row.range) {
    return (
      <span className="flex items-center gap-1">
        <Kbd>{row.keys[0]}</Kbd>
        <span className="text-muted-foreground">–</span>
        <Kbd>{row.keys[1]}</Kbd>
      </span>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-1">
      {row.keys.map((k) => (
        <Kbd key={k}>{k}</Kbd>
      ))}
    </span>
  );
}

/** A group's rows split where they change scope, so Catch up's keys sit under "Catch up". */
function runs(rows: SheetRow[]): Array<{ where?: string; rows: SheetRow[] }> {
  const out: Array<{ where?: string; rows: SheetRow[] }> = [];
  for (const row of rows) {
    const last = out.at(-1);
    if (last && last.where === row.where) last.rows.push(row);
    else out.push({ where: row.where, rows: [row] });
  }
  return out;
}

/** "Preset: Moduo, 1 key changed": the preset in use and the person's changes. */
export function presetLine(preset: string, changed: number): string {
  const name = `Preset: ${keyPresetName(preset)}`;
  if (changed === 0) return name;
  return `${name}, ${changed} ${changed === 1 ? "key" : "keys"} changed`;
}

/** `children` (Chat's element keys) follow the page's own rows, before narrower places. */
function Group({ group, children }: { group: SheetGroup; children?: ReactNode }) {
  const parts = runs(group.rows);
  const ownFirst = parts[0]?.where === undefined ? 1 : 0;
  const run = (part: (typeof parts)[number]) => (
    <Fragment key={part.where ?? ""}>
      {part.where ? <h4 className="pt-1 text-xs text-muted-foreground">{part.where}</h4> : null}
      <dl className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5">
        {part.rows.map((row) => (
          <Fragment key={row.id}>
            <dt className="flex items-center gap-2 text-sm text-foreground">
              {row.label}
              {row.yours ? <YoursMark /> : null}
            </dt>
            <dd>
              <RowKeys row={row} />
            </dd>
          </Fragment>
        ))}
      </dl>
    </Fragment>
  );
  return (
    <section aria-label={group.title} className="flex flex-col gap-1.5" data-keys-group="">
      <h3 className="text-xs text-muted-foreground">{group.title}</h3>
      {parts.slice(0, ownFirst).map(run)}
      {children}
      {parts.slice(ownFirst).map(run)}
    </section>
  );
}

/** Chat's keys that its elements bind, by where they work, under Chat's table rows. The
 *  "Anywhere in Chat" ones continue those rows, so they take no heading of their own. */
function ChatElementKeys() {
  const groups = new Map<ChatKeyScope, ReturnType<typeof chatKeyRows>>();
  for (const row of chatKeyRows()) groups.set(row.scope, [...(groups.get(row.scope) ?? []), row]);
  return (
    <div className="flex flex-col gap-2" data-shortcuts-chat="">
      {[...groups.entries()].map(([scope, list]) => (
        <div key={scope} className="flex flex-col gap-1.5">
          {scope === "Anywhere in Chat" ? null : (
            <h4 className="pt-1 text-xs text-muted-foreground">{scope}</h4>
          )}
          <dl className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5">
            {list.map((row) => (
              <Fragment key={`${scope}:${row.desc}`}>
                <dt className="text-sm text-foreground">{row.desc}</dt>
                <dd className="flex flex-wrap items-center gap-1">
                  {row.keys.map((k) => (
                    <Kbd key={k}>{k}</Kbd>
                  ))}
                </dd>
              </Fragment>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}

export function GlobalShortcutsDialog({
  modules = ALL_MODULES,
}: {
  /** The modules you may use, in tab order: the ⌘ numbers the Go to rows show. */
  modules?: readonly string[];
}) {
  const [open, setOpen] = useState(false);
  const returnFocus = useReturnFocus(open);
  // "Change in Settings" opens Settings once the sheet has closed and handed focus back,
  // or the returning focus lands behind the Settings dialog (.claude/rules/ui-radix.md).
  const openSettingsNext = useRef(false);

  useEffect(() => onShortcut("help", () => setOpen(true)), []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  // Redraws when a key changes (another computer, Settings) while the sheet is open.
  const layers = useKeymapLayers();
  const preset = usePreferencesValue().keyPreset;
  const groups = open
    ? keyboardSheet({
        bindings: layers.bindings,
        isMac: isMacPlatform(),
        web: !inDesktopShell(),
        pathname: window.location.pathname,
        modules,
        desktop: isZoomSupported(),
        bound: mailBound,
      })
    : [];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        className="max-h-[85vh] max-w-3xl overflow-y-auto"
        onCloseAutoFocus={(event) => {
          if (!openSettingsNext.current) return returnFocus(event);
          openSettingsNext.current = false;
          event.preventDefault();
          dispatchOpenSettings({ section: "keyboard" });
        }}
      >
        <DialogHeader className="flex-row items-center gap-3 pr-8">
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          {/* The frame's context line, right-aligned before the button. */}
          <DialogDescription className="ml-auto text-xs">
            {presetLine(preset, changedCount(layers.bindings))}
          </DialogDescription>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              openSettingsNext.current = true;
              setOpen(false);
            }}
          >
            Change in Settings → Keyboard
          </Button>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-x-6 gap-y-4">
          {groups.map((group) =>
            // Calendar's section keeps its longer descriptions and spans the sheet, in
            // the module's place (before General).
            group.title === "Calendar" ? (
              <div key={group.title} className="col-span-2">
                <CalendarKeysSection />
              </div>
            ) : (
              <Group key={group.title} group={group}>
                {group.title === "Chat" ? <ChatElementKeys /> : null}
              </Group>
            ),
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

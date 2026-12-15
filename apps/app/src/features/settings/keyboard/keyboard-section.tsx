// Settings → Keyboard (SN-2, AC6, AC38, AC39, frame #keys-settings; specs/search-and-new.md
// §7). The preset on the title's row (MV4-12b), "Show keyboard hints", Find, then every
// command a person can move, grouped as Settings groups them: click its keys, press new
// ones. A clash shows before anything saves, with Replace; a reserved key is refused with
// its reason; a changed key says "yours" with Reset; Reset all keys at the end. Fixed keys
// are listed locked. The Search and New group ends with "Reset what Search learned"
// (SN-12). Keys, the preset and the hints switch are per-person preferences
// (`user_preferences.preferences.keymap`, `keyPreset`, `keyHints`), synced to every
// computer. "Keys from any app" belongs to Moduo for Mac (SN-N5) and isn't drawn here.

import type { HotkeyChord as Hotkey } from "@tanstack/hotkeys";
import { Lock } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { YoursMark } from "@/components/app/yours-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";
import { V4_ONLY_KEYS } from "@/features/email/v4-keys";
import { onMailV4, readMailV4 } from "@/features/email/v4/flag";
import { useFlag } from "@/hooks/use-flag";
import { KEY_PRESETS, keyPresetId } from "@/lib/hotkeys/preset-names";
import { isMacPlatform } from "@/lib/hotkeys/use-app-hotkeys";
import { type Bindings, setBindings } from "@/lib/keymap/bindings";
import { conflictsFor, type KeyConflict } from "@/lib/keymap/conflicts";
import { changedCount, resetBinding, setBinding, takeKey } from "@/lib/keymap/effective";
import { formatKey } from "@/lib/keymap/format";
import { useKeymapLayers } from "@/lib/keymap/layers";
import { hotkeyFromEvent } from "@/lib/keymap/record";
import type { CommandId } from "@/lib/keymap/table";
import { updatePreferences, usePreferencesValue } from "@/lib/preferences";
import { inDesktopShell } from "@/lib/shortcuts";
import { isZoomSupported } from "@/lib/zoom";

import { SettingsSectionShell } from "../sections/section-shell";
import { filterKeyList, keyboardList, type KeyRowModel } from "./keyboard-model";
import { LearnedRow, matchesLearnedRow } from "./learned-row";

const PRESET_ITEMS = KEY_PRESETS.map((p) => ({ value: p.id, label: p.name }));
const SEARCH_AND_NEW = "Search and New";

/** Mail v4's keys are bound only with Mail v4 on (features/email/v4-keys.ts). */
const mailBoundOn = (v4: boolean) => (id: CommandId) =>
  v4 || !(V4_ONLY_KEYS as readonly string[]).includes(id);

/** Saves the person's keys: the synced preference, and at once for the keys in use. */
function saveBindings(bindings: Bindings) {
  updatePreferences({ keymap: { version: 1, bindings } });
  setBindings(bindings);
}

/** What the row being recorded says under itself. */
type Pending =
  | { kind: "listening" }
  | { kind: "refused"; reason: string }
  | { kind: "clash"; key: Hotkey; conflict: Extract<KeyConflict, { kind: "clash" }> };

export function KeyboardSection() {
  const prefs = usePreferencesValue();
  const preset = keyPresetId(prefs.keyPreset);
  const layers = useKeymapLayers();
  const [query, setQuery] = useState("");
  const [recording, setRecording] = useState<CommandId | null>(null);
  const [pending, setPending] = useState<Pending>({ kind: "listening" });
  const mailV4 = useSyncExternalStore(onMailV4, readMailV4);
  const bar = useFlag("search-and-new");
  // Where focus goes once a row stops listening or its Reset goes: back to its keys, so a
  // keyboard user keeps their place (the box and Reset leave the page).
  const listRef = useRef<HTMLDivElement>(null);
  const findRef = useRef<HTMLInputElement>(null);
  const [refocus, setRefocus] = useState<{ id: CommandId } | null>(null);
  useEffect(() => {
    if (!refocus) return;
    listRef.current?.querySelector<HTMLElement>(`[data-key-row="${refocus.id}"] button`)?.focus();
  }, [refocus]);
  const isMac = isMacPlatform();
  const web = !inDesktopShell();
  const found = filterKeyList(
    keyboardList({ layers, isMac, web, desktop: isZoomSupported(), bound: mailBoundOn(mailV4) }),
    query,
  );
  // "Reset what Search learned" ends the Search and New group (SN-12, only with the bar):
  // Find keeps the group for its words even when none of the group's keys match.
  const learned = bar && matchesLearnedRow(query);
  const groups =
    learned && !found.some((g) => g.title === SEARCH_AND_NEW)
      ? [{ title: SEARCH_AND_NEW, rows: [] }, ...found]
      : found;

  /** Stops listening; focus goes back to the row unless it already moved on (Tab). */
  const stop = (refocusRow = true) => {
    if (recording && refocusRow) setRefocus({ id: recording });
    setRecording(null);
    setPending({ kind: "listening" });
  };
  const start = (id: CommandId) => {
    setRecording(id);
    setPending({ kind: "listening" });
  };

  return (
    <SettingsSectionShell
      title="Keyboard"
      actions={
        <>
          <span className="text-xs text-muted-foreground">Preset</span>
          <SegmentedControl
            size="sm"
            aria-label="Preset"
            value={preset}
            items={PRESET_ITEMS}
            onValueChange={(keyPreset) => updatePreferences({ keyPreset })}
          />
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3 px-2">
          <span className="text-sm text-foreground">Show keyboard hints</span>
          <span className="text-xs text-muted-foreground">
            In Search and New, menus and tooltips
          </span>
          <Switch
            className="ml-auto"
            checked={prefs.keyHints}
            onCheckedChange={(keyHints) => updatePreferences({ keyHints })}
            aria-label="Show keyboard hints"
          />
        </div>
        <Input
          ref={findRef}
          size="sm"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a command or a key"
          aria-label="Find a command or a key"
        />
        <div ref={listRef} className="flex flex-col gap-0.5" data-keys-list="">
          {groups.length === 0 ? (
            <p className="px-2 py-3 text-sm text-muted-foreground">
              No command or key matches “{query.trim()}”.
            </p>
          ) : null}
          {groups.map((group) => (
            <section key={group.title} aria-label={group.title} className="flex flex-col gap-0.5">
              <h3 className="px-2 pt-3 pb-1 text-xs font-medium text-muted-foreground">
                {group.title}
              </h3>
              {group.rows.map((row) =>
                row.id && row.id === recording ? (
                  <RecordingRow
                    key={row.id}
                    row={row}
                    id={row.id}
                    pending={pending}
                    isMac={isMac}
                    onKey={(key) => {
                      const conflict = conflictsFor(row.id as CommandId, key, {
                        layers,
                        isMac,
                        web,
                      });
                      if (!conflict) {
                        saveBindings(
                          setBinding(layers.bindings, row.id as CommandId, [key], layers),
                        );
                        return stop();
                      }
                      if (conflict.kind === "clash")
                        return setPending({ kind: "clash", key, conflict });
                      setPending({ kind: "refused", reason: conflict.reason });
                    }}
                    onReplace={(key, owners) => {
                      saveBindings(
                        takeKey(layers.bindings, row.id as CommandId, key, owners, layers),
                      );
                      stop();
                    }}
                    onCancel={(refocusRow) => stop(refocusRow)}
                  />
                ) : (
                  <KeyRow
                    key={row.id ?? row.label}
                    row={row}
                    onRecord={row.id ? () => start(row.id as CommandId) : undefined}
                    onReset={
                      row.id && row.yours
                        ? () => {
                            saveBindings(resetBinding(layers.bindings, row.id as CommandId));
                            setRefocus({ id: row.id as CommandId });
                          }
                        : undefined
                    }
                  />
                ),
              )}
              {group.title === SEARCH_AND_NEW && learned ? <LearnedRow /> : null}
            </section>
          ))}
        </div>
        <div className="flex items-center gap-3 px-2">
          <Button
            variant="outline"
            size="sm"
            disabled={changedCount(layers.bindings) === 0}
            onClick={() => {
              stop();
              saveBindings(resetBinding(layers.bindings, "all"));
              // The button turns itself off: Find keeps the keyboard on the page.
              findRef.current?.focus();
            }}
          >
            Reset all keys
          </Button>
          <span className="ml-auto text-xs text-muted-foreground">
            Changing a Go to key changes it inside Search and New too.
          </span>
        </div>
      </div>
    </SettingsSectionShell>
  );
}

function Keys({ row }: { row: KeyRowModel }) {
  if (row.keys.length === 0) return <span className="text-xs text-muted-foreground">No key</span>;
  if (row.range)
    return (
      <span className="flex items-center gap-1">
        <Kbd>{row.keys[0]}</Kbd>
        <span className="text-muted-foreground">–</span>
        <Kbd>{row.keys[1]}</Kbd>
      </span>
    );
  return (
    <span className="flex flex-wrap items-center justify-end gap-1">
      {row.keys.map((k) => (
        <Kbd key={k}>{k}</Kbd>
      ))}
    </span>
  );
}

function KeyRow({
  row,
  onRecord,
  onReset,
}: {
  row: KeyRowModel;
  onRecord?: () => void;
  onReset?: () => void;
}) {
  return (
    <div className="flex min-h-9 items-center gap-2 rounded-md px-2" data-key-row={row.id ?? ""}>
      <span className="text-sm text-foreground">{row.label}</span>
      {row.yours ? <YoursMark /> : null}
      <span className="ml-auto flex items-center gap-2">
        {row.locked ? (
          <>
            <Lock className="size-icon-xs text-muted-foreground" aria-label="Fixed" />
            <Keys row={row} />
          </>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            onClick={onRecord}
            aria-label={`Change the keys for ${row.label}`}
          >
            <Keys row={row} />
          </Button>
        )}
        {onReset ? (
          <Button variant="outline" size="sm" onClick={onReset}>
            Reset
          </Button>
        ) : null}
      </span>
    </div>
  );
}

/**
 * The row taking new keys. While it listens it has the keyboard to itself: a window
 * capture listener runs before the app's hotkeys and Settings' own Esc, so ⌘K or ⌘, are
 * recorded, not run. Esc stops listening; so does a click outside the row.
 */
function RecordingRow({
  row,
  id,
  pending,
  isMac,
  onKey,
  onReplace,
  onCancel,
}: {
  row: KeyRowModel;
  id: CommandId;
  pending: Pending;
  isMac: boolean;
  onKey: (key: Hotkey) => void;
  onReplace: (key: Hotkey, owners: CommandId[]) => void;
  onCancel: (refocusRow?: boolean) => void;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLButtonElement>(null);
  const latest = useRef({ onKey, onCancel });
  useEffect(() => {
    latest.current = { onKey, onCancel };
  });

  useEffect(() => {
    boxRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      const plain = !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
      // Esc stops listening wherever focus is, before Settings would close.
      if (event.key === "Escape" && plain) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return latest.current.onCancel();
      }
      // Replace keeps its keys (↵, Space), and Tab moves between it and the box.
      const inRow = rowRef.current?.contains(event.target as Node) ?? false;
      if (inRow && (event.target !== boxRef.current || event.key === "Tab")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const key = hotkeyFromEvent(event, isMac);
      if (key) latest.current.onKey(key);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!rowRef.current?.contains(event.target as Node)) latest.current.onCancel();
    };
    // Tab out of the row (past Replace) stops listening too.
    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget as Node | null;
      if (next && !rowRef.current?.contains(next)) latest.current.onCancel(false);
    };
    const row = rowRef.current;
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    row?.addEventListener("focusout", onFocusOut);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
      row?.removeEventListener("focusout", onFocusOut);
    };
  }, [isMac]);

  const shown = pending.kind === "clash" ? formatKey(pending.key, isMac) : "";
  return (
    <div ref={rowRef} className="flex flex-col gap-1" data-key-row={id} data-recording="">
      <div className="flex min-h-9 items-center gap-2 rounded-md bg-state-selected px-2 ring-1 ring-state-selected-edge ring-inset">
        <span className="text-sm text-foreground">{row.label}</span>
        <span className="ml-auto flex items-center gap-2">
          <Button
            ref={boxRef}
            variant="outline"
            size="sm"
            className="border-foreground"
            aria-label={`Press new keys for ${row.label}`}
            aria-live="polite"
          >
            <span className="text-xs">Press keys…</span>
            {shown ? <Kbd>{shown}</Kbd> : null}
          </Button>
        </span>
      </div>
      {pending.kind === "refused" ? (
        <p role="status" className="px-2 text-xs text-warning">
          {pending.reason} Press other keys.
        </p>
      ) : null}
      {pending.kind === "clash" ? (
        <div role="status" className="flex items-center gap-2 px-2 text-xs text-warning">
          <span>{pending.conflict.reason} Replace it, or press other keys.</span>
          <Button
            className="ml-auto"
            variant="outline"
            size="sm"
            onClick={() => onReplace(pending.key, pending.conflict.owners)}
          >
            Replace
          </Button>
        </div>
      ) : null}
    </div>
  );
}

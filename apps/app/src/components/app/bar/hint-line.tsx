// The bar's foot (frames #find-here, #find-actions, #keys-web): "Hold ⌘ for numbers" on the
// left, then only the keys that work in this state. On a result: ↵ Open, ⌘↵ Right panel (where
// the page has one), Tab Actions (SN-5); in a result's actions: ↵ Run, esc Back to results.
// ⇧↵ joins with SN-4, which gives it something to do. In New (SN-8, frame #new-task): ↵ Add,
// ⌘↵ Add, next, ⇧↵ Description (a task), ⌘K Search instead, esc Keep as draft (a task) or Close.
// "Show keyboard hints" off (SN-2, Settings → Keyboard) hides the whole line.

import { formatKey } from "../../../lib/keymap/format";
import { usePreferencesValue } from "../../../lib/preferences";
import { Kbd } from "../../ui/kbd";

type Hint = { key: string; label: string };

function hintsFor({
  mode,
  canOpen,
  onResult,
  canPanel,
  isMac,
  newHints,
}: {
  mode: "results" | "actions" | "new";
  canOpen: boolean;
  onResult: boolean;
  canPanel: boolean;
  isMac: boolean;
  newHints?: NewHints;
}): Hint[] {
  if (mode === "actions") {
    return [
      { key: "↵", label: "Run" },
      { key: "esc", label: "Back to results" },
    ];
  }
  if (mode === "new") return newHintsFor(newHints, isMac);
  const out: Hint[] = [];
  if (mode === "results" && canOpen) out.push({ key: "↵", label: "Open" });
  if (mode === "results" && canPanel) {
    out.push({ key: formatKey("Mod+Enter", isMac), label: "Right panel" });
  }
  if (mode === "results" && onResult) out.push({ key: "Tab", label: "Actions" });
  out.push({ key: "esc", label: "Close" });
  return out;
}

/** What New's foot lists: a task's keys, another type's, or none to act on (view only). */
export type NewHints = {
  task: boolean;
  canAdd: boolean;
  searchKey: string;
  /** What ↵ does ("Send", "Open the composer"); "Add" when unset (SN-10). */
  enter?: string;
  /** What ⌘↵ does, or null where it does nothing; "Add, next" when unset. */
  next?: string | null;
  /** What ⇧↵ does ("New line"); a task's "Description" when unset, else nothing. */
  shift?: string | null;
};

/** The hints a New body gives its foot (the bar adds the Search key). */
export type NewFootHints = Omit<NewHints, "searchKey">;

function newHintsFor(h: NewHints | undefined, isMac: boolean): Hint[] {
  const out: Hint[] = [];
  if (h?.canAdd) {
    out.push({ key: "↵", label: h.enter ?? "Add" });
    if (h.next !== null)
      out.push({ key: formatKey("Mod+Enter", isMac), label: h.next ?? "Add, next" });
    const shift = h.shift !== undefined ? h.shift : h.task ? "Description" : null;
    if (shift) out.push({ key: "⇧↵", label: shift });
  }
  if (h?.searchKey) out.push({ key: h.searchKey, label: "Search instead" });
  out.push({ key: "esc", label: h?.task && h.canAdd ? "Keep as draft" : "Close" });
  return out;
}

export function HintLine({
  hold,
  mode = "results",
  canOpen,
  onResult = false,
  canPanel = false,
  isMac = true,
  newHints,
}: {
  hold: string;
  mode?: "results" | "actions" | "new";
  canOpen: boolean;
  /** The highlight is on a result (not "Show all"): Tab and ⌘↵ act on it. */
  onResult?: boolean;
  /** ⌘↵ can open it in this page's right panel. */
  canPanel?: boolean;
  isMac?: boolean;
  /** New's keys (mode "new"). */
  newHints?: NewHints;
}) {
  const { keyHints } = usePreferencesValue();
  if (keyHints === false) return null;
  const hints = hintsFor({ mode, canOpen, onResult, canPanel, isMac, newHints });
  return (
    <div
      data-slot="bar-hints"
      // The keys are on the line and the rows already; read aloud they would only repeat.
      aria-hidden="true"
      className="flex items-center gap-3 border-t border-border px-3 py-1.5 text-xs text-muted-foreground"
    >
      <span>Hold {hold} for numbers</span>
      <span className="ml-auto flex items-center gap-3">
        {hints.map((h) => (
          <span key={h.label} className="flex items-center gap-1">
            <Kbd>{h.key}</Kbd>
            <span>{h.label}</span>
          </span>
        ))}
      </span>
    </div>
  );
}

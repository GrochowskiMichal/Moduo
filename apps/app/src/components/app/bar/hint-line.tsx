// The bar's foot (frames #find-here, #find-actions, #keys-web): "Hold ⌘ for numbers" on the
// left, then only the keys that work in this state. On a result: ↵ Open, ⌘↵ Right panel (where
// the page has one), Tab Actions (SN-5); in a result's actions: ↵ Run, esc Back to results.
// ⇧↵ joins with SN-4, which gives it something to do.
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
}: {
  mode: "results" | "actions" | "new";
  canOpen: boolean;
  onResult: boolean;
  canPanel: boolean;
  isMac: boolean;
}): Hint[] {
  if (mode === "actions") {
    return [
      { key: "↵", label: "Run" },
      { key: "esc", label: "Back to results" },
    ];
  }
  const out: Hint[] = [];
  if (mode === "results" && canOpen) out.push({ key: "↵", label: "Open" });
  if (mode === "results" && canPanel) {
    out.push({ key: formatKey("Mod+Enter", isMac), label: "Right panel" });
  }
  if (mode === "results" && onResult) out.push({ key: "Tab", label: "Actions" });
  out.push({ key: "esc", label: "Close" });
  return out;
}

export function HintLine({
  hold,
  mode = "results",
  canOpen,
  onResult = false,
  canPanel = false,
  isMac = true,
}: {
  hold: string;
  mode?: "results" | "actions" | "new";
  canOpen: boolean;
  /** The highlight is on a result (not "Show all"): Tab and ⌘↵ act on it. */
  onResult?: boolean;
  /** ⌘↵ can open it in this page's right panel. */
  canPanel?: boolean;
  isMac?: boolean;
}) {
  const { keyHints } = usePreferencesValue();
  if (keyHints === false) return null;
  const hints = hintsFor({ mode, canOpen, onResult, canPanel, isMac });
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

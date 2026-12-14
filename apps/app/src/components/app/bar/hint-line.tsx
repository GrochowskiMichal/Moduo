// The bar's foot (frames #find-here, #keys-web): "Hold ⌘ for numbers" on the left, then only
// the keys that work in this state. SN-3 shows ↵ Open and esc Close; Tab, ⌘↵ and ⇧↵ join
// with SN-4/SN-5, which give them something to do.
// "Show keyboard hints" off (SN-2, Settings → Keyboard) hides the whole line.

import { usePreferencesValue } from "../../../lib/preferences";
import { Kbd } from "../../ui/kbd";

export function HintLine({ hold, canOpen }: { hold: string; canOpen: boolean }) {
  const { keyHints } = usePreferencesValue();
  if (keyHints === false) return null;
  return (
    <div
      data-slot="bar-hints"
      // The keys are on the line and the rows already; read aloud they would only repeat.
      aria-hidden="true"
      className="flex items-center gap-3 border-t border-border px-3 py-1.5 text-xs text-muted-foreground"
    >
      <span>Hold {hold} for numbers</span>
      <span className="ml-auto flex items-center gap-3">
        {canOpen ? (
          <span className="flex items-center gap-1">
            <Kbd>↵</Kbd>
            <span>Open</span>
          </span>
        ) : null}
        <span className="flex items-center gap-1">
          <Kbd>esc</Kbd>
          <span>Close</span>
        </span>
      </span>
    </div>
  );
}

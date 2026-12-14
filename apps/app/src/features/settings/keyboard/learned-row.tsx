// "Reset what Search learned" (SN-12, AC16), in Settings → Keyboard's Search and New
// group. Search ranks what you opened after typing right after exact titles for the same
// letters (search_picks, per person, synced); this clears every pick, in every workspace.
// Shown only with the bar (the `search-and-new` flag): nothing else teaches Search.

import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useFlag } from "@/hooks/use-flag";
import { useAuth } from "@/providers/auth-provider";

export const LEARNED_LABEL = "Reset what Search learned";

/** The words Find matches the row by. */
const FIND_WORDS = "reset what search learned picks results ranking";

export function matchesLearnedRow(query: string): boolean {
  const q = query.trim().toLowerCase();
  return q === "" || q.split(/\s+/).every((w) => FIND_WORDS.includes(w));
}

export function LearnedRow() {
  const bar = useFlag("search-and-new");
  const { runtime } = useAuth();
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  if (!bar) return null;

  const reset = () => {
    if (!runtime || state === "busy") return;
    setState("busy");
    runtime.spine.clearPicks().then(
      () => setState("done"),
      () => {
        setState("idle");
        toast.error("Couldn't reset what Search learned. Try again.");
      },
    );
  };

  return (
    <div className="flex min-h-9 items-center gap-2 rounded-md px-2" data-learned-row="">
      <span className="text-sm text-foreground">
        {state === "done" ? "Search starts fresh" : "Results you open rank higher next time"}
      </span>
      <span className="ml-auto flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={!runtime || state !== "idle"}
          onClick={reset}
        >
          {LEARNED_LABEL}
        </Button>
      </span>
    </div>
  );
}

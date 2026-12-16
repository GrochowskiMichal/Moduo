// HW-53 — Pinned note's settings: which note, picked with the CT-4
// MentionPicker (HW-30 Hub's picker, notes only), stored under its own config
// keys so a Hub's pick and a Pinned note's never mix. Its own file, so opening
// settings never loads Notes' editor.

import { StickyNote } from "lucide-react";
import { useState } from "react";

import { Eyebrow } from "@/components/ui/eyebrow";
import { PINNED_COPY, pinnedNoteId, pinnedNoteLabel, pinNotePatch } from "@/features/notes/pinned";
import { useMentionSearch } from "@/features/spine/hooks/use-mention-search";
import { MentionPicker } from "@/features/spine/ui/mention-picker";
import { getRuntime } from "@/lib/runtime";

import { useDashboardSource } from "../../context/dashboard-data-context";
import type { SettingsFormProps } from "../../registry/widget-slots";

export function PinnedNoteSettings({ widget, updateConfig }: SettingsFormProps) {
  const workspaceId = useDashboardSource("workspaceId");
  const [open, setOpen] = useState(false);
  const picked = pinnedNoteId(widget.config) ? pinnedNoteLabel(widget.config) : null;

  const search = useMentionSearch({
    runtime: getRuntime(),
    workspaceId,
    trigger: "ref",
    includePeople: false,
    types: ["note"],
    enabled: open,
  });

  return (
    <div className="flex flex-col gap-2">
      <Eyebrow as="p">Note</Eyebrow>
      {picked ? <p className="truncate text-sm text-foreground">{picked}</p> : null}
      <MentionPicker
        trigger={
          <button
            type="button"
            className="flex items-center gap-1.5 self-start rounded-md border border-border px-3 py-1.5 text-sm text-muted-foreground hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <StickyNote className="size-icon-sm" aria-hidden />
            {picked ? PINNED_COPY.chooseAnother : PINNED_COPY.choose}
          </button>
        }
        open={open}
        onOpenChange={setOpen}
        candidates={search.candidates}
        query={search.query}
        onQueryChange={search.setQuery}
        loading={search.loading}
        placeholder="Find a note"
        emptyLabel="No matches"
        onSelect={(candidate) => {
          if (candidate.kind === "entity" && candidate.ref.type === "note") {
            updateConfig(pinNotePatch(candidate.ref.id, candidate.label));
          }
          setOpen(false);
        }}
      />
    </div>
  );
}

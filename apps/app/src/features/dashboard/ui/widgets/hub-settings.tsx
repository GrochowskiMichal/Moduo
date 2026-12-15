// HW-30 — what a Hub is about, in its settings (was Pinned's picker, HW-3):
// a client, project, person or any item, picked with the CT-4 MentionPicker.
// The pick is stored as `config.pinned` so a saved Pinned tile keeps its item
// when it becomes a Hub. With no pick, a Hub on a scoped page is about that
// page's client, project or person (HW-6).

import { Pin } from "lucide-react";
import { useState } from "react";

import { Eyebrow } from "@/components/ui/eyebrow";
import { useMentionSearch } from "@/features/spine/hooks/use-mention-search";
import { MentionPicker } from "@/features/spine/ui/mention-picker";
import { getRuntime } from "@/lib/runtime";

import { useDashboardSource } from "../../context/dashboard-data-context";
import { readHubPick } from "../../hub-subject";
import type { SettingsFormProps } from "../../registry/widget-slots";

export function HubSettings({ widget, updateConfig }: SettingsFormProps) {
  const workspaceId = useDashboardSource("workspaceId");
  const [open, setOpen] = useState(false);
  const pick = readHubPick(widget.config);

  const search = useMentionSearch({
    runtime: getRuntime(),
    workspaceId,
    trigger: "ref",
    includePeople: false,
    enabled: open,
  });

  return (
    <div className="flex flex-col gap-2">
      <Eyebrow as="p">About</Eyebrow>
      {pick ? <p className="truncate text-sm text-foreground">{pick.label}</p> : null}
      <MentionPicker
        trigger={
          <button
            type="button"
            className="flex items-center gap-1.5 self-start rounded-md border border-border px-3 py-1.5 text-sm text-muted-foreground hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Pin className="size-icon-sm" aria-hidden />
            {pick ? "Pick something else" : "Pick"}
          </button>
        }
        open={open}
        onOpenChange={setOpen}
        candidates={search.candidates}
        query={search.query}
        onQueryChange={search.setQuery}
        loading={search.loading}
        placeholder="Pick a client, project, task or note"
        emptyLabel="No matches"
        onSelect={(candidate) => {
          if (candidate.kind === "entity") {
            updateConfig({
              pinned: {
                type: candidate.ref.type,
                id: candidate.ref.id,
                label: candidate.label,
                icon: candidate.icon,
              },
            });
          }
          setOpen(false);
        }}
      />
      {pick ? (
        <button
          type="button"
          onClick={() => updateConfig({ pinned: null })}
          className="self-start text-xs text-subtle-foreground hover:text-foreground"
        >
          Follow the page instead
        </button>
      ) : null}
    </div>
  );
}

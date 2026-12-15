// DB-6 — "Pinned item" widget (Large / Extra large). Pin any registry entity
// (task/note/contact/event…) via the CT-4 MentionPicker (trigger 'ref'), in the
// widget's settings (HW-3: `PinnedSettings`, in the expanded view; unpinned,
// the tile shows one "Set up"). The row deep-links into its module. The picked
// ref + label/icon are stored in config (updateConfig); a stale label is
// acceptable at alpha.

import { Pin } from "lucide-react";
import { useState } from "react";

import { Eyebrow } from "@/components/ui/eyebrow";
import { useMentionSearch } from "@/features/spine/hooks/use-mention-search";
import { resolveEntityIcon } from "@/features/spine/icon-map";
import { MentionPicker } from "@/features/spine/ui/mention-picker";
import { getRuntime } from "@/lib/runtime";

import { useDashboardSource } from "../../context/dashboard-data-context";
import { SetUpState } from "../../kit/set-up";
import type { WidgetComponentProps } from "../../registry/types";
import type { SettingsFormProps } from "../../registry/widget-slots";
import { openEntity } from "../../widget-nav";

type Pinned = { type: string; id: string; label: string; icon: string | null };

function readPinned(config: Record<string, unknown>): Pinned | null {
  const p = config.pinned;
  if (!p || typeof p !== "object") return null;
  const rec = p as Record<string, unknown>;
  if (typeof rec.type !== "string" || typeof rec.id !== "string") return null;
  return {
    type: rec.type,
    id: rec.id,
    label: typeof rec.label === "string" ? rec.label : rec.type,
    icon: typeof rec.icon === "string" ? rec.icon : null,
  };
}

/** What's pinned, in the widget's settings (HW-3; was the tile's own picker). */
export function PinnedSettings({ widget, updateConfig }: SettingsFormProps) {
  const workspaceId = useDashboardSource("workspaceId");
  const [open, setOpen] = useState(false);
  const pinned = readPinned(widget.config);

  const search = useMentionSearch({
    runtime: getRuntime(),
    workspaceId,
    trigger: "ref",
    includePeople: false,
    enabled: open,
  });

  return (
    <div className="flex flex-col gap-2">
      <Eyebrow as="p">Pinned</Eyebrow>
      {pinned ? <p className="truncate text-sm text-foreground">{pinned.label}</p> : null}
      <MentionPicker
        trigger={
          <button
            type="button"
            className="flex items-center gap-1.5 self-start rounded-md border border-border px-3 py-1.5 text-sm text-muted-foreground hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Pin className="size-icon-sm" aria-hidden />
            {pinned ? "Pin something else" : "Pin something"}
          </button>
        }
        open={open}
        onOpenChange={setOpen}
        candidates={search.candidates}
        query={search.query}
        onQueryChange={search.setQuery}
        loading={search.loading}
        placeholder="Pin a task, note, contact…"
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
    </div>
  );
}

export function PinnedWidget({ widget }: WidgetComponentProps) {
  const pinned = readPinned(widget.config);
  if (!pinned) return <SetUpState title="Pin a task, note or contact" />;

  const Icon = resolveEntityIcon(pinned.type, pinned.icon);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 px-3 text-center">
      <button
        type="button"
        onClick={() => openEntity(pinned.type, pinned.id)}
        className="flex max-w-full flex-col items-center gap-1.5 rounded-md p-2 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon className="size-icon-lg text-muted-foreground" aria-hidden />
        <span className="max-w-full truncate text-sm font-medium text-foreground">
          {pinned.label}
        </span>
        <Eyebrow tone="tag">{pinned.type}</Eyebrow>
      </button>
    </div>
  );
}

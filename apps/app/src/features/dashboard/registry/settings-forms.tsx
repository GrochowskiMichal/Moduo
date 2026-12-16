// DB-8 → HW-3 — today's widgets' own options, drawn in the settings view of the
// expanded view under Title row and Size (H24 a: the ⋯ popover and the inline
// editors are gone). Tasks (project filter) and the ones that used to edit on
// the tile: Pinned (item). Each widget block replaces its form when it
// rebuilds the widget (Weather's, Countdown's and Team now's moved to their own
// slots, HW-41, HW-42, HW-23).

import { Eyebrow } from "@/components/ui/eyebrow";
import { cn } from "@/lib/utils";

import { useDashboardSource } from "../context/dashboard-data-context";
import type { WidgetType } from "../engine/types";
import { PinnedSettings } from "../ui/widgets/pinned-widget";
import type { SettingsFormComponent, SettingsFormProps } from "./widget-slots";

type ConfigFormProps = SettingsFormProps;

// ── Focus (project filter; the Tasks widget's, kept by HW-10) ─────────────────
function TasksConfig({ widget, updateConfig }: ConfigFormProps) {
  const tasks = useDashboardSource("tasks");
  const buckets = tasks.data.buckets;
  const selected = Array.isArray(widget.config.projectIds)
    ? (widget.config.projectIds as unknown[]).filter((id): id is string => typeof id === "string")
    : [];

  const toggle = (id: string) => {
    const next = selected.includes(id) ? selected.filter((b) => b !== id) : [...selected, id];
    updateConfig({ projectIds: next });
  };

  return (
    <div className="flex flex-col gap-2">
      <Eyebrow as="p">Projects {selected.length === 0 ? "(all)" : `(${selected.length})`}</Eyebrow>
      {buckets.length === 0 ? (
        <p className="text-xs text-muted-foreground">No projects yet.</p>
      ) : (
        <ul className="flex max-h-48 flex-col gap-0.5 overflow-y-auto scrollbar-thin">
          {buckets.map((bucket) => {
            const on = selected.includes(bucket.id);
            return (
              <li key={bucket.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(bucket.id)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    on ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-3.5 shrink-0 place-items-center rounded-sm border",
                      on ? "border-primary bg-primary text-primary-foreground" : "border-border",
                    )}
                    aria-hidden
                  >
                    {on ? "✓" : ""}
                  </span>
                  <span className="min-w-0 truncate">{bucket.name}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Today's widgets' own settings forms (registered in `widget-slots.tsx`). */
export const LEGACY_SETTINGS_FORMS: Partial<Record<WidgetType, SettingsFormComponent>> = {
  focus: TasksConfig,
  pinned: PinnedSettings,
};

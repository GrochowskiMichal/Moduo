// Settings → Preferences → Top bar (AO-9, call 29a; SN-13): the module tabs this person
// shows, one switch each, in their order. Home always shows and always comes first; the
// other rows move by dragging their handle, or with ↑ and ↓ on it. The top bar, the ⌘
// numbers and the bar's tabs row follow the order (`orderModuleNavItems`). The top bar's
// tab menu ("Edit tabs") opens here.

import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useState } from "react";

import {
  moveInModuleOrder,
  orderModuleNavItems,
  visibleModuleNavItems,
} from "../../../components/app/app-chrome-constants";
import type { ModuleNavItem } from "../../../components/app/app-chrome-types";
import {
  hideableModuleOf,
  showModuleTab,
  TOP_BAR_SETTINGS_SUB,
} from "../../../components/app/module-tabs";
import { IconButton } from "../../../components/ui/icon-button";
import { Switch } from "../../../components/ui/switch";
import { useFlags } from "../../../hooks/use-flag";
import {
  currentPreferences,
  HIDEABLE_MODULES,
  type HideableModule,
  updatePreferences,
  usePreferencesValue,
} from "../../../lib/preferences";
import { useWorkspace } from "../../../providers/workspace-provider";
import { PrefGroup, PrefRow } from "./preferences-section";

/** A drag starts after 4 px, so a click on the handle stays a click. */
const POINTER = { activationConstraint: { distance: 4 } };

/** Puts `id` at `to` among the listed modules, keeping every module's place in the full
 *  order (one this workspace doesn't show keeps its own). */
export function moveModuleTo(listed: readonly HideableModule[], id: HideableModule, to: number) {
  const from = listed.indexOf(id);
  if (from < 0 || to < 0 || to >= listed.length || to === from) return;
  const next = arrayMove([...listed], from, to);
  const before = next[to + 1] ?? null;
  updatePreferences({
    moduleOrder: moveInModuleOrder(
      currentPreferences().moduleOrder,
      HIDEABLE_MODULES,
      id,
      before,
    ) as HideableModule[],
  });
}

export function TopBarGroup() {
  const { modulePermissions } = useWorkspace();
  const flags = useFlags();
  const { hiddenModules, moduleOrder } = usePreferencesValue();
  const items = orderModuleNavItems(
    visibleModuleNavItems(modulePermissions, flags.on),
    moduleOrder,
  );
  const listed = items.map(hideableModuleOf).filter((id): id is HideableModule => id !== null);
  const sensors = useSensors(useSensor(PointerSensor, POINTER));
  // A move by key, read out by screen readers (a drag has dnd-kit's own announcements).
  const [announced, setAnnounced] = useState("");

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    moveModuleTo(listed, active.id as HideableModule, listed.indexOf(over.id as HideableModule));
  };

  const moveByKey = (id: HideableModule, event: KeyboardEvent) => {
    const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (step === 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    const to = listed.indexOf(id) + step;
    if (to < 0 || to >= listed.length) return;
    moveModuleTo(listed, id, to);
    // Say where it went: its number is its place after Home.
    const label = items.find((item) => hideableModuleOf(item) === id)?.label ?? id;
    setAnnounced(`${label} is now ${to + 2} of ${listed.length + 1}`);
    // The row moved in the DOM: its handle keeps focus.
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`[data-move-module="${id}"]`)?.focus(),
    );
  };

  return (
    <div data-settings-sub={TOP_BAR_SETTINGS_SUB}>
      <PrefGroup
        label="Top bar"
        description="Drag a module to change its place and its number. A hidden module stays in search, links and capture, with its key."
      >
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={listed} strategy={verticalListSortingStrategy}>
            {items.map((item) => {
              const id = hideableModuleOf(item);
              if (item.href === "/" || !id) {
                return (
                  <PrefRow
                    key={item.href}
                    data-slot="top-bar-module"
                    title={item.label}
                    description="Home always shows, first."
                    leading={<HandleSpace />}
                  >
                    <Switch checked disabled aria-label={`Show ${item.label} in the top bar`} />
                  </PrefRow>
                );
              }
              const shown = !hiddenModules.includes(id);
              return (
                <SortableModuleRow key={item.href} id={id} item={item} onKey={moveByKey}>
                  <Switch
                    checked={shown}
                    aria-label={`Show ${item.label} in the top bar`}
                    onCheckedChange={(next) =>
                      next
                        ? showModuleTab(id)
                        : updatePreferences({ hiddenModules: [...hiddenModules, id] })
                    }
                  />
                </SortableModuleRow>
              );
            })}
          </SortableContext>
        </DndContext>
      </PrefGroup>
      <span role="status" aria-live="polite" data-slot="top-bar-announce" className="sr-only">
        {announced}
      </span>
    </div>
  );
}

/** Home's empty handle slot, so every title starts at the same edge. */
function HandleSpace() {
  return <span aria-hidden className="size-(--ctrl-h-sm) shrink-0" />;
}

function SortableModuleRow({
  id,
  item,
  onKey,
  children,
}: {
  id: HideableModule;
  item: ModuleNavItem;
  onKey: (id: HideableModule, event: KeyboardEvent) => void;
  children: ReactNode;
}) {
  const { setNodeRef, setActivatorNodeRef, listeners, transform, transition, isDragging } =
    useSortable({ id });
  return (
    <PrefRow
      ref={setNodeRef}
      data-slot="top-bar-module"
      // dnd-kit's own transform while sorting (no design property).
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={isDragging ? "relative z-10 bg-card" : undefined}
      title={item.label}
      leading={
        <IconButton
          ref={setActivatorNodeRef}
          {...listeners}
          icon={GripVertical}
          label={`Move ${item.label}`}
          tooltip="Drag, or press ↑ and ↓"
          data-move-module={id}
          className="cursor-grab text-muted-foreground active:cursor-grabbing"
          onKeyDown={(event) => onKey(id, event)}
        />
      }
    >
      {children}
    </PrefRow>
  );
}

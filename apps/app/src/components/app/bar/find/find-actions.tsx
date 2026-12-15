// A result's actions in the bar (SN-5, spec §2.3, frame #find-actions): Tab on a result lists
// what you can do with it, each with its key, read from the one action list
// (lib/actions/item-actions.ts) so the names and keys are the ones every other surface shows
// (AC36). ↵ runs the highlighted one; Esc goes back to the results.

import { CornerDownRight } from "lucide-react";

import type { ItemActionDef, ItemRef } from "../../../../lib/actions/item-actions";
import { itemActionKeyLabel } from "../../../../lib/actions/item-actions";
import { CommandGroup, CommandItem } from "../../../ui/command";
import { Kbd } from "../../../ui/kbd";

/** cmdk's value for an action row: the highlight is kept by it. */
export const actionValue = (id: string) => `action:${id}`;

export function FindActions({
  item,
  actions,
  isMac,
  onRun,
}: {
  item: ItemRef;
  actions: readonly ItemActionDef[];
  isMac: boolean;
  onRun: (action: ItemActionDef) => void;
}) {
  const title = item.title.trim() || "Untitled";
  return (
    <>
      <div
        data-slot="bar-actions-head"
        className="flex min-w-0 items-center gap-2 px-2 pt-1.5 pb-2 text-sm text-muted-foreground"
      >
        <CornerDownRight className="size-4 shrink-0" aria-hidden />
        <span className="min-w-0 truncate font-medium text-foreground">{title}</span>
      </div>
      <CommandGroup aria-label={`Actions for ${title}`}>
        {actions.map((action) => {
          const key = itemActionKeyLabel(action, isMac);
          const Icon = action.icon;
          return (
            <CommandItem
              key={action.id}
              value={actionValue(action.id)}
              onSelect={() => onRun(action)}
              aria-label={key ? `${action.label}, ${key}` : action.label}
            >
              {Icon ? <Icon aria-hidden /> : null}
              <span className="min-w-0 truncate">{action.label}</span>
              {key ? (
                <span data-key-hint="" className="ml-auto flex shrink-0 items-center">
                  <Kbd>{key}</Kbd>
                </span>
              ) : null}
            </CommandItem>
          );
        })}
      </CommandGroup>
    </>
  );
}

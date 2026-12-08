import { ChevronDown } from "lucide-react";

import { Button } from "../../../components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../../../components/ui/dropdown-menu";
import { type AgentLevel, LEVEL_LABELS, type PickableLevel } from "../connected-apps";

export type LevelOption = { value: PickableLevel; disabled?: boolean };

/**
 * A workspace's level on a connection as K1 and K6 draw it: the level in a
 * small control with a chevron, opening Can edit, Can view (and Custom where
 * the screen offers it). Off options stay listed, so the ladder reads whole.
 */
export function AgentLevelMenu({
  value,
  options,
  onChange,
  label,
  disabled = false,
  shown,
}: {
  value: AgentLevel;
  options: readonly LevelOption[];
  onChange: (next: PickableLevel) => void;
  /** The control's accessible name ("Claude's level in Becker Studio"). */
  label: string;
  disabled?: boolean;
  /** What the control reads when it differs from the level it changes (K6 shows what a connection can do now). */
  shown?: AgentLevel;
}) {
  const text = LEVEL_LABELS[shown ?? value];
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <Button type="button" variant="outline" size="sm" aria-label={`${label}: ${text}`}>
          {text}
          <ChevronDown aria-hidden className="size-icon-sm text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => {
            // Custom again reopens its per-module rows.
            if (next !== value || next === "custom") onChange(next as PickableLevel);
          }}
        >
          {options.map((option) => (
            <DropdownMenuRadioItem
              key={option.value}
              value={option.value}
              disabled={option.disabled}
            >
              {LEVEL_LABELS[option.value]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * K1, K2 and K5 (AO-11, .design/auth-onboarding/prototypes/round-4.html): the
 * consent screen's workspace list. A row per workspace with a tick, its mark,
 * its name over a small line (the person's role, or why it's limited) and a
 * level; Custom opens the seven modules under the row as None / View / Edit,
 * a level above the person's access greyed out. Built on the pure rules in
 * `../consent-workspaces.ts`; the key card's `KeyScopeFields` stays Settings'.
 */

import { ChevronDown } from "lucide-react";
import { useId } from "react";

import { Checkbox } from "../../../components/ui/checkbox";
import { fieldShellVariants } from "../../../components/ui/field-shell";
import { SegmentedControl } from "../../../components/ui/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../components/ui/select";
import { cn } from "../../../lib/utils";
import { WorkspaceMark } from "../../workspaces/ui/workspace-mark";
import {
  KEY_SCOPE_LABELS,
  KEY_SCOPE_MODULES,
  MCP_KEY_SCOPES,
  type McpKeyScope,
  type McpKeyScopes,
  scopeDependencyNotes,
} from "../api-keys";
import {
  type ConsentLevel,
  type ConsentRowState,
  type ConsentRowWorkspace,
  customCeilings,
  levelScopes,
  rowKind,
  rowLine,
} from "../consent-workspaces";

const RANK: Record<McpKeyScope, number> = { none: 0, view: 1, edit: 2 };

export const LEVEL_LABELS: Record<ConsentLevel | "none", string> = {
  view: "Can view",
  edit: "Can edit",
  custom: "Custom",
  none: "No access",
};

/** Under a module, when Chat is off for the workspace's plan. */
export const CHAT_PLAN_NOTE = "Chat is on the Duo and Team plans.";

export function ConsentWorkspaceList({
  workspaces,
  rows,
  onRow,
  fullWorkspaceIds,
  chatOff,
  disabled,
}: {
  workspaces: readonly ConsentRowWorkspace[];
  rows: Readonly<Record<string, ConsentRowState>>;
  onRow: (workspaceId: string, next: ConsentRowState) => void;
  fullWorkspaceIds: readonly string[];
  /** Workspaces whose plan has no Chat. */
  chatOff: readonly string[];
  disabled?: boolean;
}) {
  const idPrefix = useId();
  return (
    <ul
      aria-label="Workspaces"
      className="m-0 flex list-none flex-col overflow-hidden rounded-md border border-border p-0"
    >
      {workspaces.map((ws, i) => {
        const row = rows[ws.id];
        if (!row) return null;
        const kind = rowKind(ws);
        const locked = kind === "off" || kind === "no_keys";
        const nameId = `${idPrefix}-${i}-name`;
        const lineId = `${idPrefix}-${i}-line`;
        const level: ConsentLevel | "none" = row.ticked ? row.level : "none";
        return (
          <li key={ws.id} className="border-t border-border first:border-t-0">
            <div
              data-slot="consent-workspace"
              data-locked={locked || undefined}
              className={cn(
                "flex h-12 items-center gap-2.5 pr-2 pl-3 text-base",
                // K1: a row the app won't reach reads quiet, ticked ones full.
                locked || !row.ticked ? "text-muted-foreground" : "text-foreground",
              )}
            >
              <Checkbox
                aria-labelledby={nameId}
                aria-describedby={lineId}
                checked={!locked && row.ticked}
                disabled={disabled || locked}
                onCheckedChange={(on) => onRow(ws.id, { ...row, ticked: on === true })}
              />
              <WorkspaceMark
                name={ws.name}
                icon={ws.icon}
                logoUrl={ws.logoUrl}
                className="size-6 rounded-md"
              />
              <span className="flex min-w-0 flex-1 flex-col leading-snug">
                <span id={nameId} className="truncate">
                  {ws.name}
                </span>
                <span id={lineId} className="truncate text-xs text-muted-foreground">
                  {rowLine(ws, fullWorkspaceIds.includes(ws.id))}
                </span>
              </span>
              {locked ? null : kind === "view_only" ? (
                // K5: the level, fixed, in the select's own shell without its chevron.
                <span
                  className={cn(
                    fieldShellVariants({ variant: "filled" }),
                    "flex h-(--ctrl-h-sm) w-fit min-w-0 shrink-0 items-center px-3 whitespace-nowrap text-muted-foreground",
                  )}
                >
                  {LEVEL_LABELS.view}
                </span>
              ) : (
                <Select
                  value={level}
                  onValueChange={(next) =>
                    onRow(
                      ws.id,
                      next === "none"
                        ? { ...row, ticked: false }
                        : { ...row, ticked: true, level: next as ConsentLevel },
                    )
                  }
                  disabled={disabled}
                >
                  <SelectTrigger
                    size="sm"
                    aria-label={`${ws.name} access`}
                    className={cn("w-auto shrink-0", !row.ticked && "text-muted-foreground")}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="end">
                    {(["view", "edit", "custom", "none"] as const).map((option) => (
                      <SelectItem key={option} value={option}>
                        {LEVEL_LABELS[option]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            {row.ticked && row.level === "custom" && kind === "open" ? (
              <CustomModules
                workspace={ws}
                value={levelScopes(ws, "custom", row.custom)}
                onChange={(custom) => onRow(ws.id, { ...row, custom })}
                chatOff={chatOff.includes(ws.id)}
                disabled={disabled}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** K2: the seven modules under a Custom row, None / View / Edit each. */
function CustomModules({
  workspace,
  value,
  onChange,
  chatOff,
  disabled,
}: {
  workspace: ConsentRowWorkspace;
  value: McpKeyScopes;
  onChange: (next: McpKeyScopes) => void;
  chatOff: boolean;
  disabled?: boolean;
}) {
  const idPrefix = useId();
  const ceilings = customCeilings(workspace);
  const notes = scopeDependencyNotes(value);
  const lines = [...Object.values(notes), chatOff ? CHAT_PLAN_NOTE : null].filter(Boolean);
  return (
    <fieldset
      aria-label={`${workspace.name} modules`}
      className="m-0 flex min-w-0 flex-col border-0 border-t border-border bg-background pt-1.5 pr-2 pb-2 pl-18"
    >
      {KEY_SCOPE_MODULES.map(({ module, label }) => {
        const { max, why } = ceilings[module];
        const whyId = `${idPrefix}-${module}-why`;
        return (
          <div key={module} className="flex h-9 items-center gap-3 text-sm">
            <span className="flex-1 text-muted-foreground">{label}</span>
            {why ? (
              <span id={whyId} className="sr-only">
                {why}
              </span>
            ) : null}
            <SegmentedControl
              size="xs"
              aria-label={`${label} access in ${workspace.name}`}
              aria-describedby={why ? whyId : undefined}
              items={MCP_KEY_SCOPES.map((level) => ({
                value: level,
                label: KEY_SCOPE_LABELS[level],
                disabled: RANK[level] > RANK[max],
              }))}
              value={value[module]}
              onValueChange={(next) => onChange({ ...value, [module]: next as McpKeyScope })}
              disabled={disabled}
            />
          </div>
        );
      })}
      {lines.length > 0 ? (
        <p className="m-0 pt-1 text-xs text-warning" aria-live="polite">
          {lines.join(" ")}
        </p>
      ) : null}
    </fieldset>
  );
}

/** K3: All workspaces' one level. */
export function AllWorkspacesLevel({
  value,
  onChange,
  covers,
  disabled,
}: {
  value: "view" | "edit";
  onChange: (next: "view" | "edit") => void;
  covers: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        Access in every workspace
      </label>
      <Select
        value={value}
        onValueChange={(next) => onChange(next === "view" ? "view" : "edit")}
        disabled={disabled}
      >
        <SelectTrigger id={id} aria-describedby={`${id}-help`} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="view">{LEVEL_LABELS.view}</SelectItem>
          <SelectItem value="edit">{LEVEL_LABELS.edit}</SelectItem>
        </SelectContent>
      </Select>
      <p id={`${id}-help`} className="m-0 text-xs text-muted-foreground">
        {covers}
      </p>
    </div>
  );
}

/** The quiet "More options" line (call 41b) and what it opens. */
export function MoreOptions({
  open,
  onOpen,
  children,
  disabled,
}: {
  open: boolean;
  onOpen: (open: boolean) => void;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        disabled={disabled}
        onClick={() => onOpen(!open)}
        className="flex items-center gap-1 self-start rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      >
        More options
        <ChevronDown
          aria-hidden
          className={cn("size-icon-xs transition-transform", open && "rotate-180")}
        />
      </button>
      {open ? (
        <div id={id} className="flex flex-col gap-4">
          {children}
        </div>
      ) : null}
    </div>
  );
}

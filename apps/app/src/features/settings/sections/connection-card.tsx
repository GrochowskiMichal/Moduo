import type { AgentPolicy } from "@contracts/vocabularies";
import { Plus, Unplug, X } from "lucide-react";
import { type ReactNode, useId } from "react";

import { Button } from "../../../components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../../components/ui/dropdown-menu";
import { IconButton } from "../../../components/ui/icon-button";
import { Label } from "../../../components/ui/label";
import { Switch } from "../../../components/ui/switch";
import type { MyConnection, MyConnectionWorkspace } from "../../../lib/runtime";
import type { WorkspaceSummary } from "../../workspaces/types";
import { WorkspaceMark } from "../../workspaces/ui/workspace-mark";
import {
  grantsAnyAccess,
  keyCeilings,
  type KeyLifecycle,
  keyLifecycle,
  type McpKeyScopes,
  toKeyScopes,
} from "../api-keys";
import {
  ADD_WORKSPACE_LABEL,
  type AddableWorkspace,
  type AgentLevel,
  appInitial,
  levelScopes,
  type PickableLevel,
  policyLine,
} from "../connected-apps";
import { isCheckedApp, returnsTo, UNCHECKED_APP_NOTE } from "../oauth-consent";
import { AgentLevelMenu, type LevelOption } from "./agent-level-menu";
import { KeyScopeFields } from "./key-scope-fields";

// One connection's card in Settings → Connected apps (AO-12): the app, the
// workspaces it reaches with a level each, adding one, and its private
// channels. The section (connected-apps.tsx) owns the state and the calls.

export const NO_MODULE_LINE = "Give it access to at least one module.";

/** The levels a workspace offers under its owner's policy. */
function levelOptions(policy: AgentPolicy): LevelOption[] {
  return [
    { value: "edit", disabled: policy !== "allowed" },
    { value: "view", disabled: policy === "off" },
    { value: "custom", disabled: policy === "off" },
  ];
}

/** A workspace's mark from the switcher's list, or its initial when it isn't there. */
function Mark({ name, ws }: { name: string; ws: WorkspaceSummary | undefined }) {
  return (
    <WorkspaceMark
      name={name}
      icon={ws?.icon ?? null}
      logoUrl={ws?.logoUrl ?? null}
      className="size-6"
    />
  );
}

/** A workspace's row: mark, name with the owner's line, then whatever acts on it. */
function WorkspaceRow({
  name,
  ws,
  line,
  children,
}: {
  name: string;
  ws: WorkspaceSummary | undefined;
  line: string | null;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-12 items-center gap-2.5 py-1.5 pr-2 pl-3">
      <Mark name={name} ws={ws} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm text-foreground">{name}</span>
        {line ? <span className="truncate text-xs text-subtle-foreground">{line}</span> : null}
      </span>
      {children}
    </div>
  );
}

/** The per-module rows under Custom, with Cancel and a save button. */
function CustomRows({
  label,
  value,
  stored,
  caps,
  busy,
  saveLabel,
  onChange,
  onCancel,
  onSave,
}: {
  label: string;
  value: McpKeyScopes;
  stored: McpKeyScopes;
  caps: McpKeyScopes;
  busy: boolean;
  saveLabel: string;
  onChange: (next: McpKeyScopes) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const ceilings = keyCeilings({ stored, isMine: true, ownerName: "you", myCaps: caps });
  const ok = grantsAnyAccess(value);
  return (
    <div className="flex flex-col gap-3 border-t border-border bg-muted/30 px-3 py-3">
      <KeyScopeFields
        aria-label={label}
        value={value}
        onChange={onChange}
        ceilings={ceilings}
        disabled={busy}
      />
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {ok
            ? "Applies right away. The app picks up new tools when it reloads them."
            : NO_MODULE_LINE}
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onSave}
            disabled={busy || !ok}
          >
            {busy ? "Saving…" : saveLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

export type Editing = { connectionId: string; workspaceId: string; draft: McpKeyScopes };
export type Adding = {
  connectionId: string;
  workspaceId: string;
  level: PickableLevel;
  draft: McpKeyScopes;
};

/** What every part of a card reads from the section. */
export type CardEnv = {
  byId: ReadonlyMap<string, WorkspaceSummary>;
  policyOf: (workspaceId: string) => AgentPolicy;
  capsOf: (workspaceId: string) => McpKeyScopes;
  canManageIn: (workspaceId: string) => boolean;
  /** The level a reached workspace reads as, within my own access there. */
  levelOf: (ws: MyConnectionWorkspace) => AgentLevel;
  /** The change running now (`connection:workspace`), if any. */
  busy: string | null;
};

const expiryTone = (life: KeyLifecycle) =>
  life.status === "expired"
    ? "text-destructive"
    : life.status === "expiring"
      ? "text-warning"
      : "text-muted-foreground";

function ConnectionHeader({
  conn,
  life,
  disabled,
  onDisconnect,
}: {
  conn: MyConnection;
  life: KeyLifecycle;
  disabled: boolean;
  onDisconnect: () => void;
}) {
  const place = returnsTo(conn.clientScheme, conn.clientDomain);
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-2.5">
        <span
          aria-hidden
          className="grid size-6 shrink-0 place-items-center rounded-sm bg-muted text-xs font-semibold text-foreground"
        >
          {appInitial(conn.name)}
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="truncate text-sm text-foreground">{conn.name}</p>
          {place ? <p className="truncate text-xs text-muted-foreground">{place}</p> : null}
          {isCheckedApp(conn.clientScheme, conn.clientDomain) ? null : (
            <p className="text-xs text-muted-foreground">{UNCHECKED_APP_NOTE}</p>
          )}
          {life.expiryLine ? (
            <p className={`text-xs ${expiryTone(life)}`}>
              {life.expiryLine}
              {life.status === "expired" ? ". Connect it again from the app to change it." : ""}
            </p>
          ) : null}
        </div>
      </div>
      <IconButton
        icon={Unplug}
        label={`Disconnect ${conn.name}`}
        tooltip="Disconnect"
        onClick={onDisconnect}
        disabled={disabled}
        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
      />
    </div>
  );
}

/** A workspace the connection reaches: its level, Remove, and Custom's rows when open. */
function ReachedWorkspace({
  conn,
  ws,
  env,
  expired,
  editing,
  onLevel,
  onEditDraft,
  onEditCancel,
  onEditSave,
  onRemove,
}: {
  conn: MyConnection;
  ws: MyConnectionWorkspace;
  env: CardEnv;
  expired: boolean;
  editing: Editing | null;
  onLevel: (level: PickableLevel) => void;
  onEditDraft: (draft: McpKeyScopes) => void;
  onEditCancel: () => void;
  onEditSave: () => void;
  onRemove: () => void;
}) {
  const policy = env.policyOf(ws.workspaceId);
  const manage = env.canManageIn(ws.workspaceId);
  const open = editing?.workspaceId === ws.workspaceId ? editing : null;
  const anyBusy = env.busy !== null;
  return (
    <div role="listitem" className="flex flex-col">
      <WorkspaceRow
        name={ws.workspaceName}
        ws={env.byId.get(ws.workspaceId)}
        line={policyLine(policy) ?? (manage ? null : "Your role doesn't include API keys here")}
      >
        <AgentLevelMenu
          value={open ? "custom" : env.levelOf(ws)}
          options={levelOptions(policy)}
          onChange={onLevel}
          label={`${conn.name}'s level in ${ws.workspaceName}`}
          disabled={expired || !manage || anyBusy}
        />
        <IconButton
          icon={X}
          label={`Remove ${ws.workspaceName} from ${conn.name}`}
          tooltip="Remove"
          onClick={onRemove}
          disabled={anyBusy}
        />
      </WorkspaceRow>
      {open ? (
        <CustomRows
          label={`${conn.name}'s access in ${ws.workspaceName}`}
          value={open.draft}
          stored={toKeyScopes(ws.scopes)}
          caps={env.capsOf(ws.workspaceId)}
          busy={env.busy === `${conn.connectionId}:${ws.workspaceId}`}
          saveLabel="Save"
          onChange={onEditDraft}
          onCancel={onEditCancel}
          onSave={onEditSave}
        />
      ) : null}
    </div>
  );
}

/** The workspace being added: it asks its level first (Can edit, or Can view under View only). */
function AddingWorkspace({
  conn,
  adding,
  env,
  onChange,
  onCancel,
  onSave,
}: {
  conn: MyConnection;
  adding: Adding;
  env: CardEnv;
  onChange: (next: Adding) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const ws = env.byId.get(adding.workspaceId);
  const name = ws?.name ?? "the new workspace";
  const saving = env.busy === `${conn.connectionId}:${adding.workspaceId}`;
  const custom = adding.level === "custom";
  const pick = (level: PickableLevel) =>
    onChange({
      ...adding,
      level,
      draft: level === "custom" ? adding.draft : levelScopes(level, env.capsOf(adding.workspaceId)),
    });
  return (
    <div role="listitem" className="flex flex-col">
      <WorkspaceRow
        name={ws?.name ?? "A workspace"}
        ws={ws}
        line={
          policyLine(env.policyOf(adding.workspaceId)) ??
          (grantsAnyAccess(env.capsOf(adding.workspaceId))
            ? null
            : "You don't have access to any module here")
        }
      >
        <AgentLevelMenu
          value={adding.level}
          options={levelOptions(env.policyOf(adding.workspaceId))}
          onChange={pick}
          label={`${conn.name}'s level in ${name}`}
          disabled={env.busy !== null}
        />
        {custom ? null : (
          <>
            <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onSave}
              disabled={env.busy !== null || !grantsAnyAccess(adding.draft)}
            >
              {saving ? "Adding…" : "Add"}
            </Button>
          </>
        )}
      </WorkspaceRow>
      {custom ? (
        <CustomRows
          label={`${conn.name}'s access in ${name}`}
          value={adding.draft}
          stored={toKeyScopes({})}
          caps={env.capsOf(adding.workspaceId)}
          busy={saving}
          saveLabel="Add"
          onChange={(draft) => onChange({ ...adding, draft })}
          onCancel={onCancel}
          onSave={onSave}
        />
      ) : null}
    </div>
  );
}

/** "Add a workspace": my other workspaces, the ones an owner closed listed with K5's words. */
function AddWorkspaceMenu({
  addable,
  disabled,
  onPick,
}: {
  addable: readonly AddableWorkspace[];
  disabled: boolean;
  onPick: (ws: AddableWorkspace) => void;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <Button type="button" variant="ghost" size="sm" className="self-start">
          <Plus aria-hidden />
          {ADD_WORKSPACE_LABEL}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {addable.map((ws) => {
          const hint = ws.blocked ?? (ws.viewOnly ? policyLine("view_only") : null);
          return (
            <DropdownMenuItem
              key={ws.id}
              disabled={ws.blocked !== null}
              onSelect={() => onPick(ws)}
              className="flex flex-col items-start gap-0"
            >
              <span>{ws.name}</span>
              {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The connection's private-channel switch (the connection's, set through any of its rows). */
function PrivateChannels({
  on,
  disabled,
  onChange,
}: {
  on: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 border-t border-border pt-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <Label htmlFor={id} className="text-sm text-foreground">
          Include private channels I&apos;m in
        </Label>
        <span id={`${id}-hint`} className="text-xs text-muted-foreground">
          Off: it reads public channels only. Direct messages stay out of reach of every app.
        </span>
      </div>
      <Switch
        id={id}
        aria-describedby={`${id}-hint`}
        checked={on}
        disabled={disabled}
        onCheckedChange={(next) => onChange(next === true)}
      />
    </div>
  );
}

export function ConnectionCard({
  conn,
  env,
  addable,
  editing,
  adding,
  onLevel,
  onEditDraft,
  onEditCancel,
  onEditSave,
  onRemove,
  onStartAdding,
  onAddingChange,
  onAddCancel,
  onAddSave,
  onDisconnect,
  onPrivateChat,
}: {
  conn: MyConnection;
  env: CardEnv;
  /** My workspaces it doesn't reach yet. */
  addable: readonly AddableWorkspace[];
  editing: Editing | null;
  adding: Adding | null;
  onLevel: (ws: MyConnectionWorkspace, level: PickableLevel) => void;
  onEditDraft: (draft: McpKeyScopes) => void;
  onEditCancel: () => void;
  onEditSave: () => void;
  onRemove: (ws: MyConnectionWorkspace) => void;
  onStartAdding: (ws: AddableWorkspace) => void;
  onAddingChange: (next: Adding) => void;
  onAddCancel: () => void;
  onAddSave: () => void;
  onDisconnect: () => void;
  onPrivateChat: (on: boolean) => void;
}) {
  const life = keyLifecycle({
    createdAt: conn.createdAt,
    lastUsedAt: conn.lastUsedAt,
    expiresAt: conn.expiresAt,
    oauthClientId: conn.clientId,
  });
  const expired = life.status === "expired";
  const anyBusy = env.busy !== null;
  const readsChat = conn.workspaces.some((w) => toKeyScopes(w.scopes).chat !== "none");

  return (
    <li
      aria-label={conn.name}
      className="flex flex-col gap-3 rounded-md border border-border bg-muted/30 px-3 py-3"
    >
      <ConnectionHeader conn={conn} life={life} disabled={anyBusy} onDisconnect={onDisconnect} />
      <div
        role="list"
        aria-label={`Workspaces ${conn.name} can use`}
        className="flex flex-col divide-y divide-border overflow-hidden rounded-md border border-border bg-card"
      >
        {conn.workspaces.map((ws) => (
          <ReachedWorkspace
            key={ws.keyId}
            conn={conn}
            ws={ws}
            env={env}
            expired={expired}
            editing={editing}
            onLevel={(level) => onLevel(ws, level)}
            onEditDraft={onEditDraft}
            onEditCancel={onEditCancel}
            onEditSave={onEditSave}
            onRemove={() => onRemove(ws)}
          />
        ))}
        {adding ? (
          <AddingWorkspace
            conn={conn}
            adding={adding}
            env={env}
            onChange={onAddingChange}
            onCancel={onAddCancel}
            onSave={onAddSave}
          />
        ) : null}
      </div>
      {!expired && addable.length > 0 ? (
        <AddWorkspaceMenu addable={addable} disabled={anyBusy} onPick={onStartAdding} />
      ) : null}
      {readsChat || conn.includePrivateChat ? (
        <PrivateChannels
          on={conn.includePrivateChat}
          // Set through a workspace where I manage keys; none means I can't.
          disabled={
            anyBusy || expired || !conn.workspaces.some((w) => env.canManageIn(w.workspaceId))
          }
          onChange={onPrivateChat}
        />
      ) : null}
    </li>
  );
}

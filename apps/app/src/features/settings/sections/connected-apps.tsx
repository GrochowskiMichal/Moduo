import type { AgentPolicy } from "@contracts/vocabularies";
import { Plus, Unplug, X } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "../../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../../components/ui/dropdown-menu";
import { Eyebrow } from "../../../components/ui/eyebrow";
import { IconButton } from "../../../components/ui/icon-button";
import { Label } from "../../../components/ui/label";
import { Switch } from "../../../components/ui/switch";
import type { MyConnection, MyConnectionWorkspace } from "../../../lib/runtime";
import { useAuth } from "../../../providers/auth-provider";
import { useWorkspace } from "../../../providers/workspace-provider";
import type { WorkspaceSummary } from "../../workspaces/types";
import { WorkspaceMark } from "../../workspaces/ui/workspace-mark";
import {
  clampScopes,
  grantsAnyAccess,
  keyCeilings,
  keyLifecycle,
  type McpKeyScopes,
  scopesPayload,
  toKeyScopes,
} from "../api-keys";
import {
  ADD_WORKSPACE_LABEL,
  type AddableWorkspace,
  addableWorkspaces,
  appInitial,
  CONNECTED_APPS_EMPTY,
  CONNECTED_APPS_LABEL,
  connectionLevel,
  disconnectAllCopy,
  levelScopes,
  type PickableLevel,
  policyLine,
  removedLine,
  workspaceCaps,
} from "../connected-apps";
import { canManageKeys, isCheckedApp, returnsTo, UNCHECKED_APP_NOTE } from "../oauth-consent";
import { AgentLevelMenu, type LevelOption } from "./agent-level-menu";
import { KeyScopeFields } from "./key-scope-fields";

const NO_MODULE_LINE = "Give it access to at least one module.";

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
          {ok ? "Applies right away. The app picks up new tools when it reloads them." : NO_MODULE_LINE}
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

type Editing = { connectionId: string; workspaceId: string; draft: McpKeyScopes };
type Adding = {
  connectionId: string;
  workspaceId: string;
  level: PickableLevel;
  draft: McpKeyScopes;
};

/**
 * Settings → Connected apps (AO-12, AC24): my own app connections, each with
 * the workspaces it reaches and its level in each. I can add one of my
 * workspaces to a connection, change a level (Can edit, Can view, Custom),
 * take a workspace off, or disconnect the app everywhere. Levels never go
 * past what I can do in that workspace or what its owner allows (AO-S5);
 * the server checks both again.
 */
export function ConnectedApps() {
  const { runtime } = useAuth();
  const { workspaces } = useWorkspace();
  const access = runtime?.agentAccess;

  // undefined: loading; null: this server has no connections by workspace yet.
  const [connections, setConnections] = useState<MyConnection[] | null | undefined>(undefined);
  const [loadFailed, setLoadFailed] = useState(false);
  const [policies, setPolicies] = useState<Record<string, AgentPolicy>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [adding, setAdding] = useState<Adding | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<MyConnection | null>(null);
  const live = useRef(true);
  const busyRef = useRef(false);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const byId = useMemo(() => new Map(workspaces.map((ws) => [ws.id, ws])), [workspaces]);
  const workspaceKey = workspaces.map((ws) => ws.id).join(",");

  const load = useCallback(async () => {
    if (!access) return;
    try {
      const list = await access.myConnections();
      if (!live.current) return;
      setConnections(list);
      setLoadFailed(false);
    } catch {
      if (live.current) setLoadFailed(true);
    }
  }, [access]);

  useEffect(() => {
    void load();
  }, [load]);

  // Each of my workspaces' policy, for K5's lines and the levels it allows.
  useEffect(() => {
    if (!access) return;
    const ids = workspaceKey ? workspaceKey.split(",") : [];
    access
      .workspacePolicies(ids)
      .then((next) => live.current && setPolicies(next))
      .catch(() => {});
  }, [access, workspaceKey]);

  const policyOf = (workspaceId: string): AgentPolicy => policies[workspaceId] ?? "allowed";
  const actorOf = (workspaceId: string) => {
    const ws = byId.get(workspaceId);
    return ws ? { role: ws.role, perms: ws.perms } : null;
  };
  const capsOf = (workspaceId: string) =>
    workspaceCaps(actorOf(workspaceId), policyOf(workspaceId));
  const canManageIn = (workspaceId: string) => {
    const actor = actorOf(workspaceId);
    return actor ? canManageKeys(actor) : false;
  };

  /** Run one change at a time; a second click while one runs does nothing. */
  const run = async (tag: string, work: () => Promise<void>, failure: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(tag);
    try {
      await work();
    } catch (err) {
      if (live.current) toast.error(err instanceof Error ? err.message : failure);
    } finally {
      busyRef.current = false;
      if (live.current) setBusy(null);
    }
  };

  const save = (conn: MyConnection, workspaceId: string, scopes: McpKeyScopes, added: boolean) =>
    run(
      `${conn.connectionId}:${workspaceId}`,
      async () => {
        if (!access) return;
        await access.setConnectionWorkspace({
          connectionId: conn.connectionId,
          workspaceId,
          scopes: scopesPayload(scopes),
        });
        if (!live.current) return;
        const name = byId.get(workspaceId)?.name ?? "that workspace";
        toast.success(added ? `${conn.name} can use ${name} now.` : `Access updated for ${conn.name}.`);
        setEditing(null);
        if (added) setAdding(null);
        await load();
      },
      added ? "Couldn't add the workspace." : "Couldn't change its access.",
    );

  const changeLevel = (conn: MyConnection, ws: MyConnectionWorkspace, level: PickableLevel) => {
    const caps = capsOf(ws.workspaceId);
    if (level === "custom") {
      setEditing({
        connectionId: conn.connectionId,
        workspaceId: ws.workspaceId,
        draft: clampScopes(toKeyScopes(ws.scopes), caps),
      });
      return;
    }
    const next = levelScopes(level, caps);
    if (!grantsAnyAccess(next)) {
      toast.error(NO_MODULE_LINE);
      return;
    }
    setEditing(null);
    void save(conn, ws.workspaceId, next, false);
  };

  const removeWorkspace = (conn: MyConnection, ws: MyConnectionWorkspace) => {
    // The last workspace ends the connection: that asks first, as Disconnect does.
    if (conn.workspaces.length <= 1) {
      setDisconnectTarget(conn);
      return;
    }
    void run(
      `${conn.connectionId}:${ws.workspaceId}`,
      async () => {
        if (!access) return;
        const { remaining } = await access.removeConnectionWorkspace({
          connectionId: conn.connectionId,
          workspaceId: ws.workspaceId,
          clientId: conn.clientId,
        });
        if (!live.current) return;
        toast.success(removedLine(conn.name, ws.workspaceName, remaining));
        await load();
      },
      "Couldn't remove the workspace.",
    );
  };

  const disconnect = (conn: MyConnection) =>
    run(
      conn.connectionId,
      async () => {
        if (!access) return;
        await access.disconnect({ connectionId: conn.connectionId, clientId: conn.clientId });
        if (!live.current) return;
        setConnections((prev) => prev?.filter((c) => c.connectionId !== conn.connectionId) ?? prev);
        toast.success(`${conn.name} is disconnected.`);
      },
      "Couldn't disconnect it.",
    );

  const setPrivateChat = (conn: MyConnection, on: boolean) =>
    run(
      `${conn.connectionId}:private`,
      async () => {
        const first = conn.workspaces[0];
        if (!runtime || !first) return;
        // A connection's private-channel setting is the connection's (AO-S4): any of its rows sets it.
        const next = await runtime.workspace.setApiKeyPrivateChat(first.keyId, on);
        if (!live.current) return;
        setConnections(
          (prev) =>
            prev?.map((c) =>
              c.connectionId === conn.connectionId ? { ...c, includePrivateChat: next } : c,
            ) ?? prev,
        );
      },
      "Couldn't change it.",
    );

  const startAdding = (conn: MyConnection, ws: AddableWorkspace) => {
    const level: PickableLevel = ws.viewOnly ? "view" : "edit";
    setEditing(null);
    setAdding({
      connectionId: conn.connectionId,
      workspaceId: ws.id,
      level,
      draft: levelScopes(level === "view" ? "view" : "edit", capsOf(ws.id)),
    });
  };

  const disconnectCopy = disconnectAllCopy(disconnectTarget?.name ?? "");

  return (
    <div className="flex flex-col gap-2" data-settings-sub="connected-apps">
      <Eyebrow className="px-1">{CONNECTED_APPS_LABEL}</Eyebrow>
      <section
        aria-label={CONNECTED_APPS_LABEL}
        className="flex flex-col gap-4 rounded-lg border border-border bg-card px-6 py-5"
      >
        <p className="text-xs text-muted-foreground">
          The apps you&apos;ve connected, in every workspace. Each one never gets more than you can
          do there.
        </p>
        {loadFailed ? (
          <div className="flex items-center gap-2">
            <p className="text-xs text-muted-foreground" role="alert">
              Couldn&apos;t load your connected apps.
            </p>
            <Button type="button" variant="ghost" size="sm" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        ) : connections === undefined ? (
          <p className="text-xs text-muted-foreground">Loading…</p>
        ) : connections === null ? (
          <p className="text-xs text-muted-foreground">
            Connected apps by workspace aren&apos;t available on this server yet. They show under
            each workspace&apos;s keys below.
          </p>
        ) : connections.length === 0 ? (
          <p className="text-xs text-muted-foreground">{CONNECTED_APPS_EMPTY}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {connections.map((conn) => (
              <ConnectionCard
                key={conn.connectionId}
                conn={conn}
                byId={byId}
                workspaces={workspaces}
                policies={policies}
                policyOf={policyOf}
                capsOf={capsOf}
                canManageIn={canManageIn}
                busy={busy}
                editing={editing?.connectionId === conn.connectionId ? editing : null}
                adding={adding?.connectionId === conn.connectionId ? adding : null}
                onLevel={(ws, level) => changeLevel(conn, ws, level)}
                onEditDraft={(draft) => setEditing((prev) => (prev ? { ...prev, draft } : prev))}
                onEditCancel={() => setEditing(null)}
                onEditSave={() => editing && void save(conn, editing.workspaceId, editing.draft, false)}
                onRemove={(ws) => removeWorkspace(conn, ws)}
                onStartAdding={(ws) => startAdding(conn, ws)}
                onAddingChange={(next) => setAdding(next)}
                onAddCancel={() => setAdding(null)}
                onAddSave={() => adding && void save(conn, adding.workspaceId, adding.draft, true)}
                onDisconnect={() => setDisconnectTarget(conn)}
                onPrivateChat={(on) => void setPrivateChat(conn, on)}
              />
            ))}
          </ul>
        )}
      </section>

      <Dialog
        open={disconnectTarget !== null}
        onOpenChange={(open) => !open && setDisconnectTarget(null)}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{disconnectCopy.title}</DialogTitle>
            <DialogDescription>{disconnectCopy.body}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setDisconnectTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                const target = disconnectTarget;
                setDisconnectTarget(null);
                if (target) void disconnect(target);
              }}
            >
              Disconnect
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ConnectionCard({
  conn,
  byId,
  workspaces,
  policies,
  policyOf,
  capsOf,
  canManageIn,
  busy,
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
  byId: ReadonlyMap<string, WorkspaceSummary>;
  workspaces: readonly WorkspaceSummary[];
  policies: Readonly<Record<string, AgentPolicy>>;
  policyOf: (workspaceId: string) => AgentPolicy;
  capsOf: (workspaceId: string) => McpKeyScopes;
  canManageIn: (workspaceId: string) => boolean;
  busy: string | null;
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
  const privateId = useId();
  const life = keyLifecycle({
    createdAt: conn.createdAt,
    lastUsedAt: conn.lastUsedAt,
    expiresAt: conn.expiresAt,
    oauthClientId: conn.clientId,
  });
  const expired = life.status === "expired";
  const place = returnsTo(conn.clientScheme, conn.clientDomain);
  const reached = new Set(conn.workspaces.map((w) => w.workspaceId));
  const addable = addableWorkspaces(reached, workspaces, policies);
  const anyBusy = busy !== null;
  const readsChat = conn.workspaces.some((w) => toKeyScopes(w.scopes).chat !== "none");
  const addingWs = adding ? byId.get(adding.workspaceId) : undefined;

  return (
    <li
      aria-label={conn.name}
      className="flex flex-col gap-3 rounded-md border border-border bg-muted/30 px-3 py-3"
    >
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
              <p
                className={`text-xs ${
                  expired
                    ? "text-destructive"
                    : life.status === "expiring"
                      ? "text-warning"
                      : "text-muted-foreground"
                }`}
              >
                {life.expiryLine}
                {expired ? ". Connect it again from the app to change it." : ""}
              </p>
            ) : null}
          </div>
        </div>
        <IconButton
          icon={Unplug}
          label={`Disconnect ${conn.name}`}
          tooltip="Disconnect"
          onClick={onDisconnect}
          disabled={anyBusy}
          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
        />
      </div>

      <div
        role="list"
        aria-label={`Workspaces ${conn.name} can use`}
        className="flex flex-col divide-y divide-border overflow-hidden rounded-md border border-border bg-card"
      >
        {conn.workspaces.map((ws) => {
          const policy = policyOf(ws.workspaceId);
          const tag = `${conn.connectionId}:${ws.workspaceId}`;
          const manage = canManageIn(ws.workspaceId);
          const open = editing?.workspaceId === ws.workspaceId;
          return (
            <div role="listitem" key={ws.keyId} className="flex flex-col">
              <WorkspaceRow
                name={ws.workspaceName}
                ws={byId.get(ws.workspaceId)}
                line={
                  policyLine(policy) ??
                  (manage ? null : "Your role doesn't include API keys here")
                }
              >
                <AgentLevelMenu
                  value={open ? "custom" : connectionLevel(ws.scopes)}
                  options={levelOptions(policy)}
                  onChange={(level) => onLevel(ws, level)}
                  label={`${conn.name}'s level in ${ws.workspaceName}`}
                  disabled={expired || !manage || anyBusy}
                />
                <IconButton
                  icon={X}
                  label={`Remove ${ws.workspaceName} from ${conn.name}`}
                  tooltip="Remove"
                  onClick={() => onRemove(ws)}
                  disabled={anyBusy}
                />
              </WorkspaceRow>
              {open && editing ? (
                <CustomRows
                  label={`${conn.name}'s access in ${ws.workspaceName}`}
                  value={editing.draft}
                  stored={toKeyScopes(ws.scopes)}
                  caps={capsOf(ws.workspaceId)}
                  busy={busy === tag}
                  saveLabel="Save"
                  onChange={onEditDraft}
                  onCancel={onEditCancel}
                  onSave={onEditSave}
                />
              ) : null}
            </div>
          );
        })}

        {adding ? (
          <div role="listitem" className="flex flex-col">
            <WorkspaceRow
              name={addingWs?.name ?? "A workspace"}
              ws={addingWs}
              line={policyLine(policyOf(adding.workspaceId))}
            >
              <AgentLevelMenu
                value={adding.level}
                options={levelOptions(policyOf(adding.workspaceId))}
                onChange={(level) =>
                  onAddingChange({
                    ...adding,
                    level,
                    draft:
                      level === "custom"
                        ? adding.draft
                        : levelScopes(level, capsOf(adding.workspaceId)),
                  })
                }
                label={`${conn.name}'s level in ${addingWs?.name ?? "the new workspace"}`}
                disabled={anyBusy}
              />
              {adding.level === "custom" ? null : (
                <>
                  <Button type="button" variant="ghost" size="sm" onClick={onAddCancel}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={onAddSave}
                    disabled={anyBusy || !grantsAnyAccess(adding.draft)}
                  >
                    {busy === `${conn.connectionId}:${adding.workspaceId}` ? "Adding…" : "Add"}
                  </Button>
                </>
              )}
            </WorkspaceRow>
            {adding.level === "custom" ? (
              <CustomRows
                label={`${conn.name}'s access in ${addingWs?.name ?? "the new workspace"}`}
                value={adding.draft}
                stored={toKeyScopes({})}
                caps={capsOf(adding.workspaceId)}
                busy={busy === `${conn.connectionId}:${adding.workspaceId}`}
                saveLabel="Add"
                onChange={(draft) => onAddingChange({ ...adding, draft })}
                onCancel={onAddCancel}
                onSave={onAddSave}
              />
            ) : null}
          </div>
        ) : null}
      </div>

      {!expired && addable.length > 0 ? (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild disabled={anyBusy}>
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
                  onSelect={() => onStartAdding(ws)}
                  className="flex flex-col items-start gap-0"
                >
                  <span>{ws.name}</span>
                  {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}

      {readsChat || conn.includePrivateChat ? (
        <div className="flex items-center justify-between gap-4 border-t border-border pt-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <Label htmlFor={privateId} className="text-sm text-foreground">
              Include private channels I&apos;m in
            </Label>
            <span id={`${privateId}-hint`} className="text-xs text-muted-foreground">
              Off: it reads public channels only. Direct messages stay out of reach of every app.
            </span>
          </div>
          <Switch
            id={privateId}
            aria-describedby={`${privateId}-hint`}
            checked={conn.includePrivateChat}
            disabled={anyBusy || expired}
            onCheckedChange={(on) => onPrivateChat(on === true)}
          />
        </div>
      ) : null}
    </li>
  );
}

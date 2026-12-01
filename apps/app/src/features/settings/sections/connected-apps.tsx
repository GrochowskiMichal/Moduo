import type { AgentPolicy } from "@contracts/vocabularies";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { Eyebrow } from "../../../components/ui/eyebrow";
import { useReturnFocus } from "../../../hooks/use-return-focus";
import type { MyConnection, MyConnectionWorkspace } from "../../../lib/runtime";
import { useAuth } from "../../../providers/auth-provider";
import { useWorkspace } from "../../../providers/workspace-provider";
import {
  clampScopes,
  grantsAnyAccess,
  keyScopeCaps,
  type McpKeyScopes,
  scopesPayload,
  toKeyScopes,
} from "../api-keys";
import {
  type AddableWorkspace,
  addableWorkspaces,
  CONNECTED_APPS_EMPTY,
  CONNECTED_APPS_LABEL,
  disconnectAllCopy,
  levelScopes,
  levelWithin,
  type PickableLevel,
  removedLine,
  workspaceCaps,
} from "../connected-apps";
import { canManageKeys } from "../oauth-consent";
import {
  type Adding,
  type CardEnv,
  ConnectionCard,
  type Editing,
  NO_MODULE_LINE,
} from "./connection-card";

/**
 * Settings → Connected apps (AO-12, AC24): my own app connections, each with
 * the workspaces it reaches and its level in each. I can add one of my
 * workspaces to a connection, change a level (Can edit, Can view, Custom),
 * take a workspace off, or disconnect the app everywhere. Levels never go
 * past what I can do in that workspace or what its owner allows (AO-S5);
 * the server checks both again.
 */
export function ConnectedApps({
  refreshToken = 0,
  onChanged,
}: {
  /** Bumped by the key list below when it ends a connection, so this reads again. */
  refreshToken?: number;
  /** Told after every change here, so the key list below can read again. */
  onChanged?: () => void;
} = {}) {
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

  // Only the latest read may land: a slow one never overwrites a newer answer.
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    if (!access) return;
    const seq = ++loadSeq.current;
    try {
      const list = await access.myConnections();
      if (!live.current || seq !== loadSeq.current) return;
      setConnections(list);
      setLoadFailed(false);
    } catch {
      if (live.current && seq === loadSeq.current) setLoadFailed(true);
    }
  }, [access]);

  // refreshToken is listed on purpose: a bump is the reason to read again.
  useEffect(() => {
    void load();
  }, [load, refreshToken]);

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
  /** `work` answers false when it changed nothing (so the key list isn't told). */
  const run = async (tag: string, work: () => Promise<boolean | void>, failure: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(tag);
    try {
      const changed = await work();
      if (changed !== false && live.current) onChanged?.();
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
        if (!access) return false;
        await access.setConnectionWorkspace({
          connectionId: conn.connectionId,
          workspaceId,
          scopes: scopesPayload(scopes),
        });
        if (!live.current) return;
        const name = byId.get(workspaceId)?.name ?? "that workspace";
        toast.success(
          added ? `${conn.name} can use ${name} now.` : `Access updated for ${conn.name}.`,
        );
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
        // From my own access, not the owner's cap: Save replaces the whole map, so
        // a View only workspace keeps the Edit levels it holds for when it's allowed.
        draft: clampScopes(toKeyScopes(ws.scopes), keyScopeCaps(actorOf(ws.workspaceId))),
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
        if (!access) return false;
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
        if (!access) return false;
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
        // The connection's setting (AO-S4), set through a row in a workspace
        // where I manage keys: the call refuses the others.
        const row = conn.workspaces.find((w) => canManageIn(w.workspaceId));
        if (!runtime || !row) return false;
        await runtime.workspace.setApiKeyPrivateChat(row.keyId, on);
        if (!live.current) return;
        if (on && conn.workspaces.some((w) => !canManageIn(w.workspaceId))) {
          // On reaches only my key-managing workspaces, and the switch reads "every one".
          toast.success(`${conn.name} reads private channels only where you manage keys.`);
        }
        // On reaches only the workspaces where I manage keys: read what each holds.
        await load();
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

  // Read against my own access there (the owner's policy shows as its own line).
  const levelOf = (ws: MyConnectionWorkspace) =>
    levelWithin(ws.scopes, keyScopeCaps(actorOf(ws.workspaceId)), policyOf(ws.workspaceId));
  const env: CardEnv = { byId, policyOf, capsOf, canManageIn, levelOf, busy };
  const returnFocus = useReturnFocus(disconnectTarget !== null);
  const disconnectCopy = disconnectAllCopy(disconnectTarget?.name ?? "");

  return (
    <div className="flex flex-col gap-2" data-settings-sub="connected-apps">
      <Eyebrow className="px-1">Connected apps</Eyebrow>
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
                env={env}
                addable={addableWorkspaces(
                  new Set(conn.workspaces.map((w) => w.workspaceId)),
                  workspaces,
                  policies,
                )}
                editing={editing?.connectionId === conn.connectionId ? editing : null}
                adding={adding?.connectionId === conn.connectionId ? adding : null}
                onLevel={(ws, level) => changeLevel(conn, ws, level)}
                onEditDraft={(draft) => setEditing((prev) => (prev ? { ...prev, draft } : prev))}
                onEditCancel={() => setEditing(null)}
                onEditSave={() =>
                  editing && void save(conn, editing.workspaceId, editing.draft, false)
                }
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
        <DialogContent className="max-w-sm" onCloseAutoFocus={returnFocus}>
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

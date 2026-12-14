import type { AgentPolicy } from "@contracts/vocabularies";
import { useCallback, useEffect, useId, useRef, useState } from "react";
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
import { RadioGroup, RadioGroupTile } from "../../../components/ui/radio-group";
import { useReturnFocus } from "../../../hooks/use-return-focus";
import type { WorkspaceAgentConnection } from "../../../lib/runtime";
import { useAuth } from "../../../providers/auth-provider";
import { useWorkspace } from "../../../providers/workspace-provider";
import { grantsAnyAccess, keyScopeCaps, sameScopes, scopesPayload, toKeyScopes } from "../api-keys";
import {
  AGENT_POLICY_TILES,
  AGENTS_PAUSE_NOTE,
  AGENTS_TITLE,
  agentsLead,
  appInitial,
  canControlAgents,
  CONNECTED_NOW_EMPTY,
  CONNECTED_NOW_LABEL,
  connectedByLine,
  connectionLevel,
  levelScopes,
  lowerScopes,
  type PickableLevel,
  policyCaps,
  policyChangedLine,
  removeFromWorkspaceCopy,
} from "../connected-apps";
import { AgentLevelMenu, type LevelOption } from "./agent-level-menu";

/**
 * K6 (specs/auth-onboarding.md AO-12, call 39a): the owner's Agents section in
 * workspace settings. Owners and admins pick Allowed, View only or Off for the
 * workspace (AO-S5 caps every key and connection here by it, and Off pauses
 * rather than deletes), see every app connected here with who connected it,
 * lower one (only its person can raise it) or remove it from this workspace.
 * Nobody else sees the section; the server refuses them too.
 */
export function AgentsSection() {
  const { selectedWorkspace } = useWorkspace();
  if (!selectedWorkspace || !canControlAgents(selectedWorkspace.role)) return null;
  return <AgentsCard key={selectedWorkspace.id} />;
}

/** Mounted per workspace (keyed), so nothing from another one carries over. */
function AgentsCard() {
  const { runtime, userId } = useAuth();
  const { selectedWorkspace, myPerms, can } = useWorkspace();
  const workspaceId = selectedWorkspace?.id ?? "";
  const workspaceName = selectedWorkspace?.name ?? "this workspace";
  const access = runtime?.agentAccess;
  const titleId = useId();

  // null until the first read lands, so Allowed never flashes before Off.
  const [policy, setPolicy] = useState<AgentPolicy | null>(null);
  const [policyBusy, setPolicyBusy] = useState(false);
  // undefined: loading; null: this server has no connections list yet.
  const [connections, setConnections] = useState<WorkspaceAgentConnection[] | null | undefined>(
    undefined,
  );
  const [loadFailed, setLoadFailed] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<WorkspaceAgentConnection | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (!access || !workspaceId) return;
    try {
      const [policies, list] = await Promise.all([
        access.workspacePolicies([workspaceId]),
        access.workspaceConnections(workspaceId),
      ]);
      if (!live.current) return;
      setPolicy(policies[workspaceId] ?? "allowed");
      setConnections(list);
      setLoadFailed(false);
    } catch {
      if (live.current) setLoadFailed(true);
    }
  }, [access, workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const changePolicy = async (next: AgentPolicy) => {
    if (!access || policyBusy || next === policy) return;
    const before = policy;
    setPolicy(next);
    setPolicyBusy(true);
    try {
      const stored = await access.setWorkspacePolicy(workspaceId, next);
      if (!live.current) return;
      setPolicy(stored);
      toast.success(policyChangedLine(stored));
      // What each connection can do now follows the policy: read it again.
      void load();
    } catch (err) {
      if (!live.current) return;
      setPolicy(before);
      toast.error(err instanceof Error ? err.message : "Couldn't change agents here.");
    } finally {
      if (live.current) setPolicyBusy(false);
    }
  };

  // Lowering goes through the key's own scopes call: any key manager may lower,
  // only the person it acts as may raise (workspace_api_keys__check_scopes).
  const canChangeLevels = can("ws.api_keys");
  const myCaps = policyCaps(
    policy ?? "allowed",
    keyScopeCaps(selectedWorkspace ? { role: selectedWorkspace.role, perms: myPerms } : null),
  );

  const levelOptions = (conn: WorkspaceAgentConnection): LevelOption[] => {
    const current = connectionLevel(conn.scopes);
    const mine = conn.connectedBy.id === userId;
    // Someone else's connection is only lowered. Edit needs agents allowed: under
    // View only it's refused, and under Off my caps are nothing, so it would
    // store nothing and On would bring nothing back.
    const editOff = policy !== "allowed" || (!mine && current !== "edit");
    return [
      { value: "edit", disabled: editOff },
      { value: "view", disabled: current === "none" },
    ];
  };

  const changeLevel = async (conn: WorkspaceAgentConnection, level: PickableLevel) => {
    if (!runtime || busyKey || level === "custom") return;
    const mine = conn.connectedBy.id === userId;
    const next =
      mine && level === "edit" ? levelScopes("edit", myCaps) : lowerScopes(conn.scopes, level);
    // Nothing changes: no call, no toast.
    if (sameScopes(next, toKeyScopes(conn.scopes))) return;
    // Never store a connection down to nothing: that's Remove, and it wouldn't come back.
    if (!grantsAnyAccess(next)) {
      toast.error("It would reach nothing here. Remove it instead.");
      return;
    }
    setBusyKey(conn.keyId);
    try {
      const stored = await runtime.workspace.setApiKeyScopes(conn.keyId, scopesPayload(next));
      if (!live.current) return;
      setConnections(
        (prev) => prev?.map((c) => (c.keyId === conn.keyId ? { ...c, scopes: stored } : c)) ?? prev,
      );
      toast.success(`Access updated for ${conn.name}.`);
      // What it can do now (`effective`) is the server's to say: read it again.
      void load();
    } catch (err) {
      if (live.current) {
        toast.error(err instanceof Error ? err.message : "Couldn't change its access.");
      }
    } finally {
      if (live.current) setBusyKey(null);
    }
  };

  const remove = async (conn: WorkspaceAgentConnection) => {
    if (!access || busyKey) return;
    setBusyKey(conn.keyId);
    try {
      if (conn.connectedBy.id === userId) {
        // My own: through my connection's call, which also withdraws my sign-in
        // for the app when this was its last workspace (AO-S4).
        const own = (await access.myConnections())?.find(
          (c) => c.connectionId === conn.connectionId,
        );
        if (own) {
          await access.removeConnectionWorkspace({
            connectionId: conn.connectionId,
            workspaceId,
            clientId: own.clientId,
          });
        } else {
          await access.removeWorkspaceConnection(workspaceId, conn.keyId);
        }
      } else {
        await access.removeWorkspaceConnection(workspaceId, conn.keyId);
      }
      if (!live.current) return;
      setConnections((prev) => prev?.filter((c) => c.keyId !== conn.keyId) ?? prev);
      toast.success(`${conn.name} can't use ${workspaceName} now.`);
    } catch (err) {
      if (live.current) toast.error(err instanceof Error ? err.message : "Couldn't remove it.");
    } finally {
      if (live.current) setBusyKey(null);
    }
  };

  const returnFocus = useReturnFocus(removeTarget !== null);
  const removeCopy = removeTarget
    ? removeFromWorkspaceCopy(removeTarget.name, removeTarget.connectedBy.name, workspaceName)
    : null;

  return (
    <section
      aria-labelledby={titleId}
      data-settings-sub="agents"
      className="flex flex-col gap-6 rounded-lg border border-border bg-card px-6 py-5"
    >
      <header className="flex flex-col gap-1.5">
        <h3 id={titleId} className="text-xl font-semibold tracking-tight text-foreground">
          {AGENTS_TITLE}
        </h3>
        <p className="text-sm text-muted-foreground">{agentsLead(workspaceName)}</p>
      </header>

      <div className="flex flex-col gap-3">
        {loadFailed ? (
          <div className="flex items-center gap-2">
            <p className="text-xs text-muted-foreground" role="alert">
              Couldn&apos;t load agents for this workspace.
            </p>
            <Button type="button" variant="ghost" size="sm" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        ) : null}
        <RadioGroup
          aria-label={`Agents in ${workspaceName}`}
          value={policy ?? ""}
          onValueChange={(next) => void changePolicy(next as AgentPolicy)}
          className="grid grid-cols-3 auto-rows-fr gap-2"
          // No list means a server without agent policies yet: nothing to set.
          disabled={policy === null || policyBusy || connections === null}
        >
          {AGENT_POLICY_TILES.map((tile) => (
            <RadioGroupTile
              key={tile.value}
              value={tile.value}
              title={tile.title}
              line={tile.line}
              selected={policy === tile.value}
            />
          ))}
        </RadioGroup>

        <ConnectedNow
          connections={connections}
          loadFailed={loadFailed}
          busyKey={busyKey}
          canChangeLevels={canChangeLevels}
          levelOptions={levelOptions}
          onLevel={(conn, level) => void changeLevel(conn, level)}
          onRemove={setRemoveTarget}
        />
      </div>

      <p className="text-xs text-subtle-foreground">{AGENTS_PAUSE_NOTE}</p>

      <Dialog open={removeTarget !== null} onOpenChange={(open) => !open && setRemoveTarget(null)}>
        <DialogContent className="max-w-sm" onCloseAutoFocus={returnFocus}>
          <DialogHeader>
            <DialogTitle>{removeCopy?.title}</DialogTitle>
            <DialogDescription>{removeCopy?.body}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setRemoveTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                const target = removeTarget;
                setRemoveTarget(null);
                if (target) void remove(target);
              }}
            >
              Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** K6's "Connected now": each app connection here, who connected it, its level and Remove. */
function ConnectedNow({
  connections,
  loadFailed,
  busyKey,
  canChangeLevels,
  levelOptions,
  onLevel,
  onRemove,
}: {
  /** undefined: loading; null: this server has no list yet. */
  connections: WorkspaceAgentConnection[] | null | undefined;
  loadFailed: boolean;
  busyKey: string | null;
  canChangeLevels: boolean;
  levelOptions: (conn: WorkspaceAgentConnection) => LevelOption[];
  onLevel: (conn: WorkspaceAgentConnection, level: PickableLevel) => void;
  onRemove: (conn: WorkspaceAgentConnection) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">{CONNECTED_NOW_LABEL}</span>
      {connections === undefined ? (
        loadFailed ? null : (
          <p className="text-xs text-muted-foreground">Loading…</p>
        )
      ) : connections === null ? (
        <p className="text-xs text-muted-foreground">
          The list of connected agents isn&apos;t available on this server yet.
        </p>
      ) : connections.length === 0 ? (
        <p className="text-xs text-muted-foreground">{CONNECTED_NOW_EMPTY}</p>
      ) : (
        <ul
          aria-label={CONNECTED_NOW_LABEL}
          className="flex flex-col divide-y divide-border overflow-hidden rounded-md border border-border"
        >
          {connections.map((conn) => (
            <li key={conn.keyId} className="flex h-12 items-center gap-2.5 pr-2 pl-3">
              <span
                aria-hidden
                className="grid size-6 shrink-0 place-items-center rounded-sm bg-muted text-xs font-semibold text-foreground"
              >
                {appInitial(conn.name)}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm text-foreground">{conn.name}</span>
                <span className="truncate text-xs text-subtle-foreground">
                  {connectedByLine(conn.connectedBy.name)}
                </span>
              </span>
              <AgentLevelMenu
                // Changes the stored level; reads what it can do now (View only and Off show through).
                value={connectionLevel(conn.scopes)}
                shown={connectionLevel(conn.effective)}
                options={levelOptions(conn)}
                onChange={(level) => onLevel(conn, level)}
                label={`${conn.name}'s level, connected by ${conn.connectedBy.name ?? "a member"}`}
                disabled={!canChangeLevels || busyKey === conn.keyId}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={`Remove ${conn.name}, connected by ${conn.connectedBy.name ?? "a member"}`}
                onClick={() => onRemove(conn)}
                disabled={busyKey === conn.keyId}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

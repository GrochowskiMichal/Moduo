// Settings → Crew (CREW-4, specs/anw-crew.md AC8, frame 1, M3 to M6): the
// roster of my agents (up to CREW_MAX) as cards with their status, the sheet
// that creates and edits one, and every other member's crew read-only. It
// replaces "Delegated identity" and keeps its section id "di" for deep links.
// The server holds every rule (the cap, unique names, only the person changes
// theirs); this section shows its words when it refuses. Rendered only while
// ANW is on (the nav hides it).

import { CREW_MAX } from "@contracts/vocabularies";
import { MoreHorizontal, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { DiAvatar } from "../../../components/ui/avatar";
import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../../components/ui/dropdown-menu";
import { GroupHeader } from "../../../components/ui/group-header";
import { getRuntime } from "../../../lib/runtime";
import type {
  AnwRuntime,
  DelegatedIdentity,
  DiIdentity,
  DiRunnerPort,
} from "../../../lib/runtime.types.anw";
import type { WorkspaceApiKey, WorkspaceRuntime } from "../../../lib/runtime.types.workspace";
import { cn } from "../../../lib/utils";
import { useAuth } from "../../../providers/auth-provider";
import { useWorkspace } from "../../../providers/workspace-provider";
import { SettingsSectionShell } from "../../settings/sections/section-shell";
import type { WorkspaceMember } from "../../workspaces/types";
import { refreshCrew } from "../di-names";
import { useRunnerOn } from "../runner/runner-setting";
import { type AgentChanges, AgentSheet, modelChip, RemoveDialog } from "./agent-sheet";
import { CloudFallback } from "./cloud-fallback";
import { PRESET_LABEL, presetOf } from "./di-section";
import { HandsOffLimits, WorkspaceLimits } from "./hands-off";
import { RunOnThisComputer } from "./run-on-this-computer";

type CrewAnw = Pick<
  AnwRuntime,
  | "listDis"
  | "createDi"
  | "setDiIdentity"
  | "setDiMandate"
  | "pauseDi"
  | "resumeDi"
  | "revokeDi"
  | "setDiRequests"
  | "cloud"
  | "handsOff"
> &
  Partial<Pick<AnwRuntime, "board">>;

/** The calls this section makes: the agents' own, the Board's presence, keys. */
export type CrewSectionRuntime = {
  anw: CrewAnw;
  /** Desktop only: Claude Code on this computer (ANW-16). */
  diRunner?: DiRunnerPort;
  workspace?: Partial<Pick<WorkspaceRuntime, "createApiKey" | "listApiKeys">>;
};

export type AgentStatus = "running" | "idle" | "offline" | "paused";

const STATUS_LABEL: Record<AgentStatus, string> = {
  running: "Running",
  idle: "Idle",
  offline: "Offline",
  paused: "Paused",
};

/** Who is at work, from the Board read: a running run or a live lease, a runner seen in the last 2 minutes. */
type Presence = { leased: ReadonlySet<string>; available: ReadonlySet<string> };

/**
 * An agent's status (frame 1): Paused; Running while it has a run in progress
 * or holds a lease on an item; Idle while a runner was seen in the last 2 minutes or
 * it has a cloud fallback; else Offline. Null until presence is read.
 */
export function agentStatus(
  di: Pick<DelegatedIdentity, "id" | "state">,
  presence: Presence | null,
  cloudSaved = false,
): AgentStatus | null {
  if (di.state === "paused") return "paused";
  if (!presence) return null;
  if (presence.leased.has(di.id)) return "running";
  if (presence.available.has(di.id) || cloudSaved) return "idle";
  return "offline";
}

function errorText(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong.";
}

const firstName = (full: string | null | undefined) => full?.trim().split(/\s+/)[0] || null;

/** Creates the agent, or sends an existing one's changes, one op per kind of change. */
async function saveAgent(
  anw: CrewAnw,
  workspaceId: string,
  target: DelegatedIdentity | null,
  changes: AgentChanges,
): Promise<DelegatedIdentity> {
  let next = target ?? (await anw.createDi(workspaceId, changes.mandate, changes.identity));
  if (target && Object.keys(changes.identity).length) {
    if (!anw.setDiIdentity) throw new Error("Not available.");
    next = await anw.setDiIdentity(target.id, changes.identity);
  }
  if (target && Object.keys(changes.mandate).length) {
    next = await anw.setDiMandate(target.id, changes.mandate);
  }
  if (changes.requests && changes.requests !== next.requestsFromOthers) {
    next = await anw.setDiRequests(next.id, changes.requests);
  }
  return next;
}

/** One read per workspace, kept with the workspace it was read for; null for another one. */
function useWorkspaceRead<T>(
  read: ((workspaceId: string) => Promise<T>) | null,
  workspaceId: string | null,
  reloads: number,
  onError?: (e: unknown) => void,
): T | null {
  const [state, setState] = useState<{ workspaceId: string; value: T } | null>(null);
  const onErrorRef = useRef(onError);
  useEffect(() => {
    onErrorRef.current = onError;
  });
  useEffect(() => {
    if (!read || !workspaceId) return;
    let active = true;
    read(workspaceId).then(
      (value) => {
        if (active) setState({ workspaceId, value });
      },
      (e: unknown) => {
        if (active) onErrorRef.current?.(e);
      },
    );
    return () => {
      active = false;
    };
  }, [read, workspaceId, reloads]);
  return state?.workspaceId === workspaceId ? state.value : null;
}

/** My agents with a cloud fallback saved: reachable with no runner online. */
function useCloudSaved(cloud: CrewAnw["cloud"], ids: string): ReadonlySet<string> {
  const [saved, setSaved] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    if (!cloud || !ids) return;
    let active = true;
    Promise.all(
      ids.split(",").map((id) =>
        cloud.status(id).then(
          (s) => (s.saved ? id : null),
          () => null,
        ),
      ),
    ).then((found) => {
      if (active) setSaved(new Set(found.filter((id): id is string => id !== null)));
    });
    return () => {
      active = false;
    };
  }, [cloud, ids]);
  return saved;
}

async function readPresence(anw: CrewAnw, workspaceId: string): Promise<Presence> {
  if (!anw.board) throw new Error("No Board.");
  const board = await anw.board(workspaceId);
  return {
    // A running run (CREW-7's `working`), or a live lease on an item.
    leased: new Set([
      ...board.dis.filter((d) => d.working).map((d) => d.id),
      ...board.leases.map((l) => l.diId),
    ]),
    available: new Set(board.dis.filter((d) => d.availableNow).map((d) => d.id)),
  };
}

export function CrewSection() {
  const { userId } = useAuth();
  const { selectedWorkspaceId, members } = useWorkspace();
  return (
    <CrewSectionView
      runtime={getRuntime()}
      workspaceId={selectedWorkspaceId ?? null}
      userId={userId ?? null}
      members={members}
    />
  );
}

type ViewProps = {
  runtime: CrewSectionRuntime | null;
  workspaceId: string | null;
  userId: string | null;
  members: readonly Pick<WorkspaceMember, "userId" | "displayName">[];
};

type SheetState = { mode: "new" } | { mode: "edit"; id: string } | null;

/** The crew list, the reads beside it, and the op runner that keeps them current. */
function useCrewSection(runtime: CrewSectionRuntime | null, workspaceId: string | null) {
  const anw = runtime?.anw ?? null;
  // Bumped after a refused op (another tab may have changed the crew) and after a removal (its keys stop).
  const [reloads, setReloads] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<{
    workspaceId: string;
    list: DelegatedIdentity[];
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const listDis = useCallback((ws: string) => (anw ? anw.listDis(ws) : Promise.resolve([])), [anw]);
  const board = useCallback(
    (ws: string) => (anw ? readPresence(anw, ws) : Promise.reject(new Error("Off."))),
    [anw],
  );
  const read = useWorkspaceRead(anw ? listDis : null, workspaceId, reloads, (e) =>
    setError(errorText(e)),
  );
  const presence = useWorkspaceRead(anw?.board ? board : null, workspaceId, reloads);
  const listKeys = runtime?.workspace?.listApiKeys ?? null;
  const keys = useWorkspaceRead<WorkspaceApiKey[]>(listKeys, workspaceId, reloads);

  // An op's answer replaces the last read until the next read lands.
  const dis = overrides?.workspaceId === workspaceId ? overrides.list : read;
  useEffect(() => {
    setOverrides(null);
  }, [read]);

  /** Runs one op, puts its answer in the list (a removed one leaves it) and re-reads the app's crew. */
  const run = useCallback(
    async (call: () => Promise<DelegatedIdentity>): Promise<string | null> => {
      if (busyRef.current || !workspaceId || !anw) return "Busy.";
      busyRef.current = true;
      setBusy(true);
      setError(null);
      try {
        const next = await call();
        setOverrides((prev) => {
          const base = (prev?.workspaceId === workspaceId ? prev.list : dis) ?? [];
          const rest = base.filter((d) => d.id !== next.id);
          if (next.state === "revoked") return { workspaceId, list: rest };
          const known = base.some((d) => d.id === next.id);
          return {
            workspaceId,
            list: known ? base.map((d) => (d.id === next.id ? next : d)) : [next, ...rest],
          };
        });
        if (next.state === "revoked") setReloads((n) => n + 1);
        refreshCrew(anw, workspaceId);
        return null;
      } catch (e) {
        setReloads((n) => n + 1);
        return errorText(e);
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [anw, workspaceId, dis],
  );

  /** An op whose refusal shows in the section (the sheet shows its own). */
  const act = (call: () => Promise<DelegatedIdentity>) => {
    void run(call).then((refused) => {
      if (refused) setError(refused);
    });
  };

  return { anw, dis, presence, keys, error, busy, run, act };
}

export function CrewSectionView({ runtime, workspaceId, userId, members }: ViewProps) {
  const { anw, dis, presence, keys, error, busy, run, act } = useCrewSection(runtime, workspaceId);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [removing, setRemoving] = useState<DelegatedIdentity | null>(null);
  const mine = dis?.filter((d) => d.principalId === userId) ?? [];
  const cloudSaved = useCloudSaved(anw?.cloud, mine.map((d) => d.id).join(","));

  if (!anw || !workspaceId || !userId) return null;

  const nameOf = (id: string) => members.find((m) => m.userId === id)?.displayName ?? null;
  const connectionsOf = (id: string) => (keys ? keys.filter((k) => k.diId === id) : null);
  const atCap = mine.length >= CREW_MAX;
  const empty = dis !== null && mine.length === 0;
  const editing = sheet?.mode === "edit" ? (mine.find((d) => d.id === sheet.id) ?? null) : null;
  const desktop = Boolean(runtime?.diRunner);
  const openNew = () => setSheet({ mode: "new" });

  return (
    <SettingsSectionShell
      title="Crew"
      description={
        empty
          ? undefined
          : "Agents that work for you in Moduo, under their own names. Each one can only do what you can."
      }
      action={
        dis === null ? undefined : (
          <Button size="sm" disabled={atCap || busy} onClick={openNew}>
            <Plus aria-hidden />
            New agent
          </Button>
        )
      }
    >
      <SectionError error={error} />
      <EmptyCrew show={empty} busy={busy} onCreate={openNew} />
      <MyCrew
        mine={mine}
        busy={busy}
        desktop={desktop}
        statusOf={(d) => agentStatus(d, presence, cloudSaved.has(d.id))}
        connectionsOf={(id) => connectionsOf(id)?.length ?? null}
        onNew={openNew}
        onEdit={(id) => setSheet({ mode: "edit", id })}
        onPause={(id) => act(() => anw.pauseDi(id))}
        onResume={(id) => act(() => anw.resumeDi(id))}
        onRemove={setRemoving}
      />

      <OtherCrews
        others={dis?.filter((d) => d.principalId !== userId) ?? []}
        nameOf={nameOf}
        statusOf={(d) => agentStatus(d, presence)}
      />

      {dis === null ? null : <OptionalWorkspaceLimits anw={anw} workspaceId={workspaceId} />}

      <CrewSheets
        runtime={runtime!}
        workspaceId={workspaceId}
        userId={userId}
        crewName={crewNameOf(nameOf(userId))}
        dis={dis ?? []}
        editing={editing}
        creating={sheet?.mode === "new"}
        onClose={() => setSheet(null)}
        removing={removing}
        onRemoveDone={() => setRemoving(null)}
        connectionsOf={connectionsOf}
        busy={busy}
        run={run}
        act={act}
      />
    </SettingsSectionShell>
  );
}

/** "Mike's crew"; null when the person can't be named. */
function crewNameOf(fullName: string | null): string | null {
  const first = firstName(fullName);
  return first ? `${first}'s crew` : null;
}

function SectionError({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  );
}

/** No agents yet: one line and Create your first agent. */
function EmptyCrew({
  show,
  busy,
  onCreate,
}: {
  show: boolean;
  busy: boolean;
  onCreate: () => void;
}) {
  if (!show) return null;
  return (
    <section className="flex flex-col items-start gap-3">
      <p className="text-sm text-muted-foreground">
        Agents work for you in Moduo under their own names. Each can only do what you can.
      </p>
      <Button size="sm" disabled={busy} onClick={onCreate}>
        Create your first agent
      </Button>
    </section>
  );
}

/** The workspace's lease length and "Pause all agents" (owners and admins change them). */
function OptionalWorkspaceLimits({ anw, workspaceId }: { anw: CrewAnw; workspaceId: string }) {
  return anw.handsOff ? (
    <WorkspaceLimits handsOff={anw.handsOff} workspaceId={workspaceId} />
  ) : null;
}

/** The New / Edit agent sheet and the card menu's Remove question. */
function CrewSheets({
  runtime,
  workspaceId,
  userId,
  crewName,
  dis,
  editing,
  creating,
  onClose,
  removing,
  onRemoveDone,
  connectionsOf,
  busy,
  run,
  act,
}: {
  runtime: CrewSectionRuntime;
  workspaceId: string;
  userId: string;
  crewName: string | null;
  dis: DelegatedIdentity[];
  editing: DelegatedIdentity | null;
  creating: boolean;
  onClose: () => void;
  removing: DelegatedIdentity | null;
  onRemoveDone: () => void;
  connectionsOf: (id: string) => WorkspaceApiKey[] | null;
  busy: boolean;
  run: (call: () => Promise<DelegatedIdentity>) => Promise<string | null>;
  act: (call: () => Promise<DelegatedIdentity>) => void;
}) {
  const { anw } = runtime;
  return (
    <>
      <AgentSheet
        open={creating || editing !== null}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        agent={editing}
        crew={dis ?? []}
        userId={userId}
        crewName={crewName}
        connections={editing ? connectionsOf(editing.id) : null}
        desktop={Boolean(runtime.diRunner)}
        busy={busy}
        onSave={(changes) => run(() => saveAgent(anw, workspaceId, editing, changes))}
        onPause={() => editing && act(() => anw.pauseDi(editing.id))}
        onResume={() => editing && act(() => anw.resumeDi(editing.id))}
        onRemove={() => {
          if (!editing) return;
          const id = editing.id;
          onClose();
          act(() => anw.revokeDi(id));
        }}
        more={
          editing ? (
            <AgentMore
              runtime={runtime}
              workspaceId={workspaceId}
              di={editing}
              setIdentity={
                anw.setDiIdentity
                  ? async (id, patch) => {
                      const refused = await run(() => anw.setDiIdentity!(id, patch));
                      if (refused) throw new Error(refused);
                    }
                  : undefined
              }
            />
          ) : null
        }
      />

      <RemoveDialog
        name={removing?.name ?? ""}
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) onRemoveDone();
        }}
        onRemove={() => {
          if (!removing) return;
          const id = removing.id;
          act(() => anw.revokeDi(id));
        }}
      />
    </>
  );
}

/** An existing agent's advanced groups under More (M6): runner, cloud fallback, hands-off. */
function AgentMore({
  runtime,
  workspaceId,
  di,
  setIdentity,
}: {
  runtime: CrewSectionRuntime;
  workspaceId: string;
  di: DelegatedIdentity;
  /** The runner group's seat, model and effort save (CREW-6); it keeps the crew current. */
  setIdentity?: (diId: string, patch: DiIdentity) => Promise<void>;
}) {
  const { anw, diRunner, workspace } = runtime;
  return (
    <>
      {diRunner && workspace?.createApiKey ? (
        <RunOnThisComputer
          desktop={diRunner}
          createApiKey={workspace.createApiKey}
          workspaceId={workspaceId}
          di={di}
          setIdentity={setIdentity}
        />
      ) : null}
      {anw.cloud ? <CloudFallback cloud={anw.cloud} diId={di.id} diName={di.name} /> : null}
      {anw.handsOff ? (
        <HandsOffLimits handsOff={anw.handsOff} diId={di.id} diName={di.name} />
      ) : null}
    </>
  );
}

/** "Your crew · n of 5": the cards and, under the cap, the dashed New agent tile. */
function MyCrew({
  mine,
  busy,
  desktop,
  statusOf,
  connectionsOf,
  onNew,
  onEdit,
  onPause,
  onResume,
  onRemove,
}: {
  mine: DelegatedIdentity[];
  busy: boolean;
  desktop: boolean;
  statusOf: (di: DelegatedIdentity) => AgentStatus | null;
  connectionsOf: (id: string) => number | null;
  onNew: () => void;
  onEdit: (id: string) => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRemove: (di: DelegatedIdentity) => void;
}) {
  const atCap = mine.length >= CREW_MAX;
  if (mine.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <GroupHeader
        as="h3"
        className="ps-0"
        label={`Your crew · ${mine.length} of ${CREW_MAX}`}
        persistentActions={
          atCap ? (
            <span className="text-xs text-muted-foreground">
              You have {CREW_MAX} agents. Remove one to add another.
            </span>
          ) : undefined
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <ul aria-label="Your crew" className="contents">
          {mine.map((d) => (
            <AgentCard
              key={d.id}
              di={d}
              status={statusOf(d)}
              connections={connectionsOf(d.id)}
              desktop={desktop}
              busy={busy}
              onEdit={() => onEdit(d.id)}
              onPause={() => onPause(d.id)}
              onResume={() => onResume(d.id)}
              onRemove={() => onRemove(d)}
            />
          ))}
        </ul>
        {atCap ? null : (
          <button
            type="button"
            disabled={busy}
            onClick={onNew}
            className="flex min-h-24 items-center justify-center gap-1.5 rounded-lg border border-dashed border-border text-sm text-muted-foreground transition-colors duration-(--motion-fade) hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            <Plus aria-hidden className="size-icon-sm" />
            New agent
          </button>
        )}
      </div>
    </section>
  );
}

/** "<Person>'s crew" for every other member: read-only rows. */
function OtherCrews({
  others,
  nameOf,
  statusOf,
}: {
  others: DelegatedIdentity[];
  nameOf: (userId: string) => string | null;
  statusOf: (di: DelegatedIdentity) => AgentStatus | null;
}) {
  const groups = new Map<string, DelegatedIdentity[]>();
  for (const d of others) groups.set(d.principalId, [...(groups.get(d.principalId) ?? []), d]);
  return [...groups].map(([personId, crew]) => {
    const person = firstName(nameOf(personId));
    const label = person ? `${person}'s crew` : "A member's crew";
    return (
      <section key={personId} className="flex flex-col gap-2">
        <GroupHeader as="h3" className="ps-0" label={label} />
        <ul aria-label={label} className="flex flex-col">
          {crew.map((d) => {
            const status = statusOf(d);
            return (
              <li
                key={d.id}
                aria-label={d.name}
                className="flex items-center gap-3 border-t border-border py-2"
              >
                <DiAvatar name={d.name} personId={d.principalId} agent={d} size="sm" />
                <span className="text-sm text-foreground">{d.name}</span>
                {d.role ? (
                  <span className="min-w-0 truncate text-sm text-muted-foreground">{d.role}</span>
                ) : null}
                <span className="ml-auto flex shrink-0 items-center gap-3">
                  <Badge variant="outline">{PRESET_LABEL[presetOf(d.mandate)]}</Badge>
                  {status ? <StatusLine status={status} /> : null}
                </span>
              </li>
            );
          })}
        </ul>
      </section>
    );
  });
}

/** A status dot and its word: green Running, grey Idle, dim Offline, Paused. */
function StatusLine({ status }: { status: AgentStatus }) {
  return (
    <span
      className={cn(
        "flex items-center gap-1.5 text-xs",
        status === "offline" ? "text-muted-foreground/70" : "text-muted-foreground",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          status === "running" && "bg-success",
          status === "idle" && "bg-muted-foreground",
          status === "offline" && "bg-muted-foreground/40",
          status === "paused" && "border border-muted-foreground",
        )}
      />
      {STATUS_LABEL[status]}
    </span>
  );
}

/** "Runs on this computer · 1 connection": where it runs here, and how many keys act as it. */
function cardLine(desktop: boolean, runnerOn: boolean, connections: number | null): string {
  const parts: string[] = [];
  if (desktop) parts.push(runnerOn ? "Runs on this computer" : "Not set up on this computer");
  if (connections === 0) parts.push("No connections");
  else if (connections !== null) {
    parts.push(`${connections} connection${connections === 1 ? "" : "s"}`);
  }
  return parts.join(" · ");
}

function AgentCard({
  di,
  status,
  connections,
  desktop,
  busy,
  onEdit,
  onPause,
  onResume,
  onRemove,
}: {
  di: DelegatedIdentity;
  status: AgentStatus | null;
  /** How many keys and apps act as it; null when they can't be read. */
  connections: number | null;
  desktop: boolean;
  busy: boolean;
  onEdit: () => void;
  onPause: () => void;
  onResume: () => void;
  onRemove: () => void;
}) {
  const runnerOn = useRunnerOn(desktop ? di.id : null);
  const paused = di.state === "paused";
  // Edit and Remove open a surface that takes focus: the item only records it,
  // and it opens once the menu has handed focus back (.claude/rules/ui-radix.md).
  const pending = useRef<(() => void) | null>(null);
  const line = cardLine(desktop, runnerOn, connections);
  return (
    <li
      aria-label={di.name}
      className={cn(
        "relative flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-card p-3 transition-colors duration-(--motion-fade) hover:bg-state-hover",
        paused && "opacity-80",
      )}
    >
      <button
        type="button"
        aria-label={`Edit ${di.name}`}
        onClick={onEdit}
        className="absolute inset-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <div className="pointer-events-none flex min-w-0 items-center gap-2.5 pr-7">
        <DiAvatar name={di.name} personId={di.principalId} agent={di} size="default" />
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium text-foreground">{di.name}</span>
          {di.role ? (
            <span className="truncate text-xs text-muted-foreground">{di.role}</span>
          ) : null}
        </div>
      </div>
      <div className="pointer-events-none flex items-center justify-between gap-2">
        <Badge variant="outline">{modelChip(di)}</Badge>
        {status ? <StatusLine status={status} /> : null}
      </div>
      {line ? (
        <span className="pointer-events-none truncate text-xs text-muted-foreground">{line}</span>
      ) : null}
      <div className="absolute top-2 right-2">
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild disabled={busy}>
            <Button variant="ghost" size="icon" aria-label={`${di.name} actions`}>
              <MoreHorizontal aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            onCloseAutoFocus={(e) => {
              const open = pending.current;
              pending.current = null;
              if (!open) return;
              e.preventDefault();
              open();
            }}
          >
            <DropdownMenuItem onSelect={() => (pending.current = onEdit)}>Edit</DropdownMenuItem>
            <DropdownMenuItem onSelect={paused ? onResume : onPause}>
              {paused ? "Resume" : "Pause"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => (pending.current = onRemove)}>
              Remove
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
}

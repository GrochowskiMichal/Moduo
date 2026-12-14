/**
 * The workspace's crew for drawing agents where only an id is stored: a D.I.
 * mention ("@Kestrel", ANW-15) and every place an agent acted (CREW-3: its
 * face, colour and "Kestrel · Mike"). The live D.I.s are read once per
 * workspace through the runtime's ANW port and shared by every reader, so a
 * stream of rows each asking costs one read; none while ANW is off.
 */

import { useCallback, useContext, useMemo, useSyncExternalStore } from "react";

import { getRuntime } from "../../lib/runtime";
import type { AnwRuntime, DelegatedIdentity } from "../../lib/runtime.types.anw";
import { WorkspaceContext } from "../workspaces/workspace-context";
import { type Crew, makeCrew } from "./crew-label";

type DisReader = Pick<AnwRuntime, "listDis">;

type Entry = {
  dis: DelegatedIdentity[];
  /** When the last read settled; 0 before the first. */
  at: number;
  reading: boolean;
  subs: Set<() => void>;
};

const NONE: DelegatedIdentity[] = [];
/** A reader mounting after this long reads again (an agent renamed or added elsewhere). */
const STALE_MS = 60_000;
// Keyed by the port itself, so a test's fresh runtime starts empty.
const stores = new WeakMap<DisReader, Map<string, Entry>>();

function entryFor(anw: DisReader, workspaceId: string): Entry {
  let byWorkspace = stores.get(anw);
  if (!byWorkspace) stores.set(anw, (byWorkspace = new Map()));
  let entry = byWorkspace.get(workspaceId);
  if (!entry)
    byWorkspace.set(workspaceId, (entry = { dis: NONE, at: 0, reading: false, subs: new Set() }));
  return entry;
}

function read(anw: DisReader, workspaceId: string, entry: Entry): void {
  if (entry.reading) return;
  entry.reading = true;
  anw.listDis(workspaceId).then(
    (dis) => {
      entry.dis = dis;
      entry.reading = false;
      entry.at = Date.now();
      for (const f of entry.subs) f();
    },
    () => {
      // A failed read keeps the last answer; the next reader to mount tries again.
      entry.reading = false;
    },
  );
}

/** Re-reads a workspace's crew now (after an agent is created, edited or removed). */
export function refreshCrew(anw: DisReader | null | undefined, workspaceId: string): void {
  if (anw) read(anw, workspaceId, entryFor(anw, workspaceId));
}

const noop = () => {};
const none = () => NONE;

/** The workspace's live D.I.s from the shared read; none while off or still reading. */
function useCrewDis(
  anw: DisReader | null | undefined,
  workspaceId: string | null,
  enabled: boolean,
): DelegatedIdentity[] {
  const entry = anw && workspaceId && enabled ? entryFor(anw, workspaceId) : null;
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!entry || !anw || !workspaceId) return noop;
      entry.subs.add(onChange);
      if (Date.now() - entry.at > STALE_MS) read(anw, workspaceId, entry);
      return () => {
        entry.subs.delete(onChange);
      };
    },
    [entry, anw, workspaceId],
  );
  const snapshot = useCallback(() => (entry ? entry.dis : NONE), [entry]);
  return useSyncExternalStore(subscribe, entry ? snapshot : none);
}

/** The selected workspace's live agents by id, with their person's first name. */
export function useCrew(): Crew {
  const workspace = useContext(WorkspaceContext);
  const dis = useCrewDis(
    getRuntime()?.anw,
    workspace?.selectedWorkspaceId ?? null,
    workspace?.anwEnabled ?? false,
  );
  const members = workspace?.members;
  return useMemo(() => {
    const names = new Map((members ?? []).map((m) => [m.userId, m.displayName]));
    return makeCrew(dis, (id) => names.get(id));
  }, [dis, members]);
}

/** An agent's name by id, or undefined (ANW off, revoked, still reading). */
export function useDiNames(): (id: string) => string | undefined {
  const crew = useCrew();
  return useMemo(() => (id: string) => crew.agent(id)?.name, [crew]);
}

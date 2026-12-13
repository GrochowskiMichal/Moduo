// sync_pull (DP-3): every lane's read in one call. `sync_pull` is an invoker
// RPC, so RLS decides as for the per-table reads. The server reads each lane as
// SYNC_SOURCES does (runtime.web.tasks.ts) and stops a lane at its page; a lane
// that says more reads on by key in the next call, together with the others
// that do. Each lane keeps its per-table read's cap, mapping and cursor: the
// caller turns what a lane read into its answer. No fallback to the per-table
// reads: the migration ships first.

import { READ_CAPS, type Truncation } from "./paged-select";
import { DbError, untypedDb } from "./runtime.db";
import { supabaseClient } from "./runtime.web.client";
import type { SyncPullLane, SyncReadResult } from "./sync/types";

/** The most rows (or tombstones) one lane reads in one call; the server caps it the same. */
const PULL_PAGE = 5000;
/** Calls one pull makes at most; a lane still reading then stops there, cut. */
const PULL_ROUNDS = 100;

/** What a stream of a lane read: its raw rows, and whether its cap cut it. */
export type PulledRows = { rows: any[]; truncation: Truncation | null };

/** What the pull needs to know of a lane's table. */
export type PullSource = { scope: string; tombstones?: boolean };

type PullKey = { stamp: string | null; id: string };

/** One stream of a lane (its rows, or its tombstones) as it reads on. */
type PullStream = {
  got: any[];
  cap: number;
  /** Still to read: it hasn't said it ended, nor reached its cap. */
  open: boolean;
  /** It stopped at its cap (or the last call) with more on the server. */
  cut: boolean;
  after: PullKey | null;
};

type PullState<S> = {
  lane: SyncPullLane;
  source: S;
  rows: PullStream;
  /** A hard-delete table's delta reads its tombstones too. */
  graves: PullStream | null;
};

const pullStream = (cap: number): PullStream => ({
  got: [],
  cap,
  open: true,
  cut: false,
  after: null,
});

const isOpen = (s: PullState<unknown>) => s.rows.open || !!s.graves?.open;

/** What the next call asks of a lane: a stream already read asks for nothing (limit 0). */
function laneInput({ lane, rows, graves }: PullState<unknown>) {
  const want = (s: PullStream | null) => (s?.open ? Math.min(PULL_PAGE, s.cap - s.got.length) : 0);
  return {
    lane: lane.table,
    since: lane.since,
    part: lane.part ?? null,
    after: rows.after,
    limit: want(rows),
    tombstones_after: graves?.after ?? null,
    tombstones_limit: want(graves),
  };
}

/** Take one call's page of a stream; `keyOf` is the keyset to read on after its last item. */
function takePage(
  stream: PullStream,
  page: unknown,
  more: unknown,
  keyOf: (last: any) => PullKey,
): void {
  if (!stream.open) return;
  const items = Array.isArray(page) ? page : [];
  stream.got.push(...items);
  const hasMore = more === true;
  stream.cut = hasMore && stream.got.length >= stream.cap;
  stream.open = hasMore && !stream.cut;
  const last = items[items.length - 1];
  if (stream.open && last) stream.after = keyOf(last);
}

/** One lane's answer in one call: rows (by id, or by (updated_at, id) in a delta) and tombstones. */
function takeAnswer(state: PullState<unknown>, answer: any): void {
  takePage(state.rows, answer?.rows, answer?.more, (last) => ({
    stamp: state.lane.since ? String(last?.updated_at ?? "") : null,
    id: String(last?.id),
  }));
  if (!state.graves) return;
  takePage(state.graves, answer?.tombstones, answer?.tombstones_more, (last) => ({
    stamp: String(last?.deleted_at ?? ""),
    id: String(last?.row_id),
  }));
}

/** One call for every lane still reading. */
async function pullRound(workspaceId: string, reading: PullState<unknown>[]): Promise<void> {
  const { data, error } = await untypedDb(supabaseClient)
    .rpc("sync_pull", { p_workspace_id: workspaceId, p_lanes: reading.map(laneInput) })
    .retry(false);
  if (error) throw new DbError(error);
  const answers = (Array.isArray(data) ? data : []) as any[];
  const inOrder = answers.every((a, i) => a?.lane === reading[i]!.lane.table);
  if (answers.length !== reading.length || !inOrder) {
    throw new DbError({ message: "sync_pull answered other lanes than it was asked." });
  }
  reading.forEach((state, i) => takeAnswer(state, answers[i]));
}

/** Out of calls: what each lane holds is all this pull reads, and says so. */
function cutOpen(reading: PullState<unknown>[]): void {
  for (const s of reading) {
    for (const stream of [s.rows, s.graves]) {
      if (stream?.open) stream.cut = true;
    }
  }
}

const pulled = (source: PullSource, stream: PullStream): PulledRows => ({
  rows: stream.got,
  truncation: stream.cut ? { scope: source.scope, shown: stream.got.length, total: null } : null,
});

/** Read every lane through sync_pull; each answer in the order asked. */
export async function pullLanes<S extends PullSource>(args: {
  workspaceId: string;
  lanes: readonly SyncPullLane[];
  sourceOf: (lane: SyncPullLane) => S;
  /** How many rows the lane's per-table read holds at most. */
  capOf: (source: S, lane: SyncPullLane) => number;
  /** The lane's answer from what it read (`graves` for a hard-delete table's delta). */
  answer: (source: S, rows: PulledRows, graves: PulledRows | null) => SyncReadResult<unknown>;
}): Promise<SyncReadResult<unknown>[]> {
  const states: PullState<S>[] = args.lanes.map((lane) => {
    const source = args.sourceOf(lane);
    return {
      lane,
      source,
      rows: pullStream(args.capOf(source, lane)),
      graves: source.tombstones && lane.since ? pullStream(READ_CAPS.syncDelta) : null,
    };
  });
  for (let round = 0; ; round += 1) {
    const reading = states.filter(isOpen);
    if (reading.length === 0) break;
    if (round === PULL_ROUNDS) {
      cutOpen(reading);
      break;
    }
    await pullRound(args.workspaceId, reading);
  }
  return states.map(({ source, rows, graves }) =>
    args.answer(source, pulled(source, rows), graves ? pulled(source, graves) : null),
  );
}

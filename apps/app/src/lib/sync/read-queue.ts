// One server read at a time, for the shared store (`WorkspaceStore.sync`). A
// read asked for while one runs follows it, once (a Retry among them makes the
// follow-up a reload), and resolves after it: the running read may have
// started before what the caller wants to see. A lane read (DP-6, a lane hint)
// reads only its tables; the follow-up reads the union of the lanes asked for
// meanwhile, or everything once any read asked for everything.

export type ReadKind = "open" | "quiet" | "reload";

export function createReadQueue<L>(opts: {
  run: (kind: ReadKind, lanes?: readonly L[]) => Promise<void>;
  /** Whether a follow-up of this kind still runs when its turn comes. */
  follows: (kind: ReadKind) => boolean;
}): (kind: ReadKind, lanes?: readonly L[]) => Promise<void> {
  let running: Promise<void> | null = null;
  let again: Promise<void> | null = null;
  let reload = false;
  let lanesAgain: Set<L> | "all" | null = null;

  const read = (kind: ReadKind, lanes?: readonly L[]): Promise<void> => {
    if (running) {
      if (kind === "reload") reload = true;
      if (!lanes || kind === "reload") lanesAgain = "all";
      else if (lanesAgain !== "all") lanesAgain = new Set([...(lanesAgain ?? []), ...lanes]);
      again ??= running.then(() => {
        const next: ReadKind = reload ? "reload" : "quiet";
        const nextLanes = lanesAgain === "all" ? undefined : [...(lanesAgain ?? [])];
        again = null;
        reload = false;
        lanesAgain = null;
        if (!opts.follows(next)) return;
        return read(next, nextLanes);
      });
      return again;
    }
    // `finally` runs after `running` is set, so it can't clear it too early.
    const run = opts.run(kind, lanes).finally(() => {
      running = null;
    });
    running = run;
    return run;
  };
  return read;
}

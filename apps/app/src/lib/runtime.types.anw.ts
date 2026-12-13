import type {
  AnwLeaseEntityType,
  AnwProposalState,
  AnwQuestionState,
  AnwTopicType,
  AnwWakePolicy,
  AnwWakeReason,
  DiColor,
  DiEffort,
  DiFace,
  DiMandateLevel,
  DiModel,
  DiRequestPolicy,
  DiState,
  PermissionModule,
} from "@contracts/vocabularies";

/** A D.I.'s level per module (specs/anw-v1.md decision 5). */
export type DiMandate = Record<PermissionModule, DiMandateLevel>;

/** One Delegated Identity as `anw_dis` and the `anw_op_di_*` ops return it (ANW-2). */
export type DelegatedIdentity = {
  id: string;
  workspaceId: string;
  /** The person it acts for. */
  principalId: string;
  /** Its stored name (CREW-1), "<first name>'s agent" unless given one. */
  name: string;
  /** Null takes its person's colour. Optional while older fixtures omit it. */
  color?: DiColor | null;
  face?: DiFace;
  role?: string | null;
  model?: DiModel;
  effort?: DiEffort;
  mandate: DiMandate;
  state: DiState;
  requestsFromOthers: DiRequestPolicy;
  handsOff: boolean;
  createdAt: string;
  updatedAt: string;
  revokedAt: string | null;
};

/** An agent's identity as a patch (CREW-1): only the keys given change; a null role or colour clears it. */
export type DiIdentity = {
  name?: string;
  color?: DiColor | null;
  face?: DiFace;
  role?: string | null;
  model?: DiModel;
  effort?: DiEffort;
};

/**
 * A pending proposal on one item (ANW-9, `anw_item_proposals`): the item's
 * line opens its message in the D.I. channel.
 */
export type ItemProposal = {
  id: string;
  diId: string;
  /** "D.I. <first name>". */
  diName: string;
  messageId: string;
  channelId: string;
  createdAt: string;
};

/**
 * One proposal as its reader may see it (ANW-9, `anw_proposal`: only for
 * whoever can see its item): the item's line shows before → after from it.
 */
export type AnwProposal = {
  id: string;
  opName: string;
  entityType: string;
  /** Null for a proposed new task or event. */
  entityId: string | null;
  /** Why, in the D.I.'s words. */
  reason?: string | null;
  state: AnwProposalState;
  /** Why nothing was applied (stale, cancelled, failed), in the server's words. */
  error: string | null;
  /** Each changed field, its value then and the proposed one (raw: ids, ISO dates). */
  changes: { field: string; before: unknown; after: unknown }[];
};

/**
 * A D.I.'s pending proposed new or moved event on the reader's own calendar
 * (ANW-10, AC15, `anw_calendar_proposals`): drawn as a dashed block at the
 * times it would have, which opens its message in the D.I. channel.
 */
export type CalendarProposal = {
  id: string;
  /** "D.I. <first name>". */
  diName: string;
  kind: "create" | "move";
  /** The event (the series, for one occurrence); null for a new one. */
  eventId: string | null;
  title: string;
  startMs: number;
  endMs: number;
  allDay: boolean;
  messageId: string;
  channelId: string;
  /** Why, in the D.I.'s words (the D.I. channel's message leaves it out: decision 14). */
  reason?: string | null;
  /** Each proposed field, before (a move) and after, raw as `AnwProposal.changes`. */
  changes?: { field: string; before: unknown; after: unknown }[];
};

/** The live lease a D.I. holds on a task or calendar event (ANW-5, decision 9). */
export type ItemLease = {
  entityType: AnwLeaseEntityType;
  entityId: string;
  diId: string;
  /** "D.I. <first name>"; null when the D.I. isn't among the workspace's live ones. */
  holderName: string | null;
  expiresAt: string;
};

/** A D.I.'s question (ANW-11, decision 13), as its message's card reads it. */
export type AnwQuestion = {
  id: string;
  workspaceId: string;
  diId: string;
  /** The D.I.'s person. */
  askedBy: string;
  addressedTo: string;
  about: { type: AnwTopicType; id: string } | null;
  question: string;
  /** 2–4 labels, numbered from 1; null for an open question. */
  options: string[] | null;
  /** 1-based. */
  defaultOption: number | null;
  dueAt: string | null;
  state: AnwQuestionState;
  answer: string | null;
  /** 1-based; null for a free-text answer. */
  answerOption: number | null;
  answeredBy: string | null;
  answeredAt: string | null;
  messageId: string | null;
};

/** Settings' view of a D.I.'s cloud routine trigger (ANW-18): never the token. */
export type CloudTriggerStatus = {
  saved: boolean;
  /** The trigger URL's host, when saved. */
  host: string | null;
  dailyBudget: number;
  usedToday: number;
  lastCalledAt: string | null;
  /** The last heartbeat of any of the D.I.'s runners. */
  runnerSeenAt: string | null;
};

/** The cloud fallback's calls (ANW-18, decision 26). */
export type AnwCloudRuntime = {
  status(diId: string): Promise<CloudTriggerStatus>;
  /** Encrypted and stored by the anw-wake function; the token never comes back. */
  save(diId: string, url: string, token: string): Promise<void>;
  remove(diId: string): Promise<void>;
};

/** A wake this device claimed (ANW-16, `anw_op_wake_claim`): start or resume. */
export type WakeClaim = {
  runId: string;
  wakeId: string;
  diId: string;
  /** "D.I. <first name>". */
  diName: string;
  threadRootId: string | null;
  /** The thread's last session, resumed by a follow-up. */
  resumeSessionId: string | null;
  timeoutMinutes: number;
  /** Every message is the person's own instruction: only then the project folder. */
  fromPrincipal: boolean;
  /** Why it woke (ANW-19: also its own schedule and daily summary). */
  reason?: AnwWakeReason;
  handsOff?: boolean;
  /** The D.I.'s playbook note's text (its template until the person writes one); null when none. */
  playbook?: string | null;
  playbookNoteId?: string | null;
  /** The narrowest rule among others' messages in the wake; null when all are the person's. */
  othersPolicy?: Exclude<AnwWakePolicy, "instruction"> | null;
  /** The agent's model and effort (CREW-6); Auto passes no flag. */
  model?: DiModel;
  effort?: DiEffort;
};

/** A D.I.'s hands-off limits (ANW-19, spec decision 27), each range-checked on the server. */
export type DiLimits = {
  scheduleMinutes: number;
  /** "HH:MM", in the person's time zone. */
  summaryAt: string;
  maxWakesPerHour: number;
  maxSessionsPerDay: number;
  maxThreadTurns: number;
  runTimeoutMinutes: number;
  cloudRunsPerDay: number;
  cloudMinGapMinutes: number;
};

/** My D.I.'s hands-off state (`anw_di_hands_off`). */
export type DiHandsOff = {
  handsOff: boolean;
  playbookNoteId: string | null;
  limits: DiLimits;
};

/** The workspace's ANW state (`anw_workspace_state_get`): any member reads it. */
export type AnwWorkspaceState = {
  leaseMinutes: number;
  /** When an owner or admin paused every D.I.; null while not paused. */
  pausedAllAt: string | null;
  /** The caller is an owner or admin, who may change these. */
  canAdmin: boolean;
};

/** Hands-off mode's calls (ANW-19). */
export type AnwHandsOffRuntime = {
  get(diId: string): Promise<DiHandsOff>;
  /** Turning it on the first time creates the playbook note. */
  setHandsOff(diId: string, on: boolean): Promise<DiHandsOff>;
  /** Changes the named limits; the server refuses one out of range. */
  setLimits(diId: string, patch: Partial<DiLimits>): Promise<DiHandsOff>;
  workspaceState(workspaceId: string): Promise<AnwWorkspaceState>;
  /** Owners and admins only. */
  setLeaseMinutes(workspaceId: string, minutes: number): Promise<AnwWorkspaceState>;
  /** Owners and admins only: stops every D.I. at once, or lets them go on. */
  pauseAll(workspaceId: string, paused: boolean): Promise<AnwWorkspaceState>;
};

/** A change the runner watches for (ANW-16): a wake to claim, or a run's new state. */
export type RunnerChange = { kind: "wake" } | { kind: "run"; runId: string; state: string };

/** The desktop runner's server calls (ANW-16, decisions 22–24): only the D.I.'s own person. */
export type AnwRunnerRuntime = {
  /** The oldest due wake, claimed for this device; null when nothing waits. */
  claim(diId: string, device: string): Promise<WakeClaim | null>;
  /** Edits the run's progress line; false once the run is no longer running. */
  progress(runId: string, text: string): Promise<boolean>;
  /** Records the stream's session id; false once the run is no longer running. */
  setSession(runId: string, sessionId: string): Promise<boolean>;
  /** Ends the run (reply or failure in the thread); the run's final state. */
  finish(
    runId: string,
    state: "done" | "failed",
    reply: string | null,
    error: string | null,
  ): Promise<string>;
  /** The app started here: runs this device left running end as failed. */
  reset(diId: string, device: string): Promise<number>;
  /** "This computer is online for the D.I." (anw_runner_heartbeat, every 30 s). */
  heartbeat(diId: string, device: string): Promise<void>;
  /** Realtime on the D.I.'s wakes and runs; every (re)join reports a wake. Returns the stop. */
  watch(diId: string, onChange: (change: RunnerChange) => void): () => void;
  /**
   * The run's progress message (ANW-17, `anw_op_run_line`): only while it runs on
   * this device; null before its first progress line.
   */
  runLine(runId: string, device: string): Promise<string | null>;
  /**
   * Take over (ANW-17, `anw_op_run_take_over`): ends the run on this device as
   * taken over and returns what an interactive resume needs. Throws for another
   * device, an ended run, or a session that hasn't started.
   */
  takeOver(runId: string, device: string): Promise<RunTakeOver>;
  /**
   * The taken-over session's terminal closed (ANW-17, `anw_op_run_terminal_closed`):
   * its thread takes wakes again.
   */
  terminalClosed(runId: string, device: string): Promise<void>;
};

/** What Take over hands the terminal (ANW-17). */
export type RunTakeOver = {
  sessionId: string;
  wakeId: string;
  diId: string;
  useProjectFolder: boolean;
};

/** What the webview asks Rust to open (`di_terminal_open`): `claude --resume` in a pty. */
export type DiTerminalOpen = RunTakeOver & {
  runId: string;
  claudePath: string | null;
  /** The seat the run started on (CREW-6), by id. */
  seat?: string;
  agentName?: string;
  cols: number;
  rows: number;
};

/** The desktop's `di_terminal` commands (ANW-17): a taken-over session, interactive. */
export type DiTerminalPort = {
  open(req: DiTerminalOpen): Promise<void>;
  /** Keys typed in the panel. */
  write(runId: string, data: string): Promise<void>;
  resize(runId: string, cols: number, rows: number): Promise<void>;
  /** Kills the session; false when it wasn't open. */
  close(runId: string): Promise<boolean>;
  /** Kills every session (a reload left them open); how many there were. */
  closeAll(): Promise<number>;
  /** The pty's bytes and its end, for every session; each returns its stop. */
  onData(cb: (runId: string, data: Uint8Array) => void): () => void;
  onExit(cb: (runId: string, code: number | null) => void): () => void;
};

/** What the webview asks Rust to start (`di_runner_start`); no address, no folder path. */
export type DiRunStart = {
  runId: string;
  diId: string;
  wakeId: string;
  prompt: string;
  resumeSessionId: string | null;
  useProjectFolder: boolean;
  timeoutMinutes: number;
  claudePath: string | null;
  /** The Claude seat's id ("default" or "account<n>"), never a path (CREW-6). */
  seat: string;
  model: DiModel;
  effort: DiEffort;
  /** For the missing-seat message. */
  agentName: string;
};

/** A signed-in Claude profile on this computer: "account2", "~/.claude-account2". */
export type ClaudeSeat = { id: string; path: string };

/** The desktop's `di_runner` commands (ANW-16): Claude Code on this computer. */
export type DiRunnerPort = {
  /** Claude Code's version; throws when it isn't installed. */
  check(claudePath: string | null): Promise<string>;
  /** This computer's name, as runs and keys show it. */
  device(): Promise<string>;
  hasKey(diId: string): Promise<boolean>;
  setKey(diId: string, key: string): Promise<void>;
  forgetKey(diId: string): Promise<void>;
  /** The project folder picked for the D.I. on this computer, or null. */
  folder(diId: string): Promise<string | null>;
  /** Opens the native folder picker; null when cancelled. */
  pickFolder(diId: string): Promise<string | null>;
  clearFolder(diId: string): Promise<void>;
  /** The signed-in Claude profiles on this computer (Default isn't listed). */
  seats(): Promise<ClaudeSeat[]>;
  /** The agent's seat on this computer; "default" until one is picked. */
  seat(diId: string): Promise<string>;
  setSeat(diId: string, seat: string): Promise<void>;
  start(req: DiRunStart): Promise<void>;
  stop(runId: string): Promise<boolean>;
  /** Stream lines and exits of every run; each returns its stop. */
  onLine(cb: (runId: string, line: string) => void): () => void;
  onExit(
    cb: (runId: string, code: number | null, timedOut: boolean, error: string | null) => void,
  ): () => void;
};

/** ANW's port (specs/anw-v1.md decision 3). */
/** The Board widget's read for the caller (ANW-12, `anw_board`, AC18). */
export type AnwBoard = {
  /** The D.I. channel, which a D.I.'s row opens; null before the workspace has one. */
  channelId: string | null;
  /**
   * Agents at work (active), the caller's first: face, colour (null takes its
   * person's hue), its person's first name, whether it has a running run, and
   * its latest progress phrase when the caller may read it.
   */
  dis: {
    id: string;
    principalId: string;
    name: string;
    face: DiFace | null;
    color: DiColor | null;
    person: string | null;
    working: boolean;
    activity: string | null;
    availableNow: boolean;
  }[];
  /** Live leases on items the caller can see. */
  leases: {
    entityType: AnwLeaseEntityType;
    entityId: string;
    /** The item's title; null when it has none. */
    title: string | null;
    diId: string;
    diName: string;
    expiresAt: string;
  }[];
  /** Pending proposals of the caller's own D.I.; each opens its message. */
  approvals: {
    id: string;
    diId: string;
    diName: string;
    entityType: string;
    /** Null for a proposed new task. */
    entityId: string | null;
    title: string | null;
    messageId: string;
    channelId: string;
    createdAt: string;
  }[];
  /** Open questions addressed to the caller; each opens its message. */
  questions: {
    id: string;
    diId: string;
    diName: string;
    question: string;
    entityType: string | null;
    entityId: string | null;
    messageId: string;
    channelId: string;
    dueAt: string | null;
    createdAt: string;
  }[];
};

export type AnwRuntime = {
  /** ANW is switched on for this workspace (anw_workspace_enabled); false for a non-member. */
  isEnabled(workspaceId: string): Promise<boolean>;
  /** Every live D.I. in the workspace, the caller's first (anw_dis). */
  listDis(workspaceId: string): Promise<DelegatedIdentity[]>;
  /** Creates one of the caller's agents (up to CREW_MAX); modules left out take the defaults. */
  createDi(
    workspaceId: string,
    mandate?: Partial<DiMandate>,
    identity?: DiIdentity,
  ): Promise<DelegatedIdentity>;
  /** Changes the named identity fields of the caller's agent (anw_op_di_set_identity). */
  setDiIdentity?(diId: string, identity: DiIdentity): Promise<DelegatedIdentity>;
  /** Changes the named modules of the caller's D.I.; the others stay. */
  setDiMandate(diId: string, mandate: Partial<DiMandate>): Promise<DelegatedIdentity>;
  pauseDi(diId: string): Promise<DelegatedIdentity>;
  resumeDi(diId: string): Promise<DelegatedIdentity>;
  revokeDi(diId: string): Promise<DelegatedIdentity>;
  /** Sets the caller's D.I.'s Requests from others (ANW-15, anw_op_di_set_requests). */
  setDiRequests(diId: string, requests: DiRequestPolicy): Promise<DelegatedIdentity>;
  /** The item's pending proposals, newest first; empty when none or hidden (ANW-9). */
  itemProposals(
    workspaceId: string,
    entityType: "task" | "event",
    entityId: string,
  ): Promise<ItemProposal[]>;
  /** The caller's pending proposed new and moved events, by start (ANW-10); empty when off. */
  calendarProposals(workspaceId: string): Promise<CalendarProposal[]>;
  /** One proposal, for a reader who can see its item; throws for missing and hidden alike. */
  getProposal(workspaceId: string, proposalId: string): Promise<AnwProposal>;
  /** The item's live lease, or null (anw_leases, read through RLS: only items the reader can see). */
  itemLease(
    workspaceId: string,
    entityType: AnwLeaseEntityType,
    entityId: string,
  ): Promise<ItemLease | null>;
  /** Calls `onChange` whenever the item's lease rows change or the feed reconnects; returns the stop. */
  watchLease(
    workspaceId: string,
    entityType: AnwLeaseEntityType,
    entityId: string,
    onChange: () => void,
  ): () => void;
  /** A question the caller may read (anw_questions under RLS); null when it isn't there. */
  getQuestion(questionId: string): Promise<AnwQuestion | null>;
  /** The cloud fallback (ANW-18); absent where the runtime has none. */
  cloud?: AnwCloudRuntime;
  /** The desktop runner's server calls (ANW-16). */
  runner?: AnwRunnerRuntime;
  /** Hands-off mode and limits (ANW-19); absent where the runtime has none. */
  handsOff?: AnwHandsOffRuntime;
  /** The Board widget's groups for the caller (ANW-12, anw_board); throws while ANW is off. */
  board(workspaceId: string): Promise<AnwBoard>;
  /**
   * The caller's own D.I.s in the workspace, revoked too, with their proposals,
   * questions, leases and wakes, for the data export (ANW-14, anw_export).
   * Never a cloud trigger's token. Throws while ANW is off; absent where the
   * runtime has none.
   */
  exportData?(workspaceId: string): Promise<unknown>;
};

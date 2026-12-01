import type {
  AnwLeaseEntityType,
  AnwProposalState,
  AnwQuestionState,
  AnwTopicType,
  DiMandateLevel,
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
  /** "D.I. <first name>", derived on the server, never stored. */
  name: string;
  mandate: DiMandate;
  state: DiState;
  requestsFromOthers: DiRequestPolicy;
  handsOff: boolean;
  createdAt: string;
  updatedAt: string;
  revokedAt: string | null;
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

/** ANW's port (specs/anw-v1.md decision 3). */
/** The Board widget's read for the caller (ANW-12, `anw_board`, AC18). */
export type AnwBoard = {
  /** The D.I. channel, which a D.I.'s row opens; null before the workspace has one. */
  channelId: string | null;
  /** D.I.s at work (active), the caller's first. */
  dis: { id: string; principalId: string; name: string; availableNow: boolean }[];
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
  /** Creates the caller's one D.I.; modules left out take the defaults. */
  createDi(workspaceId: string, mandate?: Partial<DiMandate>): Promise<DelegatedIdentity>;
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

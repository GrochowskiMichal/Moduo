import type {
  AnwLeaseEntityType,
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

/** The live lease a D.I. holds on a task or calendar event (ANW-5, decision 9). */
export type ItemLease = {
  entityType: AnwLeaseEntityType;
  entityId: string;
  diId: string;
  /** "D.I. <first name>"; null when the D.I. isn't among the workspace's live ones. */
  holderName: string | null;
  expiresAt: string;
};

/** ANW's port (specs/anw-v1.md decision 3). */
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
};

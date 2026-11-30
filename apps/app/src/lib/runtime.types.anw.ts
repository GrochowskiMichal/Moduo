/** ANW's port (specs/anw-v1.md decision 3). */
export type AnwRuntime = {
  /** ANW is switched on for this workspace (anw_workspace_enabled); false for a non-member. */
  isEnabled(workspaceId: string): Promise<boolean>;
};

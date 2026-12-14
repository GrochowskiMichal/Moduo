/** The runtime port's feature flags (SF-7), implemented in runtime.web.flags.ts. */

/** What the app tells the feature-flags function about this request (targeting hints only). */
export type FlagsRequest = {
  workspaceId: string | null;
  platform: "web" | "desktop";
  environment: string;
  build: string;
};

/** Each flag's value for the signed-in person, and when the server evaluated them. */
export type FlagsAnswer = { flags: Record<string, boolean>; at: string };

export type FlagsRuntime = {
  /**
   * Asks the `feature-flags` Edge Function, as the signed-in person. Throws
   * when signed out, offline, or the function can't answer (503 while its
   * PostHog key isn't set): the caller keeps its last values.
   */
  fetch(request: FlagsRequest): Promise<FlagsAnswer>;
};

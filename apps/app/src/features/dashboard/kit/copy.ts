// HW-2 — the kit's own words, and the copy rule every widget's words follow
// (AC14): no middle dot, no emoji, and an empty state's words end without a
// full stop. Widgets use their module's own words; these are only the kit's
// fallbacks for when a widget passes none.

export const KIT_COPY = {
  loading: "Loading",
  empty: "Nothing here yet",
  error: "Couldn't load this",
  retry: "Try again",
  noAccess: "You don't have access to this",
  notConnected: "Not connected yet",
  web: "This lives in Moduo for Mac",
  updated: "Updated",
} as const;

export type CopyProblem = "middle dot" | "emoji" | "full stop";

const MIDDLE_DOT = String.fromCharCode(0xb7);
const EMOJI = /\p{Extended_Pictographic}/u;

/**
 * What breaks the copy rule in `text`. Pass `emptyState` for an empty or error
 * state's words, which also end without a full stop.
 */
export function copyProblems(text: string, opts: { emptyState?: boolean } = {}): CopyProblem[] {
  const problems: CopyProblem[] = [];
  if (text.includes(MIDDLE_DOT)) problems.push("middle dot");
  if (EMOJI.test(text)) problems.push("emoji");
  if (opts.emptyState && text.trim().endsWith(".")) problems.push("full stop");
  return problems;
}

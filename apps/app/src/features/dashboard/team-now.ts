// The seam Chat fills in Home's Team now (TV-H1, Chat's CH70; HW-23): each
// person's row carries Chat's "now" line (Active, Focusing, Away, a saved
// status such as "On vacation until Oct 20") beside Tasks' load. Tasks draws
// the row; Chat registers the hook that says the line. Until one is
// registered, rows show the load only.
//
// A hook rather than data, so Chat keeps its own reads and live updates
// (presence, saved statuses, the "focusing now" read of CH42/CH47) and the
// widget never learns more about a person than the line itself says. The tile
// calls it once and asks it per person; someone with nothing to say gets null.
// Registered from the widget's lazy chunk (team-now-lazy.tsx), before the body
// first renders, so the hook a body calls never changes between renders.

/** How the line reads: busy (Focusing, in a meeting), away (Away, out), or plain. */
export type TeamNowTone = "busy" | "away" | "plain";

/** One person's now line: `text` may give way (a task's title), `tail` never does ("until 11:30"). */
export type TeamNow = { text: string; tail: string; tone: TeamNowTone };

/** Chat's hook: the viewer's read of a workspace, asked per person. */
export type UseTeamNow = (workspaceId: string | null) => (userId: string) => TeamNow | null;

let hook: UseTeamNow | null = null;

/** Chat registers its "now" hook here (null takes it back). */
export function registerTeamNow(next: UseTeamNow | null): void {
  hook = next;
}

const nobody = () => null;
const useNoNow: UseTeamNow = () => nobody;

/** The registered hook, or one that says nothing for anyone. */
export function teamNowHook(): UseTeamNow {
  return hook ?? useNoNow;
}

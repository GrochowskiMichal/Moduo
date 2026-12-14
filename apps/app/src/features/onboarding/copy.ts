// Onboarding's words, from the copy table in
// .design/auth-onboarding/prototypes/round-4.html (rows O1, "O1 photo", O2,
// O3, "O5, O6", the trial line table and frames O2, O3, O5) and REPLAN call 34.
// Lines marked "agent's choice" are not in the table.

import type { MadeFor, TasksRole } from "@contracts/vocabularies";

export const YOU_COPY = {
  title: "What should we call you?",
  description: "Your teammates see this on tasks, comments and messages.",
  continue: "Continue",
  /** Agent's choice: the name field's accessible name and placeholder. */
  nameLabel: "Your name",
  /** Agent's choice: the photo button's accessible name (the prototype's tooltip). */
  addPhoto: "Add a photo",
  /** Agent's choice: the set photo's accessible name. */
  yourPhoto: "Your photo",
  cropTitle: "Position your photo",
  cropDescription: "Drag to move it. Zoom with the slider.",
  /** Agent's choice: the crop area's and slider's accessible names. */
  cropArea: "Photo position. Move it with the arrow keys.",
  zoom: "Zoom",
  cancel: "Cancel",
  usePhoto: "Use photo",
  changePhoto: "Change photo",
  removePhoto: "Remove photo",
  notAPhoto: "That file isn't a photo. Use a JPG, PNG or HEIC up to 10 MB.",
  /** From the spec's edge cases: the upload failed, the name is saved, onboarding goes on. */
  photoNotUploaded: "Your photo didn't upload. Add it in Settings.",
  /** Agent's choice: the name didn't save, so O1 stays. */
  nameNotSaved: "We couldn't save your name. Try again.",
} as const;

/** Agent's choice: the step bar's words for screen readers. */
export function stepLabel(step: number, count: number): string {
  return `Step ${step} of ${count}`;
}

/** O2, Who's it for (call 24a). */
export const WHO_COPY = {
  title: "Who's it for?",
  description: "You can change this later.",
  workspaceName: "Workspace name",
  continue: "Continue",
  /** Agent's choice: the workspace couldn't be made, so O2 stays. */
  notCreated: "We couldn't set up your workspace. Try again.",
} as const;

/** O2's tiles: each has a second line, so the three share a height. */
export const MADE_FOR_TILES: Record<MadeFor, { title: string; line: string }> = {
  solo: { title: "Just me", line: "For yourself" },
  duo: { title: "Two of us", line: "You and one more" },
  team: { title: "A team", line: "Three or more" },
};

/** O2's name, "[First name]'s workspace", until the person types over it. */
export function workspaceNameFor(name: string): string {
  const first = name.trim().split(/\s+/)[0];
  return first ? `${first}'s workspace` : "My workspace";
}

/** O3, What you'll run (calls 28a, 34a); O5 is its last-step form for just me. */
export const RUN_COPY = {
  title: "What will you run in Moduo?",
  description: "Your Home is set up to match.",
  continue: "Continue",
  start: "Start using Moduo",
  somethingElse: "Something else",
} as const;

/**
 * O3's six tiles in every column, worded by who it's for (call 34a). Frames
 * O3 (a team) and O5 (just me) draw the second lines; Two of us takes the
 * team's for work and just me's for the rest (agent's choice: no frame).
 */
export const ROLE_TILES: Record<TasksRole, Record<MadeFor, { title: string; line: string }>> = {
  client_work: {
    solo: { title: "Client work", line: "Freelance projects" },
    duo: { title: "Client work", line: "Clients, projects, deliverables" },
    team: { title: "An agency or studio", line: "Clients, projects, deliverables" },
  },
  founder: {
    solo: { title: "My own business", line: "Everything that keeps it running" },
    duo: { title: "Our business", line: "Everything that keeps it running" },
    team: { title: "A company or startup", line: "Everything that keeps it running" },
  },
  developer: {
    solo: { title: "Software", line: "Issues, bugs, releases" },
    duo: { title: "Software", line: "Issues, bugs, releases" },
    team: { title: "A software team", line: "Issues, bugs, releases" },
  },
  creator: {
    solo: { title: "Content", line: "Ideas, episodes, publishing" },
    duo: { title: "Content", line: "Ideas, episodes, publishing" },
    team: { title: "A content team", line: "Ideas, episodes, publishing" },
  },
  student: {
    solo: { title: "School or study", line: "Courses, assignments, exams" },
    duo: { title: "Studying together", line: "Courses, assignments, exams" },
    team: { title: "A class or study group", line: "Courses, assignments, exams" },
  },
  personal: {
    solo: { title: "My life outside work", line: "Home, plans, errands" },
    duo: { title: "Our home", line: "Home, plans, errands" },
    team: { title: "A club or community", line: "Events, members, plans" },
  },
};

/** The plan names the trial line uses (`start-trial`'s plan tiers). */
const TRIAL_PLAN_NAMES: Record<string, string> = { pro: "Pro", duo: "Duo", team: "Team" };

/**
 * The trial line on the last step (call 15a, the round-4 trial table):
 *   "You're on Pro for 14 days. No card needed." (Duo: "You're both on Duo…");
 *   "You're on Free." once the trial was used; nothing for founders, people
 *   already paying, or when the server didn't answer.
 */
export const TRIAL_COPY = {
  free: "You're on Free.",
  noCard: "No card needed.",
} as const;

export function trialPlanLine(plan: string, days: number): string | null {
  const name = TRIAL_PLAN_NAMES[plan];
  if (!name || days < 1) return null;
  const span = days === 1 ? "1 day" : `${days} days`;
  const who = plan === "duo" ? "You're both on" : "You're on";
  return `${who} ${name} for ${span}. ${TRIAL_COPY.noCard}`;
}

/**
 * O4 and O4b, Invite (calls 16a, 33a; the O4 copy row and the spec's edge
 * cases). Every invite is for one address: there's no copy-link control.
 */
export const INVITE_COPY = {
  title: { duo: "Invite the other person", team: "Invite your team" },
  addRow: "Add another, or paste a list",
  send: "Send invites",
  later: "Later",
  invalid: "Check this address",
  /** Agent's choice: an invite to this address is already pending; it isn't sent again. */
  alreadyInvited: "Already invited",
  /** Agent's choice: the rows' accessible name. */
  rowLabel: "Email address",
  /** Agent's choice: the server's seat check refused it and the limit isn't known. */
  noSeats: "There are no seats left on this plan.",
  /** Agent's choice: the server refused this one; the row stays to try again. */
  notSent: "We couldn't send this invite. Try again.",
} as const;

export function inviteDescription(workspace: string): string {
  return `They'll get an email from Moduo with a link to ${workspace}.`;
}

/** The button counts once more than one address is filled (spec, O4b). */
export function sendInvitesLabel(filled: number): string {
  return filled > 1 ? `Send ${filled} invites` : INVITE_COPY.send;
}

/** An address already in the workspace (spec edge cases): its row isn't sent. */
export function alreadyInLine(workspace: string): string {
  return `Already in ${workspace}`;
}

/**
 * The line once the plan's seats are full and the empty row goes away. The
 * Team trial's is the spec's ("The trial covers 10 people"); any other plan's
 * is the agent's choice, in the same words.
 */
export function seatsLine(limit: number, teamTrial: boolean): string {
  const people = limit === 1 ? "1 person" : `${limit} people`;
  return teamTrial ? `The trial covers ${people}` : `Your plan covers ${people}`;
}

/** Agent's choice: the toast once the invites have gone. */
export function invitesSentToast(count: number, address: string): string {
  return count === 1 ? `Invite sent to ${address}` : `${count} invites sent`;
}

/** O6 (call 40a): the trial is used, and the answer was two or a team. */
export const NEEDS_PLAN_COPY = {
  title: "Inviting needs Duo or Team",
  description:
    "You've used your free trial, so this workspace is on Free, which is for one person. You can invite people after you pick a plan.",
  seePlans: "See plans",
  alone: "Continue on my own",
} as const;

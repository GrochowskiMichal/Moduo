// The parity fixture (specs/native-visual-parity.md, NV-1): who, what and when
// the parity workspace holds. Data only; scripts/parity/sql.ts turns it into
// SQL and scripts/parity/seed.ts runs it on the local stack. Every date is
// fixed relative to PARITY_NOW, never today, and every id comes from a name
// (parityId), so a reseed gives the same rows and the scenes can name them.

// node:crypto, not Bun.CryptoHasher: the web capture (NV-2) reads this file under Node.
import { createHash } from "node:crypto";

export const PARITY_NOW = "2026-10-09T13:00:00Z";
export const PARITY_TZ = "Europe/Warsaw";
/** PARITY_NOW's date in PARITY_TZ (15:00 there). */
export const PARITY_TODAY = "2026-10-09";
/** Local-only: the stack check refuses anything but 127.0.0.1. */
export const PARITY_PASSWORD = "localparity";
export const PARITY_WORKSPACE = { name: "Parity", taskKey: "PAR" } as const;

export type PersonKey = "me" | "ana" | "ben";
export const PARITY_PEOPLE: ReadonlyArray<{ key: PersonKey; email: string; name: string }> = [
  { key: "me", email: "parity@moduo.local", name: "Pat Morgan" },
  { key: "ana", email: "parity-ana@moduo.local", name: "Ana Kowalska" },
  { key: "ben", email: "parity-ben@moduo.local", name: "Ben Ortiz" },
];
/** The person both apps sign in as. */
export const PARITY_USER = { email: PARITY_PEOPLE[0]!.email, password: PARITY_PASSWORD };

// ── the fixture ─────────────────────────────────────────────────────────────

type State = "backlog" | "todo" | "in_progress" | "done" | "wont_do";
type Level = "low" | "medium" | "high";

export type FixtureTask = {
  /** PAR-n, n its place in PARITY_FIXTURE.tasks (the workspace numbers them in order). */
  handle: string;
  title: string;
  /** A project's name, or "Inbox" (the parity person's). */
  project: string;
  state: State;
  parent?: string;
  assignee?: PersonKey;
  /** Who made it (default: the parity person); someone else's in the Inbox is triage. */
  owner?: PersonKey;
  priority?: Level;
  energy?: Level;
  /** Days from PARITY_TODAY. */
  due?: number;
  dueTime?: string;
  scheduled?: { day: number; time: string; minutes: number };
  tags?: string[];
  description?: string;
  rrule?: string;
  blockedBy?: string[];
  waiting?: { person: PersonKey } | { text: string };
  agent?: {
    state: "working" | "needs_you" | "ready" | "failed";
    note: string;
    step: number;
    steps: number;
  };
  attachments?: Array<{ name: string; mime: string; bytes: number }>;
  comments?: Array<{
    by: PersonKey;
    minutesAgo: number;
    body: string;
    reactions?: Array<{ by: PersonKey; emoji: string }>;
  }>;
  /** Minutes of tracked focus time, ending the given days before today. */
  tracked?: { minutes: number; daysAgo: number };
  queued?: boolean;
  /** Days before PARITY_TODAY it was completed (done only). */
  doneDaysAgo?: number;
  /** Days before PARITY_TODAY it was made. */
  createdDaysAgo: number;
  /** In Recently deleted. */
  deleted?: boolean;
};

type Spec = Omit<FixtureTask, "handle">;

const RICH_DESCRIPTION = [
  "## Goal",
  "",
  "Make the pricing page answer **one question**: which plan fits me? Today it takes three scrolls and a [comparison table](https://moduo.app/pricing) nobody reads.",
  "",
  "### Scope",
  "",
  "- New plan cards with the yearly toggle",
  "- A short FAQ under the cards",
  "  - billing in EUR and USD",
  "  - what happens when a trial ends",
  "- Remove the old comparison table",
  "",
  "1. Agree the copy with sales",
  "2. Ship behind the `pricing_v2` flag",
  "3. Measure sign-ups for two weeks",
  "",
  "> Keep the free plan visible: it is how most teams start.",
  "",
  "```ts",
  "const plan = choosePlan({ seats: 5, yearly: true });",
  "```",
].join("\n");

const SPECIAL: Spec[] = [
  // Website
  {
    title: "Redesign the pricing page",
    project: "Website",
    state: "in_progress",
    assignee: "me",
    priority: "high",
    energy: "high",
    due: 3,
    tags: ["design", "frontend"],
    description: RICH_DESCRIPTION,
    attachments: [
      { name: "pricing-brief.pdf", mime: "application/pdf", bytes: 248_000 },
      { name: "plan-cards.png", mime: "image/png", bytes: 412_000 },
    ],
    comments: [
      {
        by: "ana",
        minutesAgo: 60 * 26,
        body: "First pass of the plan cards is in Figma. The yearly toggle moves the prices, not the cards.",
      },
      {
        by: "ben",
        minutesAgo: 60 * 5,
        body: "Sales want the **Team** plan in the middle. @Ana Kowalska can we try that before Monday?",
        reactions: [
          { by: "ana", emoji: "👍" },
          { by: "me", emoji: "👍" },
        ],
      },
      { by: "me", minutesAgo: 45, body: "Agreed. I'll update the brief and the copy doc today." },
    ],
    tracked: { minutes: 95, daysAgo: 1 },
    queued: true,
    createdDaysAgo: 12,
  },
  {
    title: "Audit the current pricing copy",
    project: "Website",
    parent: "PAR-1",
    state: "done",
    assignee: "me",
    doneDaysAgo: 4,
    createdDaysAgo: 11,
  },
  {
    title: "Draft three layout options",
    project: "Website",
    parent: "PAR-1",
    state: "in_progress",
    assignee: "ana",
    due: 1,
    createdDaysAgo: 11,
  },
  {
    title: "Review the cards with sales",
    project: "Website",
    parent: "PAR-1",
    state: "todo",
    assignee: "ben",
    due: 5,
    createdDaysAgo: 11,
  },
  {
    title: "Fix broken links in the footer",
    project: "Website",
    state: "todo",
    assignee: "me",
    priority: "medium",
    due: -2,
    tags: ["bug"],
    queued: true,
    createdDaysAgo: 9,
  },
  {
    title: "Migrate the blog to the new CMS",
    project: "Website",
    state: "todo",
    assignee: "ben",
    blockedBy: ["PAR-7"],
    scheduled: { day: 1, time: "10:00", minutes: 60 },
    createdDaysAgo: 8,
  },
  {
    title: "Export posts from the old CMS",
    project: "Website",
    state: "in_progress",
    assignee: "me",
    agent: { state: "working", note: "Exporting 214 posts to Markdown", step: 2, steps: 5 },
    createdDaysAgo: 8,
  },
  {
    title: "Update the cookie banner",
    project: "Website",
    state: "todo",
    assignee: "me",
    due: 0,
    dueTime: "17:00",
    waiting: { person: "ana" },
    createdDaysAgo: 6,
  },
  {
    title: "Quarterly SEO report",
    project: "Website",
    state: "todo",
    assignee: "me",
    priority: "low",
    due: 14,
    rrule: "FREQ=MONTHLY;INTERVAL=3",
    createdDaysAgo: 30,
  },
  {
    title: "Remove the old landing pages",
    project: "Website",
    state: "wont_do",
    assignee: "ben",
    createdDaysAgo: 20,
  },
  {
    title: "Launch the new homepage",
    project: "Website",
    state: "done",
    assignee: "me",
    doneDaysAgo: 1,
    createdDaysAgo: 25,
  },
  {
    title: "Hero illustration",
    project: "Website",
    state: "backlog",
    tags: ["design"],
    createdDaysAgo: 15,
  },
  // Mobile app
  {
    title: "Offline mode for the task list",
    project: "Mobile app",
    state: "in_progress",
    assignee: "me",
    priority: "high",
    tags: ["frontend"],
    scheduled: { day: -2, time: "09:00", minutes: 120 },
    due: 6,
    tracked: { minutes: 140, daysAgo: 2 },
    queued: true,
    createdDaysAgo: 14,
  },
  {
    title: "Push notification settings",
    project: "Mobile app",
    state: "todo",
    assignee: "ana",
    energy: "medium",
    due: 2,
    createdDaysAgo: 10,
  },
  {
    title: "Crash on Android 15 when rotating",
    project: "Mobile app",
    state: "todo",
    assignee: "me",
    priority: "high",
    due: 0,
    tags: ["bug", "urgent"],
    queued: true,
    createdDaysAgo: 2,
  },
  {
    title: "App Store screenshots",
    project: "Mobile app",
    state: "todo",
    assignee: "ben",
    due: 9,
    waiting: { text: "Legal review" },
    createdDaysAgo: 7,
  },
  { title: "Dark mode polish", project: "Mobile app", state: "backlog", createdDaysAgo: 18 },
  {
    title: "Beta feedback round",
    project: "Mobile app",
    state: "done",
    assignee: "ana",
    doneDaysAgo: 3,
    createdDaysAgo: 21,
  },
  // Design system
  {
    title: "Tokens for density modes",
    project: "Design system",
    state: "in_progress",
    assignee: "me",
    due: 4,
    tags: ["design"],
    queued: true,
    createdDaysAgo: 10,
  },
  {
    title: "Button audit",
    project: "Design system",
    state: "todo",
    assignee: "ana",
    energy: "low",
    createdDaysAgo: 9,
  },
  {
    title: "Icon set refresh",
    project: "Design system",
    state: "todo",
    assignee: "ben",
    due: 12,
    createdDaysAgo: 9,
  },
  {
    title: "Document the menu primitive",
    project: "Design system",
    state: "backlog",
    createdDaysAgo: 16,
  },
  // Hiring
  {
    title: "Interview loop for the frontend role",
    project: "Hiring",
    state: "in_progress",
    assignee: "me",
    due: 1,
    rrule: "FREQ=WEEKLY;BYDAY=MO",
    createdDaysAgo: 20,
  },
  {
    title: "Write the job post",
    project: "Hiring",
    state: "done",
    assignee: "me",
    doneDaysAgo: 8,
    createdDaysAgo: 24,
  },
  {
    title: "Reference checks",
    project: "Hiring",
    state: "todo",
    assignee: "me",
    waiting: { person: "ben" },
    createdDaysAgo: 5,
  },
  {
    title: "Onboarding plan for the new hire",
    project: "Hiring",
    state: "todo",
    assignee: "ana",
    due: 20,
    createdDaysAgo: 5,
  },
  // Finance
  {
    title: "Send October invoices",
    project: "Finance",
    state: "todo",
    assignee: "me",
    priority: "high",
    energy: "low",
    due: 1,
    tags: ["customer"],
    createdDaysAgo: 3,
  },
  {
    title: "Reconcile Q3 expenses",
    project: "Finance",
    state: "in_progress",
    assignee: "ana",
    due: -1,
    createdDaysAgo: 9,
  },
  {
    title: "Renew the accounting software",
    project: "Finance",
    state: "todo",
    assignee: "me",
    due: 22,
    rrule: "FREQ=YEARLY",
    createdDaysAgo: 40,
  },
  {
    title: "Pay the cloud bill",
    project: "Finance",
    state: "done",
    assignee: "me",
    rrule: "FREQ=MONTHLY",
    doneDaysAgo: 2,
    createdDaysAgo: 35,
  },
  // Inbox (the parity person's)
  { title: "Call the venue about the offsite", project: "Inbox", state: "todo", createdDaysAgo: 1 },
  {
    title: "Read the design review notes",
    project: "Inbox",
    state: "todo",
    owner: "ana",
    assignee: "me",
    createdDaysAgo: 1,
  },
  {
    title: "Check the contract draft",
    project: "Inbox",
    state: "todo",
    owner: "ben",
    assignee: "me",
    due: 2,
    createdDaysAgo: 0,
  },
  { title: "Ideas for the newsletter", project: "Inbox", state: "todo", createdDaysAgo: 4 },
  // Legacy CMS (archived)
  {
    title: "Freeze content edits",
    project: "Legacy CMS",
    state: "done",
    assignee: "me",
    doneDaysAgo: 30,
    createdDaysAgo: 60,
  },
  { title: "Old plugin cleanup", project: "Legacy CMS", state: "todo", createdDaysAgo: 60 },
  // Recently deleted
  {
    title: "Old roadmap draft",
    project: "Website",
    state: "todo",
    deleted: true,
    createdDaysAgo: 40,
  },
];

const FILLER_VERBS = [
  "Review",
  "Ship",
  "Draft",
  "Plan",
  "Write",
  "Test",
  "Measure",
  "Prepare",
  "Update",
];
const FILLER_OBJECTS = [
  "the release notes",
  "the onboarding email",
  "the sign-up form",
  "the error states",
  "the team settings",
  "the docs sidebar",
  "the billing webhook",
  "the empty states",
  "the search results",
  "the calendar sync",
  "the weekly report",
];
const FILLER_PROJECTS = ["Website", "Mobile app", "Design system", "Hiring", "Finance"];
const FILLER_STATES: State[] = ["todo", "todo", "in_progress", "done", "backlog", "todo", "done"];
const FILLER_ASSIGNEES: Array<PersonKey | undefined> = ["me", "me", "ana", "ben", undefined];
const FILLER_PRIORITIES: Array<Level | undefined> = [undefined, "low", "medium", undefined, "high"];
const FILLER_TAGS = ["bug", "frontend", "design", "customer"];

/** 43 ordinary tasks: enough rows for long lists, groups and every week of Upcoming. */
function filler(): Spec[] {
  return Array.from({ length: 43 }, (_, i) => {
    const state = FILLER_STATES[i % FILLER_STATES.length]!;
    const open = state === "todo" || state === "in_progress";
    return {
      title: `${FILLER_VERBS[i % FILLER_VERBS.length]} ${FILLER_OBJECTS[i % FILLER_OBJECTS.length]}`,
      project: FILLER_PROJECTS[i % FILLER_PROJECTS.length]!,
      state,
      assignee: FILLER_ASSIGNEES[i % FILLER_ASSIGNEES.length],
      priority: FILLER_PRIORITIES[i % FILLER_PRIORITIES.length],
      energy: i % 8 === 3 ? "medium" : undefined,
      due: open && i % 3 === 0 ? (i % 19) - 3 : undefined,
      tags: i % 6 === 1 ? [FILLER_TAGS[((i / 6) % FILLER_TAGS.length) | 0]!] : undefined,
      doneDaysAgo: state === "done" ? 1 + (i % 9) : undefined,
      createdDaysAgo: 2 + (i % 28),
    };
  });
}

export const PARITY_FIXTURE = {
  areas: [
    { name: "Product", color: "blue" },
    { name: "Operations", color: "green" },
    { name: "Personal", color: "amber" },
  ],
  projects: [
    {
      name: "Website",
      area: "Product",
      color: "blue",
      lead: "me" as PersonKey,
      starts: -20,
      target: 21,
    },
    {
      name: "Mobile app",
      area: "Product",
      color: "violet",
      lead: "ana" as PersonKey,
      starts: -30,
      target: 45,
    },
    { name: "Design system", area: "Product", color: "pink" },
    { name: "Hiring", area: "Operations", color: "green" },
    { name: "Finance", area: "Operations", color: "amber" },
    { name: "Side project", area: "Personal", color: "teal" },
    { name: "Legacy CMS", area: "Product", color: "gray", archivedDaysAgo: 10 },
  ] as Array<{
    name: string;
    area?: string;
    color: string;
    lead?: PersonKey;
    starts?: number;
    target?: number;
    archivedDaysAgo?: number;
  }>,
  tags: [
    { name: "bug", color: "red" },
    { name: "design", color: "violet" },
    { name: "frontend", color: "blue" },
    { name: "customer", color: "teal" },
    { name: "urgent", color: "amber" },
  ],
  views: [
    {
      name: "Website board",
      scope: "project" as const,
      project: "Website",
      display: { layout: "board" },
    },
    // The board with lanes (NV-13): the same project, lanes by priority.
    {
      name: "Website lanes",
      scope: "project" as const,
      project: "Website",
      display: { layout: "board", boardLanes: "priority" },
    },
    { name: "My week", scope: "mine" as const, display: {} },
    // Every person's starter view (views.ts SEEDS.done_last_week), already made: both apps seed
    // it on a first open otherwise, and the server keeps one per person, workspace and seed.
    {
      name: "Done last week",
      scope: "all" as const,
      seed: "done_last_week",
      filters: [
        { dimension: "status", operator: "is", values: ["done"] },
        { dimension: "completed", operator: "is", values: ["last_week"] },
      ],
      display: { completed: "all" },
    },
  ] as Array<{
    name: string;
    scope: "all" | "mine" | "upcoming" | "project";
    project?: string;
    /** The starter view this is (task_views.seed), when it is one. */
    seed?: string;
    filters?: Array<{ dimension: string; operator: string; values: string[] }>;
    display: Record<string, unknown>;
  }>,
  tasks: [...SPECIAL, ...filler()].map((t, i): FixtureTask => ({ ...t, handle: `PAR-${i + 1}` })),
};

// ── ids ─────────────────────────────────────────────────────────────────────

/** A stable id for a fixture row: the same name gives the same id on every seed. */
export function parityId(kind: string, name: string): string {
  const h = createHash("md5").update(`moduo-parity:${kind}:${name}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}
export const PARITY_WORKSPACE_ID = parityId("workspace", PARITY_WORKSPACE.name);

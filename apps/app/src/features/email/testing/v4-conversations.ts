// The `v4` lab world's people and conversations (specs/mail-v4.md, MV4-2a), copied from
// `.design/email-v4/prototypes/final.html`: its `people`, `T` (the inbox), `ASIDE`, the
// places, the readers and `#search`. v4-fixture.ts turns them into the fixture mailbox;
// read its header for how dates and places work.

import type { MailMailboxRole } from "@contracts/mail";

import type { FixtureAccount } from "./fixture";

export const NW = "acc-northwind";
export const HOME = "acc-home";

/** The two accounts drawn in the left panel: the studio's Google account and Home. */
export const V4_ACCOUNTS: FixtureAccount[] = [
  {
    id: NW,
    address: "maciej@northwind.studio",
    displayName: "Northwind Studio",
    provider: "google_workspace",
    hue: 210,
  },
  {
    id: HOME,
    address: "maciej.g@mailbox.example",
    displayName: "Home",
    provider: "icloud",
    hue: 140,
  },
];

export type V4Person = {
  name: string;
  email: string;
  company?: string;
  role?: string;
  /** A no-reply or bulk sender: never offered as a contact. */
  automated?: boolean;
};

/** Everyone the frames name (Contacts stand-in: company and role as drawn). */
export const V4_PEOPLE = {
  me: { name: "Maciej", email: "maciej@northwind.studio" },
  ana: {
    name: "Ana Ruiz",
    email: "ana@fjordline.example",
    company: "Fjordline Ferries",
    role: "Marketing lead",
  },
  tom: {
    name: "Tomasz Nowak",
    email: "tomasz@northwind.studio",
    company: "Northwind Studio",
    role: "Designer, your team",
  },
  lena: {
    name: "Lena Park",
    email: "lena@northwind.studio",
    company: "Northwind Studio",
    role: "Producer, your team",
  },
  sam: {
    name: "Sam Oduya",
    email: "sam@harbourbank.example",
    company: "Harbour Bank",
    role: "Head of brand",
  },
  priya: {
    name: "Priya Raman",
    email: "priya@lumen.example",
    company: "Lumen Health",
    role: "Founder",
  },
  marco: {
    name: "Marco Bellini",
    email: "marco@bellini.photo",
    company: "Bellini Photo",
    role: "Photographer",
  },
  dana: {
    name: "Dana Whitfield",
    email: "dana@kestrel.example",
    company: "Kestrel Labs",
    role: "COO",
  },
  jonas: { name: "Jonas Berg", email: "jonas@fjordline.example", company: "Fjordline Ferries" },
  ines: { name: "Inês Duarte", email: "ines.duarte@mailbox.example" },
  alexandra: {
    name: "Alexandra Konstantinidou-Whitfield",
    email: "alexandra@kestrel.example",
    company: "Kestrel Labs",
    role: "Legal counsel",
  },
  oskar: {
    name: "Oskar Lind",
    email: "oskar@kestrel.example",
    company: "Kestrel Labs",
    role: "CFO",
  },
  mia: {
    name: "Mia Torres",
    email: "mia@kestrel.example",
    company: "Kestrel Labs",
    role: "Operations",
  },
  ruth: {
    name: "Ruth Okafor",
    email: "ruth@kestrel.example",
    company: "Kestrel Labs",
    role: "Procurement",
  },
  gh: { name: "GitHub", email: "notifications@github.example", automated: true },
  stripe: { name: "Stripe", email: "receipts@stripe.example", automated: true },
  linear: { name: "Linear", email: "updates@linear.example", automated: true },
  fn: { name: "Field Notes", email: "hello@fieldnotes.example", automated: true },
  figma: { name: "Figma", email: "no-reply@figma.example", automated: true },
} satisfies Record<string, V4Person>;

export type V4PersonKey = keyof typeof V4_PEOPLE;

/** [days from the prototype's Tuesday, "h:mm"]. */
export type When = readonly [day: number, clock: string];

export type Msg = {
  from: V4PersonKey;
  at: When;
  body: string;
  /** The list's line; the body's first line of substance when absent. */
  snippet?: string;
  unread?: boolean;
  /** Recipients; a message from someone else goes to the account's own address. */
  to?: V4PersonKey[];
  cc?: V4PersonKey[];
  attachments?: { name: string; size: number }[];
  html?: string;
  trackers?: number;
};

export type Conv = {
  id: string;
  account: typeof NW | typeof HOME;
  role: MailMailboxRole;
  subject: string;
  messages: Msg[];
  invite?: boolean;
  /** A List-Unsubscribe header: the classifier's Newsletters. */
  newsletter?: boolean;
  /** Auto-Submitted: the classifier's Notifications for senders without a no-reply name. */
  automated?: boolean;
  draft?: boolean;
  snoozedUntil?: When;
  followUpAt?: When;
  setAside?: boolean;
  newSender?: boolean;
};

const KB = 1024;
const MB = 1024 * KB;

const T1_LAST = [
  "Hi both,",
  "Could we see two more crops of the harbour shot before Friday? One square for social and one wide for the ferry terminal screens.",
  "Legal also needs the final copy by Thursday noon, so the launch date of 3 March holds if we get it to them in time.",
  "Thanks, Ana",
].join("\n\n");

const LENA_PLAN =
  "I drafted the plan for the junior designer role; can you look before Friday? The salary band is on page 2 and I'd like your view on the portfolio task, which I think is too long for a first round.";

const NEWSLETTER_HTML = [
  "<h2>The quiet power of a good brief</h2>",
  "<p>This week: how three studios write briefs clients actually read, and the one-page template they share.</p>",
  "<p>1. Start with the decision the work must support, not the deliverable.</p>",
  "<p>2. Name the person who signs off, by name.</p>",
].join("");

/** The subject of the 30-message conversation as `#reader-long` draws it. */
export const V4_LONG_SUBJECT =
  "Kestrel Labs × Northwind Studio: final scope, timeline, payment terms and the signed statement of work";

/** The same conversation's subject as `#long` draws it on the row. */
export const V4_LONG_SUBJECT_ROW = `${V4_LONG_SUBJECT} for the Q1 retainer`;

const LONG_LINES = [
  "Sharing the scope document with the three phases and their dates.",
  "Legal will want to read the usage rights section before anything else.",
  "Finance asks whether the invoices can follow the phases instead of the months.",
  "Here's the draft timeline: discovery in January, design in February, rollout in March.",
  "Can we confirm who signs off on each phase on your side?",
  "Adding Mia, who will run the rollout with the regional teams.",
  "The Nordic markets need print and out-of-home; digital is covered by the global deal.",
  "Our procurement team needs the statement of work as a PDF before signing.",
  "Moved the second review to the week of 15 December to fit the holidays.",
  "Payment terms: 30 days from invoice works for us.",
  "Tomasz can share the design milestones once the scope is settled.",
  "Updated the timeline with the extra review round.",
  "One more question on the usage terms for the trade show stands.",
];
const LONG_SENDERS: V4PersonKey[] = ["me", "alexandra", "oskar", "dana", "mia", "lena", "tom"];

/** 30 messages from 7 people: the first, 26 earlier, then the three `#reader-long` shows. */
function longMessages(): Msg[] {
  const earlier: Msg[] = Array.from({ length: 26 }, (_, i) => {
    const from = LONG_SENDERS[i % LONG_SENDERS.length]!;
    const minutes = 9 * 60 + ((i * 37) % 480);
    const clock = `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
    return {
      from,
      at: [-21 + Math.floor((i * 14) / 26), clock] as const,
      body: LONG_LINES[i % LONG_LINES.length]!,
      ...(from === "me" ? { to: ["dana"] as V4PersonKey[] } : {}),
    };
  });
  return [
    {
      from: "dana",
      at: [-22, "9:30"],
      body: "Kicking this off with the scope we agreed on Friday.",
    },
    ...earlier,
    {
      from: "lena",
      at: [-6, "15:10"],
      body: "Updated SOW attached with the Nordic usage terms.",
      attachments: [{ name: "Kestrel-SOW-v3.pdf", size: 1.1 * MB }],
    },
    { from: "tom", at: [-5, "11:25"], body: "Design side is fine with the timeline." },
    {
      from: "dana",
      at: [0, "10:59"],
      body: [
        "Following up on everyone's notes from the call: legal is fine with the usage terms as long as the Nordic rights are limited to print and out-of-home, and finance wants the second invoice moved to February.",
        "Alexandra Konstantinidou-Whitfield from our legal team is copied for the usage rights wording.",
      ].join("\n\n"),
      snippet:
        "Following up on everyone's notes: legal is fine with the usage terms as long as the Nordic rights are limited to print and out-of-home.",
      cc: ["alexandra", "oskar", "mia", "ruth", "lena", "tom"],
    },
  ];
}

export const CONVERSATIONS: Conv[] = [
  // ── The inbox: final.html's `T`, in the order `#simple` lists them ──
  {
    id: "v4:t1",
    account: NW,
    role: "inbox",
    subject: "Spring campaign: hero photos and the launch date",
    messages: [
      {
        from: "ana",
        at: [-11, "9:20"],
        body: "Kicking off the spring campaign: here's the brief and the dates we discussed.\n\nAna",
        cc: ["tom"],
      },
      {
        from: "tom",
        at: [-8, "16:05"],
        body: "First round of hero shots is in the shared folder. Three directions.\n\nTomasz",
        to: ["ana"],
        cc: ["me"],
      },
      {
        from: "ana",
        at: [-7, "11:30"],
        body: "We like the harbour direction. One note on the colours for print.\n\nAna",
        cc: ["tom"],
      },
      {
        from: "ana",
        at: [0, "10:42"],
        body: T1_LAST,
        snippet:
          "Could we see two more crops of the harbour shot before Friday? Legal also needs the final copy by Thursday noon.",
        cc: ["tom"],
      },
    ],
  },
  {
    id: "v4:n1",
    account: NW,
    role: "inbox",
    subject: "[moduo-site] Deploy preview ready for #212",
    messages: [
      {
        from: "gh",
        at: [0, "10:31"],
        unread: true,
        body: "The preview for “Update pricing copy” is ready.",
      },
    ],
  },
  {
    id: "v4:t2",
    account: NW,
    role: "inbox",
    subject: "Can we meet next week about the rebrand?",
    messages: [
      {
        from: "sam",
        at: [0, "10:15"],
        unread: true,
        body: "We'd love an hour with you and Tomasz to walk through the first concepts. When works?",
      },
    ],
  },
  {
    id: "v4:t3",
    account: NW,
    role: "inbox",
    subject: "Invitation: Lumen kickoff, Thu 27 Nov at 14:00",
    invite: true,
    messages: [
      {
        from: "priya",
        at: [0, "9:58"],
        unread: true,
        body: [
          "Priya Raman has invited you to Lumen kickoff.",
          "Agenda: goals for the first 90 days, the brand audit, who signs off. Join with Google Meet.",
        ].join("\n\n"),
        snippet: "Priya Raman invited you to Lumen kickoff. Google Meet.",
      },
    ],
  },
  {
    id: "v4:n2",
    account: NW,
    role: "inbox",
    subject: "Your receipt from Northwind Studio #3021",
    automated: true,
    messages: [{ from: "stripe", at: [0, "9:40"], body: "Amount paid €1,200.00" }],
  },
  {
    id: "v4:t4",
    account: NW,
    role: "inbox",
    subject: "Proposal for Q1 retainer",
    messages: [
      {
        from: "me",
        at: [-11, "17:40"],
        to: ["dana"],
        body: "Hi Dana,\n\nHere's the proposal for the Q1 retainer we talked about: two phases, a monthly rate, and the review rounds spelled out.\n\nMaciej",
      },
      {
        from: "dana",
        at: [-10, "9:05"],
        body: "Got it, thanks. I'll come back to you next week.\n\nDana",
      },
      {
        from: "me",
        at: [-7, "10:12"],
        to: ["dana"],
        body: "Hi Dana,\n\nA gentle nudge on the proposal: happy to walk your CFO through phase 2.\n\nMaciej",
      },
      {
        from: "tom",
        at: [-6, "14:30"],
        to: ["dana"],
        cc: ["me"],
        body: "Adding the phase 2 moodboard link so you can see the direction.\n\nTomasz",
      },
      {
        from: "dana",
        at: [-5, "16:50"],
        body: "Thanks for sending this over, reading it with our CFO.\n\nDana",
      },
      {
        from: "dana",
        at: [0, "9:12"],
        body: [
          "Thanks for the proposal. Two questions on the second phase before we sign:",
          "1. Is the rate for phase 2 fixed if the scope grows by one more product line?\n2. Can we add a third review round?",
          "Dana",
        ].join("\n\n"),
        snippet: "Thanks for the proposal. Two questions on the second phase before we sign.",
      },
    ],
  },
  {
    id: "v4:t7",
    account: HOME,
    role: "inbox",
    subject: "Saturday climbing: still on?",
    messages: [
      {
        from: "ines",
        at: [-2, "19:10"],
        body: "Are we still on for climbing this Saturday?",
      },
      { from: "me", at: [-2, "20:02"], to: ["ines"], body: "Yes! Same gym as last time?" },
      {
        from: "ines",
        at: [0, "8:40"],
        unread: true,
        body: "The gym opens at 9. I can bring the spare harness if you need it.",
      },
    ],
  },
  {
    id: "v4:n3",
    account: NW,
    role: "inbox",
    subject: "3 issues assigned to you",
    automated: true,
    messages: [
      {
        from: "linear",
        at: [0, "8:05"],
        unread: true,
        body: "NW-88 Fjordline: export print sizes, and 2 more",
      },
    ],
  },
  {
    id: "v4:r1",
    account: HOME,
    role: "inbox",
    subject: "The quiet power of a good brief",
    newsletter: true,
    messages: [
      {
        from: "fn",
        at: [0, "7:00"],
        unread: true,
        body: "This week: how three studios write briefs clients actually read, and the one-page template they share.\n\n1. Start with the decision the work must support, not the deliverable.\n\n2. Name the person who signs off, by name.",
        snippet: "This week: how three studios write briefs clients actually read.",
        html: NEWSLETTER_HTML,
        trackers: 2,
      },
    ],
  },
  {
    id: "v4:t5",
    account: NW,
    role: "inbox",
    subject: "Invoice 2026-114 for the Fjordline shoot",
    messages: [
      {
        from: "marco",
        at: [-1, "16:20"],
        body: "Hi Maciej,\n\nAttached is the invoice for the two-day shoot, due in 14 days.\n\nThanks,\nMarco",
        snippet: "Attached is the invoice for the two-day shoot, due in 14 days.",
        attachments: [{ name: "Invoice-2026-114.pdf", size: 240 * KB }],
      },
    ],
  },
  {
    id: "v4:t6",
    account: NW,
    role: "inbox",
    subject: "Friday: the hiring plan",
    messages: [
      {
        from: "me",
        at: [-4, "10:00"],
        to: ["lena"],
        body: "Lena, could you draft the hiring plan for the junior designer role?",
      },
      {
        from: "lena",
        at: [-1, "11:05"],
        body: LENA_PLAN,
        snippet: "I drafted the plan for the junior designer role; can you look before Friday?",
      },
    ],
  },
  {
    id: "v4:n4",
    account: NW,
    role: "inbox",
    subject: "Tomasz commented on Fjordline / Hero",
    messages: [{ from: "figma", at: [-1, "9:30"], body: "“Prefer the warmer crop for print.”" }],
  },

  // ── Set aside (`#set-aside`): the frame's three cards, copied out of the inbox ──
  {
    id: "v4:a1",
    account: NW,
    role: "inbox",
    setAside: true,
    subject: "Can we meet next week about the rebrand?",
    messages: [
      {
        from: "sam",
        at: [-1, "15:40"],
        body: "We'd love an hour with you and Tomasz to walk through the first concepts. When works?",
      },
    ],
  },
  {
    id: "v4:a2",
    account: NW,
    role: "inbox",
    setAside: true,
    subject: "Friday: the hiring plan",
    messages: [{ from: "lena", at: [-1, "11:00"], body: LENA_PLAN }],
  },
  {
    id: "v4:a3",
    account: NW,
    role: "inbox",
    setAside: true,
    subject: "Invoice 2026-114 for the Fjordline shoot",
    messages: [
      {
        from: "marco",
        at: [-1, "10:30"],
        body: "Attached is the invoice for the two-day shoot, due in 14 days.",
        attachments: [{ name: "Invoice-2026-114.pdf", size: 240 * KB }],
      },
    ],
  },

  // ── Snoozed (`#snoozed`): Marco's invoice back tomorrow, Lena's plan on Monday ──
  {
    id: "v4:s1",
    account: NW,
    role: "inbox",
    snoozedUntil: [1, "9:00"],
    subject: "Invoice 2026-114 for the Fjordline shoot",
    messages: [
      {
        from: "marco",
        at: [-1, "16:15"],
        body: "Attached is the invoice for the two-day shoot, due in 14 days.",
        attachments: [{ name: "Invoice-2026-114.pdf", size: 240 * KB }],
      },
    ],
  },
  {
    id: "v4:s2",
    account: NW,
    role: "inbox",
    snoozedUntil: [6, "9:00"],
    subject: "Friday: the hiring plan",
    messages: [{ from: "lena", at: [-1, "11:02"], body: LENA_PLAN }],
  },

  // ── Drafts (`#drafts`): the agent's reply to Sam and yours to Ana ──
  {
    id: "v4:d1",
    account: NW,
    role: "drafts",
    draft: true,
    subject: "Re: Can we meet next week about the rebrand?",
    messages: [
      {
        from: "me",
        at: [0, "9:16"],
        to: ["sam"],
        body: "Hi Sam, happy to meet. Tuesday or Wednesday morning works for us…",
      },
    ],
  },
  {
    id: "v4:d2",
    account: NW,
    role: "drafts",
    draft: true,
    subject: "Re: Spring campaign: hero photos and the launch date",
    messages: [
      {
        from: "me",
        at: [0, "10:50"],
        to: ["ana"],
        body: "Hi Ana, two crops attached: square for social…",
      },
    ],
  },

  // ── Sent (`#sent`, `#sent-late`) and the follow-ups (2a:places-follow) ──
  {
    id: "v4:se1",
    account: NW,
    role: "sent",
    subject: "Re: Invoice 2026-114 for the Fjordline shoot",
    messages: [
      {
        from: "me",
        at: [0, "9:40"],
        to: ["marco"],
        body: "Hi Marco,\n\nPaid today, thanks for the quick turnaround on the shoot.\n\nMaciej",
        snippet: "Paid today, thanks for the quick turnaround.",
      },
    ],
  },
  {
    id: "v4:se2",
    account: NW,
    role: "sent",
    subject: "Monthly report for October",
    messages: [
      {
        from: "me",
        at: [-1, "10:00"],
        to: ["ana"],
        body: "Here's October's report for the Fjordline account.",
      },
    ],
  },
  {
    id: "v4:f1",
    account: NW,
    role: "sent",
    followUpAt: [0, "0:00"],
    subject: "Harbour Bank brief: the three directions",
    messages: [
      {
        from: "me",
        at: [-7, "15:00"],
        to: ["sam"],
        body: "Here are the three directions we talked about.",
      },
    ],
  },
  {
    id: "v4:f2",
    account: NW,
    role: "sent",
    followUpAt: [2, "9:00"],
    subject: "Lumen: the audit plan",
    messages: [
      {
        from: "me",
        at: [-4, "11:20"],
        to: ["priya"],
        body: "The plan for the first two weeks.",
      },
    ],
  },

  // ── Follow-ups' Suggested (call 163): you wrote last, no reply for days, no reminder.
  // In Archive (Done after writing), so the Inbox and `#sent` stay as drawn. ──
  {
    id: "v4:fs1",
    account: NW,
    role: "archive",
    subject: "Bellini Photo: the April shoot quote",
    messages: [
      {
        from: "me",
        at: [-5, "14:20"],
        to: ["marco"],
        body: "Hi Marco,\n\nCould you send the quote for the April shoot by Friday?\n\nMaciej",
        snippet: "Could you send the quote for the April shoot by Friday?",
      },
    ],
  },
  {
    id: "v4:fs2",
    account: NW,
    role: "archive",
    subject: "Kestrel: the onboarding checklist",
    messages: [
      {
        from: "oskar",
        at: [-6, "10:05"],
        cc: ["mia"],
        body: "Can you share the checklist before we start?",
      },
      {
        from: "me",
        at: [-4, "16:30"],
        to: ["oskar"],
        cc: ["mia"],
        body: "Here it is. Tell me which steps you want us to take on.",
      },
    ],
  },

  // ── New senders (`#new-senders`, `#unknown`): Jonas waits for Allow or Block ──
  {
    id: "v4:j1",
    account: NW,
    role: "inbox",
    newSender: true,
    subject: "Terminal screens: exact pixel sizes",
    messages: [
      {
        from: "jonas",
        at: [0, "10:05"],
        body: "Hi Maciej,\n\nAna asked me to send the exact pixel sizes for the three terminal screens: 3840 × 1080 for the wide one, 1080 × 1920 for the two portrait ones.\n\nJonas",
        snippet: "Ana asked me to send the exact pixel sizes for the three terminal screens.",
      },
    ],
  },

  // ── Archive: the 30-message conversation (`#reader-long`) and `#search`'s results ──
  {
    id: "v4:x1",
    account: NW,
    role: "archive",
    subject: V4_LONG_SUBJECT,
    messages: longMessages(),
  },
  {
    id: "v4:q1",
    account: NW,
    role: "archive",
    subject: "Contract for phase 2",
    messages: [
      {
        from: "ana",
        at: [-44, "11:00"],
        body: "Signed contract attached (PDF).",
        attachments: [{ name: "Contract-phase-2.pdf", size: 310 * KB }],
      },
    ],
  },
  {
    id: "v4:q2",
    account: NW,
    role: "archive",
    subject: "Re: Terminal screen specs",
    messages: [
      {
        from: "ana",
        at: [-48, "14:20"],
        body: "Specs for the three screens, PDF attached.",
        attachments: [{ name: "Terminal-screen-specs.pdf", size: 540 * KB }],
      },
    ],
  },
  {
    id: "v4:q3",
    account: NW,
    role: "archive",
    subject: "Spring campaign brief",
    messages: [
      {
        from: "ana",
        at: [-54, "10:05"],
        body: "Here's the brief as a PDF.",
        attachments: [{ name: "Fjordline-brief.pdf", size: 820 * KB }],
      },
    ],
  },
  {
    id: "v4:q4",
    account: NW,
    role: "archive",
    subject: "Invoice Fjordline phase 1",
    messages: [
      {
        from: "ana",
        at: [-55, "16:45"],
        body: "Paid, receipt attached.",
        attachments: [{ name: "Receipt-Fjordline-phase-1.pdf", size: 96 * KB }],
      },
    ],
  },
];

// ── Scenario conversations (MV4-2): added only when their lab state is on ─────

/** `v4,grouped` (`#grouped`, 2a:inbox-groupopen): three more GitHub notifications, so
 *  the grouped sender holds four. Read, so every count stays as `#default` draws it. */
const GROUPED: [id: string, subject: string, at: When][] = [
  ["v4:g2", "[moduo-site] Deploy preview ready for #211", [0, "9:02"]],
  ["v4:g3", "Review requested: Update pricing copy", [-1, "16:20"]],
  ["v4:g4", "Check failed: lint on #210", [-1, "11:05"]],
];
export const V4_GROUPED_EXTRA: Conv[] = GROUPED.map(([id, subject, at]) => ({
  id,
  account: NW,
  role: "inbox",
  subject,
  automated: true,
  messages: [{ from: "gh", at, body: "moduo-site, notifications@github.example" }],
}));

/** `v4,clear` (`#empty`): the Fjordline tab keeps one read booking notice. */
export const V4_CLEAR_EXTRA: Conv[] = [
  {
    id: "v4:n5",
    account: NW,
    role: "inbox",
    subject: "Your crossing on 12 December is confirmed",
    automated: true,
    messages: [
      { from: "jonas", at: [-1, "8:10"], body: "Booking FJ-20931: Oslo to Kiel, one cabin." },
    ],
  },
];

/** `v4,asideLong` (2a:aside-long): twenty-two more set aside, 25 in all; Dana and Priya
 *  come next as drawn, then older asks from the studio's people. */
const ASIDE_LONG_PEOPLE: V4PersonKey[] = ["ana", "tom", "lena", "sam", "marco", "dana", "priya"];
const ASIDE_LONG_ASKS = [
  "Can you look at the cover options?",
  "Quick check on the print run",
  "Shoot dates for January",
  "Your notes on the second draft",
  "Can we move Thursday's review?",
];
export const V4_ASIDE_LONG_EXTRA: Conv[] = [
  {
    id: "v4:a4",
    account: NW,
    role: "inbox",
    setAside: true,
    subject: "Re: Proposal for Q1 retainer",
    messages: [
      { from: "dana", at: [-1, "9:40"], body: "Two questions on the second phase before we sign." },
    ],
  },
  {
    id: "v4:a5",
    account: NW,
    role: "inbox",
    setAside: true,
    subject: "Brand audit: first notes",
    messages: [
      {
        from: "priya",
        at: [-1, "9:10"],
        body: "Here's what our board liked and didn't in the old identity.",
      },
    ],
  },
  ...Array.from({ length: 20 }, (_, i): Conv => ({
    id: `v4:a${i + 6}`,
    account: NW,
    role: "inbox",
    setAside: true,
    subject: `${ASIDE_LONG_ASKS[i % ASIDE_LONG_ASKS.length]} (${i + 1})`,
    messages: [
      {
        from: ASIDE_LONG_PEOPLE[i % ASIDE_LONG_PEOPLE.length]!,
        at: [-2 - Math.floor(i / 4), `${16 - (i % 4) * 2}:00`],
        body: "When you have a minute this week, a short answer is enough.",
      },
    ],
  })),
];

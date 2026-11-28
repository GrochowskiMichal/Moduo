// The Settings items the fixture engine's lab states read in place of the Settings mirror
// (specs/mail-v3.md MV-12): three custom tabs (the `investors` state), an alias per account
// plus one more on the work account (`alias`), `;;` snippets, and the `v4` world's saved
// searches. Each comes from a lab scenario in `localStorage["moduo:mail:fixture-scenario"]`;
// none is real Settings data.

import type { EmailSettingsItem } from "@/lib/runtime.types.email";

import type { FakeClassifyOptions } from "./fake-engine";
import { FIXTURE_ACCOUNTS } from "./fixture";
import { V4_LONG_SAVED_SEARCHES, V4_SAVED_SEARCHES } from "./v4-fixture";

export const FIXTURE_SETTINGS_SCENARIOS = ["customTabs", "aliases", "snippets"] as const;

/** Custom tabs over the fixture's correspondent domains, in position order. */
const CUSTOM_TABS = [
  { id: "ct-investors", name: "Investors", domains: ["client.test"] },
  { id: "ct-agency", name: "Agency", domains: ["agency.test"] },
  { id: "ct-uni", name: "University", domains: ["uni.test"] },
];

const SNIPPETS = [
  { name: "thanks", body: "Thanks {first name}, that works for me. I'll confirm by Friday." },
  { name: "intro", body: "Hi {first name}, great to meet you. Adding a few times below." },
];

const item = (
  id: string,
  kind: EmailSettingsItem["kind"],
  position: number,
  value: Record<string, unknown>,
): EmailSettingsItem => ({
  id,
  kind,
  position,
  value,
  updatedAt: "2026-11-03T09:00:00.000Z",
  deletedAt: null,
});

function aliasItems(): EmailSettingsItem[] {
  const own = FIXTURE_ACCOUNTS.map((a, i) =>
    item(`alias-${a.id}`, "alias", i, {
      accountId: a.id,
      address: a.address,
      name: "Mike",
      isDefault: true,
      signatureHtml: `<p>Mike · ${a.displayName}</p>`,
    }),
  );
  const extra = item("alias-hello", "alias", own.length, {
    accountId: "acc-work",
    address: "hello@moduo.test",
    name: "Moduo",
    isDefault: false,
    signatureHtml: "<p>The Moduo team</p>",
  });
  return [...own, extra];
}

/** The Settings items the scenario names, for the page's Settings reads in fixture mode. */
export function fixtureSettingsItems(scenario: readonly string[]): EmailSettingsItem[] {
  const on = new Set(scenario);
  const out: EmailSettingsItem[] = [];
  if (on.has("customTabs")) {
    CUSTOM_TABS.forEach((t, i) =>
      out.push(item(t.id, "custom_tab", i, { name: t.name, domains: t.domains })),
    );
  }
  if (on.has("aliases")) out.push(...aliasItems());
  if (on.has("snippets")) {
    SNIPPETS.forEach((s, i) => out.push(item(`snippet-${s.name}`, "snippet", i, s)));
  }
  // v4: the left panel's saved searches; Fjordline is a tab (6 a). `long` adds the
  // five more tabs and searches `#long` draws. The composer's aliases, `;;` snippets
  // and templates are the frames' (#reply, #snippets, #templates, 2a:composer-from).
  if (on.has("v4")) {
    out.push(...v4ComposerItems());
  }
  if (on.has("v4")) {
    const searches = on.has("long")
      ? [...V4_SAVED_SEARCHES, ...V4_LONG_SAVED_SEARCHES]
      : V4_SAVED_SEARCHES;
    searches.forEach((s, i) => {
      const tab = s.tab || (on.has("long") && s.id === "ss-invoices");
      out.push(item(s.id, "saved_search", i, { name: s.name, query: s.query, tab }));
    });
  }
  return out;
}

/** What the fixture engine classifies by for the scenario (the custom tabs' domains). */
export function fixtureClassify(scenario: readonly string[]): FakeClassifyOptions {
  if (!scenario.includes("customTabs")) return {};
  return {
    customTabs: CUSTOM_TABS.map((t) => ({ id: t.id, senders: [], domains: t.domains })),
  };
}

/** The v4 world's From addresses (2a:composer-from): the studio's address with its
 *  automatic Bcc (16 b, #new-email), the studio's hello@ alias and Home's address. */
const V4_ALIASES = [
  {
    id: "alias-v4-nw",
    accountId: "acc-northwind",
    address: "maciej@northwind.studio",
    name: "Maciej",
    isDefault: true,
    signatureHtml: "<p>Maciej<br>Northwind Studio</p>",
    autoBcc: ["log@crm.example"],
  },
  {
    id: "alias-v4-hello",
    accountId: "acc-northwind",
    address: "hello@northwind.studio",
    name: "Northwind Studio",
    isDefault: false,
    signatureHtml: "<p>The Northwind Studio team</p>",
  },
  {
    id: "alias-v4-home",
    accountId: "acc-home",
    address: "maciej.g@mailbox.example",
    name: "Maciej",
    isDefault: true,
    signatureHtml: "<p>Maciej</p>",
  },
];

/** `;;ter` offers these two (#snippets). */
const V4_SNIPPETS = [
  { name: "terms", body: "Payment terms, 14 days from the invoice date." },
  { name: "terminal", body: "Terminal screen sizes: 3 portrait screens, 1080 by 1920." },
  { name: "thanks", body: "Thanks {first name}, that works for me. I'll confirm by Friday." },
];

/** The template picker's list (#templates): three as drawn and one more. */
const V4_TEMPLATES = [
  {
    name: "Answer: proposal questions",
    body: "Hi {first name},\n\nThanks for your questions on the {topic}. Here's where we are:\n\n{status}",
  },
  {
    name: "Invoice reminder",
    subject: "Invoice {invoice}",
    body: "Hi {first name},\n\nA friendly reminder that invoice {invoice} is due this week. Thanks!",
  },
  {
    name: "New client onboarding",
    subject: "Welcome to Northwind Studio",
    body: "Hi {first name},\n\nWelcome aboard. Attached are our working agreement and the brief template.",
    files: [
      { filename: "working-agreement.pdf", size: 240_000 },
      { filename: "brief-template.docx", size: 61_000 },
    ],
  },
  {
    name: "Weekly status",
    body: "Hi all,\n\nThis week: {status}\n\nNext week: {next}",
  },
];

function v4ComposerItems(): EmailSettingsItem[] {
  return [
    ...V4_ALIASES.map((a, i) => {
      const { id, ...value } = a;
      return item(id, "alias", i, value);
    }),
    ...V4_SNIPPETS.map((sn, i) => item(`snippet-v4-${sn.name}`, "snippet", i, sn)),
    ...V4_TEMPLATES.map((t, i) => item(`template-v4-${i}`, "template", i, t)),
  ];
}

/**
 * The composer's cross-module stand-ins in the v4 world (MV4-4): the Contacts group
 * #new-email draws ("Fjordline team (3)"; Contacts has no groups API yet) and the
 * booking links `/book` offers (#book; Calendar has no list of them for Mail yet).
 */
export function v4ComposeWorld(scenario: readonly string[]): {
  groups: { id: string; name: string; members: { name: string; email: string }[] }[];
  bookingLinks: { id: string; name: string; url: string; detail: string }[];
} {
  if (!scenario.includes("v4")) return { groups: [], bookingLinks: [] };
  return {
    groups: [
      {
        id: "group-fjordline",
        name: "Fjordline team",
        members: [
          { name: "Ana Ruiz", email: "ana@fjordline.example" },
          { name: "Jonas Berg", email: "jonas@fjordline.example" },
          { name: "Mia Holm", email: "mia.holm@fjordline.example" },
        ],
      },
    ],
    bookingLinks: scenario.includes("noBookingLink")
      ? []
      : [
          {
            id: "book-rebrand",
            name: "Rebrand walkthrough",
            url: "https://moduo.app/b/northwind/rebrand",
            detail: "1 hour, next 2 weeks",
          },
          {
            id: "book-intro",
            name: "Intro call",
            url: "https://moduo.app/b/northwind/intro",
            detail: "30 minutes, next week",
          },
        ],
  };
}

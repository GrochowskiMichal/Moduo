// MV4-12a (AC62): Settings → Mail in Mail v4 holds every §14 section as #settings-mail
// draws it, with a reconnect (2a:settings-reconnect) and with no accounts
// (2a:settings-noacct); its words never say "·", "thread" or "this Mac".
import { afterEach, describe, expect, it, rstest } from "@rstest/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { DEFAULT_MAIL_BEHAVIOR } from "@/features/email/engine/behavior";
import type { EmailSettingsItem } from "@/lib/runtime.types.email";
import type { MailAccount } from "@/lib/runtime.types.mail-engine";

import { type MailPageV4, MailViewV4, type MailViewV4Props } from "./mail-view-v4";
import { sharedDepth, toV4Account } from "./model";
import { MailPagesV4 } from "./pages-v4";

const NOV_24 = new Date(2026, 10, 24, 9).getTime();

const account = (over: Partial<MailAccount>): MailAccount => ({
  id: "acc-northwind",
  address: "maciej@northwind.studio",
  displayName: "Northwind Studio",
  provider: "google_workspace",
  hue: 210,
  syncState: "idle",
  backfillProgress: null,
  lastError: null,
  historyDepth: "twoYears",
  ...over,
});

const NW = account({});
const HOME = account({
  id: "acc-home",
  address: "maciej.g@mailbox.example",
  displayName: "Home",
  provider: "icloud",
  historyDepth: "twoYears",
});

const item = (id: string, kind: EmailSettingsItem["kind"], value: Record<string, unknown>) =>
  ({
    id,
    kind,
    position: 0,
    value,
    updatedAt: "2026-11-01T00:00:00Z",
    deletedAt: null,
  }) as EmailSettingsItem;

const ITEMS = [
  item("a1", "alias", {
    accountId: NW.id,
    address: "maciej@northwind.studio",
    isDefault: true,
    autoBcc: ["log@crm.example"],
  }),
  item("a2", "alias", { accountId: NW.id, address: "hello@northwind.studio" }),
  item("a3", "alias", { accountId: HOME.id, address: "maciej.g@mailbox.example" }),
  item("r1", "rule", {
    conditions: [{ field: "from", value: "a@x.com" }],
    actions: [{ action: "skip_inbox" }],
  }),
  item("p1", "priority_person", { name: "Ana Ruiz", address: "ana@fjordline.example" }),
  item("b1", "blocked_sender", { address: "deals@promo.example" }),
  item("t1", "template", { name: "Invoice reminder", body: "Hi {first name}" }),
  item("s1", "snippet", { name: "terms", body: "14 days" }),
];

function setup(over: Partial<MailViewV4Props> = {}) {
  const props: MailViewV4Props = {
    loaded: true,
    accounts: [NW, HOME],
    items: ITEMS,
    behavior: DEFAULT_MAIL_BEHAVIOR,
    onDisplay: rstest.fn(),
    onScreener: rstest.fn(),
    modes: { [HOME.id]: "priority" },
    onMode: rstest.fn(),
    groupedNames: ["notifications@github.example", "github.example"],
    templates: 1,
    snippets: 1,
    bookingLink: "https://moduo.app/b/northwind/rebrand",
    computer: {
      depth: "twoYears",
      depths: ["threeMonths", "twelveMonths", "twoYears", "everything"],
      bytes: 3.2 * 1024 ** 3,
      onDepth: rstest.fn(),
      isDefault: true,
      onDefault: rstest.fn(),
    },
    onAgentsBodies: rstest.fn(),
    onOpen: rstest.fn(),
    onReconnect: rstest.fn(),
    onConnect: rstest.fn(),
    onOpenUrl: rstest.fn(),
    ...over,
  };
  const view = render(
    <TooltipProvider>
      <MailViewV4 {...props} />
    </TooltipProvider>,
  );
  return { props, view };
}

afterEach(cleanup);

const BANNED = /·|\bthreads?\b|this Mac/i;

describe("Settings → Mail, Mail v4 (#settings-mail)", () => {
  it("holds every section in the drawn order", () => {
    setup();
    const eyebrows = [
      "Accounts and aliases",
      "Display",
      "Notifications",
      "Writing",
      "Sorting",
      "On this computer",
      "Out of office",
    ];
    const text = document.body.textContent ?? "";
    let at = -1;
    for (const e of eyebrows) {
      const next = text.indexOf(e, at + 1);
      expect(next).toBeGreaterThan(at);
      at = next;
    }
    expect(screen.getByText("maciej@northwind.studio and hello@, Google")).toBeTruthy();
    expect(screen.getByText("maciej.g@mailbox.example, iCloud")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Connect another account" })).toBeTruthy();
    expect(
      screen.getByText("Full opens an email in place of the list; Split shows both"),
    ).toBeTruthy();
    expect(screen.getByText("One per address, 3 addresses")).toBeTruthy();
    expect(screen.getByText("Northwind Studio: Bcc log@crm.example")).toBeTruthy();
    expect(screen.getByText("1 template, 1 snippet")).toBeTruthy();
    expect(screen.getByText("moduo.app/b/northwind/rebrand, from Calendar")).toBeTruthy();
    expect(screen.getByText("New senders wait until you allow them")).toBeTruthy();
    expect(screen.getByText("1 rule")).toBeTruthy();
    expect(screen.getByText("Ana Ruiz")).toBeTruthy();
    expect(screen.getByText("notifications@github.example and github.example")).toBeTruthy();
    expect(screen.getByText("Last 2 years, 3.2 GB")).toBeTruthy();
    expect(screen.getByText("Open mailto: links in Moduo")).toBeTruthy();
    expect(screen.getByText("Moduo doesn't send automatic replies")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open Gmail settings" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(BANNED);
  });

  it("Display reads and writes the same three settings as the list's Display", () => {
    const { props } = setup();
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Layout" })).getByRole("radio", {
        name: "Split",
      }),
    );
    expect(props.onDisplay).toHaveBeenCalledWith({ layout: "split" });
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Density" })).getByRole("radio", {
        name: "Dense",
      }),
    );
    expect(props.onDisplay).toHaveBeenCalledWith({ density: "dense" });
  });

  it("notifications are per account: All, People, Priority people, None", () => {
    const { props } = setup({ priorityCounted: true });
    const home = screen.getByRole("radiogroup", { name: "Notifications for Home" });
    expect(
      within(home).getByRole("radio", { name: "Priority people" }).getAttribute("aria-checked"),
    ).toBe("true");
    // Northwind was never set: Priority people, the quiet default (call 132 b).
    const nw = screen.getByRole("radiogroup", { name: "Notifications for Northwind Studio" });
    expect(
      within(nw).getByRole("radio", { name: "Priority people" }).getAttribute("aria-checked"),
    ).toBe("true");
    fireEvent.click(within(nw).getByRole("radio", { name: "None" }));
    expect(props.onMode).toHaveBeenCalledWith(NW.id, "none");
  });

  it("an account nobody set reads People where the engine doesn't count Priority people", () => {
    setup();
    const nw = screen.getByRole("radiogroup", { name: "Notifications for Northwind Studio" });
    expect(within(nw).getByRole("radio", { name: "People" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    // A choice someone made stays as made.
    const home = screen.getByRole("radiogroup", { name: "Notifications for Home" });
    expect(
      within(home).getByRole("radio", { name: "Priority people" }).getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("agents can read email bodies: off by default, per account", () => {
    const { props } = setup({ accounts: [NW, { ...HOME, agentsReadBodies: true }] });
    expect(
      screen.getByText(
        "Northwind Studio is off: agents see senders, subjects and the short preview Moduo keeps for emails you linked",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Home is on: agents can read the text of its emails")).toBeTruthy();
    const sw = screen.getByRole("switch", {
      name: "Agents can read email bodies in Northwind Studio",
    });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    expect(props.onAgentsBodies).toHaveBeenCalledWith(NW.id, true);
  });

  it("2 years is off where the engine keeps only today's depths", () => {
    setup({
      computer: {
        depth: "twelveMonths",
        depths: ["threeMonths", "sixMonths", "twelveMonths", "everything"],
        bytes: null,
        onDepth: () => {},
        isDefault: false,
        onDefault: () => {},
      },
    });
    const group = screen.getByRole("radiogroup", { name: "History kept" });
    expect(
      (within(group).getByRole("radio", { name: "2 years" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getByText("Last year")).toBeTruthy();
  });

  it("Out of office links each provider once (S10)", () => {
    const { props } = setup({ accounts: [NW, HOME, account({ id: "acc-2", provider: "gmail" })] });
    expect(screen.getAllByRole("button", { name: "Open Gmail settings" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Open iCloud Mail" }));
    expect(props.onOpenUrl).toHaveBeenCalledWith("https://www.icloud.com/mail/");
  });

  it("History kept with accounts that differ: no segment on, and it says a choice sets all (S10)", () => {
    setup({
      computer: {
        depth: null,
        mixed: true,
        depths: ["threeMonths", "twelveMonths", "twoYears", "everything"],
        bytes: 3.2 * 1024 ** 3,
        onDepth: () => {},
        isDefault: false,
        onDefault: () => {},
      },
    });
    expect(screen.getByText("Differs by account, a choice here sets all, 3.2 GB")).toBeTruthy();
    const group = screen.getByRole("radiogroup", { name: "History kept" });
    expect(within(group).queryByRole("radio", { checked: true })).toBeNull();
  });

  it("on the web (no computer part) On this computer is left out", () => {
    setup({ computer: null });
    expect(screen.queryByText("On this computer")).toBeNull();
  });
});

describe("History kept across accounts (S10)", () => {
  it("one depth when every account keeps the same, else mixed", () => {
    expect(sharedDepth([NW, HOME])).toEqual({ depth: "twoYears", mixed: false });
    expect(sharedDepth([NW, { ...HOME, historyDepth: "threeMonths" }])).toEqual({
      depth: null,
      mixed: true,
    });
    expect(sharedDepth([])).toEqual({ depth: null, mixed: false });
  });
});

describe("2a:settings-reconnect and 2a:settings-noacct", () => {
  it("an account Google signed out says when, with Reconnect", () => {
    const { props } = setup({
      accounts: [account({ syncState: "reconnect", signedOutAtMs: NOV_24 }), HOME],
    });
    expect(screen.getByText("Needs reconnecting. Google signed Moduo out on 24 Nov.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reconnect" }));
    expect(props.onReconnect).toHaveBeenCalledWith(NW.id);
    // Manage stays: Remove from this computer is behind it (S10).
    expect(screen.getAllByRole("button", { name: /^Manage/ })).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Manage Northwind Studio" }));
    expect(props.onOpen).toHaveBeenCalledWith({ kind: "manage", accountId: NW.id });
  });

  it("no accounts: only the line and Connect an account", () => {
    const { props } = setup({ accounts: [] });
    expect(screen.getByText("No accounts on this computer")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Connect an account" }));
    expect(props.onConnect).toHaveBeenCalled();
    expect(screen.queryByText("Display")).toBeNull();
  });

  it("on the web, no accounts: they live in the desktop app, no Connect (S19)", () => {
    setup({ accounts: [], computer: null, web: true });
    expect(screen.getByText("Mail accounts live in the desktop app.")).toBeTruthy();
    expect(screen.queryByText("No accounts on this computer")).toBeNull();
    expect(screen.queryByRole("button", { name: /Connect/ })).toBeNull();
  });

  it("on the web with accounts: no Connect another account (S19)", () => {
    setup({ computer: null, web: true });
    expect(screen.queryByRole("button", { name: /Connect/ })).toBeNull();
  });

  it("says nothing about accounts before they are read", () => {
    setup({ accounts: [], loaded: false });
    expect(screen.queryByText("No accounts on this computer")).toBeNull();
  });
});

describe("the pages behind Manage and Edit", () => {
  const pages: MailPageV4[] = [
    { kind: "manage", accountId: NW.id },
    { kind: "signatures" },
    { kind: "autoBcc" },
    { kind: "templates" },
    { kind: "rules" },
    { kind: "priority" },
    { kind: "grouped" },
    { kind: "blocked" },
  ];

  function renderPage(page: MailPageV4, extra: Partial<Parameters<typeof MailPagesV4>[0]> = {}) {
    const actions = { add: rstest.fn(), update: rstest.fn(), remove: rstest.fn() };
    const account = { reconnect: rstest.fn(), remove: rstest.fn(), clearDownloaded: rstest.fn() };
    const onUngroup = rstest.fn();
    render(
      <TooltipProvider>
        <MailPagesV4
          page={page}
          onBack={() => {}}
          accounts={[NW, HOME]}
          items={ITEMS}
          actions={actions}
          ruleApply={null}
          grouped={[
            { key: "notifications@github.example", label: "notifications@github.example" },
            { key: "@github.example", label: "github.example" },
          ]}
          onUngroup={onUngroup}
          behavior={DEFAULT_MAIL_BEHAVIOR}
          onBehavior={() => {}}
          stats={[
            {
              accountId: NW.id,
              diskCapBytes: 2 * 1024 ** 3,
              mailBytes: 1024 ** 3,
              attachmentBytes: 0,
              messageCount: 1,
            },
          ]}
          account={account}
          {...extra}
        />
      </TooltipProvider>,
    );
    return { actions, account, onUngroup };
  }

  it("each page's words follow v4's", () => {
    for (const page of pages) {
      renderPage(page);
      expect(document.body.textContent).not.toMatch(BANNED);
      cleanup();
    }
  });

  it("Remove from this computer asks in the page first", () => {
    const { account } = renderPage({ kind: "manage", accountId: NW.id });
    fireEvent.click(screen.getByRole("button", { name: "Remove…" }));
    expect(account.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove Northwind Studio" }));
    expect(account.remove).toHaveBeenCalledWith(NW.id);
  });

  it("grouped senders: listed, and Ungroup unfolds one", () => {
    const { onUngroup } = renderPage({ kind: "grouped" });
    expect(screen.getByText("github.example")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ungroup github.example" }));
    expect(onUngroup).toHaveBeenCalledWith("@github.example");
  });

  it("Auto Bcc edits the address's own setting, keeping the rest of it", () => {
    const { actions } = renderPage({ kind: "autoBcc" });
    const field = screen.getByRole("textbox", { name: "Auto Bcc for maciej@northwind.studio" });
    fireEvent.change(field, { target: { value: "log@crm.example, archive@crm.example" } });
    fireEvent.blur(field);
    const [it, value] = actions.update.mock.calls[0] as [
      EmailSettingsItem,
      Record<string, unknown>,
    ];
    expect(it.id).toBe("a1");
    expect(value).toMatchObject({
      isDefault: true,
      autoBcc: ["log@crm.example", "archive@crm.example"],
    });
  });

  it("templates: create, rename and delete (asked in the page)", () => {
    const { actions } = renderPage({ kind: "templates" });
    fireEvent.click(screen.getByRole("button", { name: "New template" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Template name" }), {
      target: { value: "Thanks" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Template text" }), {
      target: { value: "Thanks {first name}" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add template" }));
    expect(actions.add).toHaveBeenCalledWith(
      "template",
      expect.objectContaining({ name: "Thanks", body: "Thanks {first name}" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit Invoice reminder" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Template name" }), {
      target: { value: "Invoice nudge" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(actions.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: "t1" }),
      expect.objectContaining({ name: "Invoice nudge", body: "Hi {first name}" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete Invoice reminder" }));
    expect(actions.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete Invoice reminder" }));
    expect(actions.remove).toHaveBeenCalledWith("t1");
  });
});

describe("MV4-12a review fixes", () => {
  function page(p: MailPageV4, over: Partial<Parameters<typeof MailPagesV4>[0]> = {}) {
    const actions = { add: rstest.fn(() => "new-rule"), update: rstest.fn(), remove: rstest.fn() };
    render(
      <TooltipProvider>
        <MailPagesV4
          page={p}
          onBack={() => {}}
          accounts={[NW, HOME]}
          items={ITEMS}
          actions={actions}
          ruleApply={null}
          grouped={[]}
          onUngroup={() => {}}
          behavior={DEFAULT_MAIL_BEHAVIOR}
          onBehavior={() => {}}
          stats={[]}
          account={{ reconnect: () => {}, remove: () => {} }}
          {...over}
        />
      </TooltipProvider>,
    );
    return actions;
  }

  it("an account that couldn't sync never reads Up to date on its page", () => {
    page(
      { kind: "manage", accountId: NW.id },
      {
        accounts: [
          account({ syncState: "error", lastError: "The server didn't answer in 30 seconds" }),
        ],
      },
    );
    expect(screen.getByText("Couldn't sync")).toBeTruthy();
    expect(screen.getByText("The server didn't answer in 30 seconds")).toBeTruthy();
    expect(screen.queryByText("Up to date")).toBeNull();
  });

  it("a new rule offers to apply itself to the mail on your computer", async () => {
    const ruleApply = { count: rstest.fn(async () => 3), apply: rstest.fn(), undo: rstest.fn() };
    page({ kind: "rules" }, { ruleApply: ruleApply as never });
    fireEvent.change(screen.getByRole("textbox", { name: "Condition value" }), {
      target: { value: "news@x.example" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add rule" }));
    expect(await screen.findByText("Also apply to the 3 already on your computer?")).toBeTruthy();
    expect(ruleApply.count).toHaveBeenCalledWith("new-rule");
    expect(document.body.textContent).not.toMatch(BANNED);
  });

  it("every removal on a page asks first", () => {
    const actions = page({ kind: "blocked" });
    fireEvent.click(screen.getByRole("button", { name: "Remove deals@promo.example" }));
    expect(actions.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove deals@promo.example" }));
    expect(actions.remove).toHaveBeenCalledWith("b1");
  });

  it("reads the web runtime's older account rows", () => {
    const row = toV4Account({
      id: "w1",
      email: "me@old.example",
      provider: "gmail",
      needsReauth: true,
    });
    expect(row).toMatchObject({
      address: "me@old.example",
      syncState: "reconnect",
      displayName: "",
    });
    setup({ accounts: [row] });
    expect(screen.getAllByText("me@old.example").length).toBeGreaterThan(0);
    expect(screen.getByText("Needs reconnecting. Google signed Moduo out.")).toBeTruthy();
  });
});

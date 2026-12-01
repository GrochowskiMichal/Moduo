// MV4-12a: Settings → Mail in Mail v4 wired to Mail's own sources. The flag picks the
// section (AC72); Display and the Screener share one path; a template or an Auto Bcc
// saved here reaches the open Mail page's mirror (the composer's picker and From);
// agents' body reading is set per account on the engine; grouped senders unfold; the
// left panel offers Reconnect for a signed-out account and opens the connect flow.
import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { readEmailPrefs } from "@/features/email/prefs";
import { createEmailSettingsMirror } from "@/features/email/settings/mirror";
import {
  announceEmailSettingsChanged,
  refreshOnSettingsChanged,
} from "@/features/email/settings/settings-changed";
import { mailStore } from "@/features/email/store/mail-store";
import { createFakeCompose } from "@/features/email/testing/fake-compose";
import { createFakeMailEngine } from "@/features/email/testing/fake-engine";
import { FIXTURE_NOW_MS, generateFixture } from "@/features/email/testing/fixture";
import { SignedIn, TEST_PERSON } from "@/features/email/testing/signed-in";
import { MailPage } from "@/features/email/ui/mail-page";
import { aliasesFromItems } from "@/features/email/ui/mail-page-wiring";
import {
  readGroupedSenders,
  resetGroupedSendersForTest,
} from "@/features/email/v4/grouped-senders";
import { templatesFromItems } from "@/features/email/v4/templates";
import { HotkeyScope } from "@/lib/hotkeys/scope";
import type { EmailSettingsItem } from "@/lib/runtime.types.email";

import { MailSection } from "../mail-section";
import { MailSectionV4 } from "./section-v4";

rs.mock("@/features/email/ui/email-connect-dialog", () => ({
  EmailConnectDialog: (p: { isReconnect?: { id: string } }) => (
    <div role="dialog" aria-label="Connect" data-reconnect-id={p.isReconnect?.id ?? ""} />
  ),
}));

const tick = () => act(async () => await new Promise((r) => setTimeout(r, 0)));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});
beforeEach(() => {
  window.localStorage.clear();
  resetGroupedSendersForTest();
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  mailStore.setState({ engine: null, accounts: [], counts: null });
});

async function mountV4(scenario: string[] = ["v4"]) {
  window.localStorage.setItem("moduo:mail:engine", "fixture");
  window.localStorage.setItem("moduo:mail:fixture-scenario", scenario.join(","));
  const engine = createFakeMailEngine({ scenario: scenario as never, now: () => Date.now() });
  mailStore.setState({
    engine,
    accounts: await engine.listAccounts(),
    counts: await engine.counts(),
  });
  render(
    <TooltipProvider>
      <SignedIn>
        <MailSectionV4 />
      </SignedIn>
    </TooltipProvider>,
  );
  await tick();
  await tick();
  return engine;
}

describe("the flag picks the section (AC72)", () => {
  it("off: today's Settings → Mail; on: v4's", async () => {
    render(
      <TooltipProvider>
        <SignedIn>
          <MailSection />
        </SignedIn>
      </TooltipProvider>,
    );
    expect(screen.getByText("Accounts, rules, snippets and how mail behaves.")).toBeTruthy();
    expect(document.querySelector("[data-mail-settings='v4']")).toBeNull();
    cleanup();
    window.localStorage.setItem("moduo:mail:v4", "1");
    render(
      <TooltipProvider>
        <SignedIn>
          <MailSection />
        </SignedIn>
      </TooltipProvider>,
    );
    await waitFor(() => expect(document.querySelector("[data-mail-settings='v4']")).toBeTruthy());
    expect(screen.queryByText("Accounts, rules, snippets and how mail behaves.")).toBeNull();
  });
});

describe("Settings → Mail on Mail's own sources", () => {
  it("Display and the Screener share one path: a Layout change holds after the Screener", async () => {
    await mountV4();
    const layout = screen.getByRole("radiogroup", { name: "Layout" });
    fireEvent.click(within(layout).getByRole("radio", { name: "Split" }));
    fireEvent.click(screen.getByRole("switch", { name: "Screener" }));
    expect(mailStore.getState().behavior).toMatchObject({ layout: "split", screener: true });
    expect(readEmailPrefs(TEST_PERSON).behavior).toMatchObject({ layout: "split", screener: true });
  });

  it("agents can read email bodies: off by default, set per account on the engine", async () => {
    const engine = await mountV4();
    const sw = screen.getByRole("switch", {
      name: "Agents can read email bodies in Northwind Studio",
    });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    await waitFor(() =>
      expect(
        mailStore.getState().accounts.find((a) => a.id === "acc-northwind")?.agentsReadBodies,
      ).toBe(true),
    );
    const accounts = await engine.listAccounts();
    expect(accounts.map((a) => a.agentsReadBodies)).toEqual([true, false]);
  });

  it("grouped senders: the per-person store, listed and ungrouped", async () => {
    await mountV4();
    expect(screen.getByText("notifications@github.example")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Edit grouped senders" }));
    fireEvent.click(screen.getByRole("button", { name: "Ungroup notifications@github.example" }));
    expect(readGroupedSenders(TEST_PERSON).senders).toEqual([]);
    expect(screen.getByText(/Nothing grouped yet/)).toBeTruthy();
  });

  it("a template made here is in the lab's items the composer's picker reads", async () => {
    await mountV4();
    const lab = await import("@/features/email/testing/fixture-settings-lab");
    fireEvent.click(screen.getByRole("button", { name: "Edit templates and snippets" }));
    fireEvent.click(screen.getByRole("button", { name: "New template" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Template name" }), {
      target: { value: "Thanks" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Template text" }), {
      target: { value: "Thanks {first name}" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add template" }));
    const names = templatesFromItems(lab.labSettingsItems(["v4"])).map((t) => t.name);
    expect(names).toContain("Thanks");
    lab.resetLabSettingsForTest();
  });

  it("reconnect: Settings says so and Reconnect opens the connect flow for that account", async () => {
    await mountV4(["v4", "reconnect"]);
    expect(
      screen.getByText(/^Needs reconnecting\. Google signed Moduo out on \d+ \w+\.$/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reconnect" }));
    await waitFor(() =>
      expect(
        screen.getByRole("dialog", { name: "Connect" }).getAttribute("data-reconnect-id"),
      ).toBe("acc-northwind"),
    );
  });
});

describe("a save reaches the open Mail page's mirror", () => {
  it("a template and an Auto Bcc saved in Settings reach the page's mirror at once", async () => {
    const rows = new Map<string, EmailSettingsItem>();
    let clock = 0;
    const port = {
      async listSettings({ since }: { since?: string | null } = {}) {
        return [...rows.values()].filter((r) => !since || r.updatedAt > since);
      },
      async upsertSetting(input: Pick<EmailSettingsItem, "id" | "kind" | "value" | "position">) {
        const row = {
          ...input,
          updatedAt: new Date(Date.UTC(2026, 10, 29, 0, 0, ++clock)).toISOString(),
          deletedAt: null,
        };
        rows.set(row.id, row);
        return row;
      },
      async deleteSetting() {
        return true;
      },
    };
    const settings = createEmailSettingsMirror({ port: port as never, storage: null, userId: "u" });
    const page = createEmailSettingsMirror({ port: port as never, storage: null, userId: "u" });
    const off = refreshOnSettingsChanged(page);
    await settings.upsert({
      id: "tpl-1",
      kind: "template",
      position: 0,
      value: { name: "Weekly status", body: "This week: {status}" },
    });
    await settings.upsert({
      id: "alias-1",
      kind: "alias",
      position: 0,
      value: { accountId: "acc-1", address: "me@x.example", autoBcc: ["log@crm.example"] },
    });
    announceEmailSettingsChanged();
    await waitFor(() => expect(page.items()).toHaveLength(2));
    expect(templatesFromItems(page.items()).map((t) => t.name)).toEqual(["Weekly status"]);
    expect(aliasesFromItems(page.items())[0]?.autoBcc).toEqual(["log@crm.example"]);
    off();
  });
});

describe("the left panel's reconnect mark (Assumption 17)", () => {
  it("a signed-out account offers Reconnect under its row, opening the connect flow", async () => {
    const engine = createFakeMailEngine({
      fixture: generateFixture({ messages: 120 }),
      now: () => FIXTURE_NOW_MS,
      scenario: ["reconnect"],
    });
    const accounts = await engine.listAccounts();
    const broken = accounts.find((a) => a.syncState === "reconnect")!;
    const { createMailStore } = await import("@/features/email/store/mail-store");
    const store = createMailStore({ engine, accounts, counts: await engine.counts() });
    render(
      <TooltipProvider>
        <HotkeyScope scope="email">
          <MailPage store={store} compose={createFakeCompose()} now={() => FIXTURE_NOW_MS} v4 />
        </HotkeyScope>
      </TooltipProvider>,
    );
    await tick();
    await tick();
    const line = document.querySelector<HTMLElement>(`[data-account-reconnect="${broken.id}"]`)!;
    expect(line.textContent).toContain("Needs reconnecting");
    fireEvent.click(within(line).getByRole("button", { name: "Reconnect" }));
    await waitFor(() =>
      expect(
        screen.getByRole("dialog", { name: "Connect" }).getAttribute("data-reconnect-id"),
      ).toBe(broken.id),
    );
  });
});

describe("on the web (S19)", () => {
  it("no mail engine on the web: accounts live in the desktop app, and nothing offers Connect", async () => {
    render(
      <TooltipProvider>
        <SignedIn>
          <MailSectionV4 />
        </SignedIn>
      </TooltipProvider>,
    );
    await tick();
    expect(screen.getByText("Mail accounts live in the desktop app.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Connect/ })).toBeNull();
  });
});

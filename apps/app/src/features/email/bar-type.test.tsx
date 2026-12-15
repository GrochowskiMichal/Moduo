// SN-10 · New: Email on the bar's shared top (AC29). ↵ hands Mail's composer the @ recipients
// and the subject; an empty line offers your templates (MV4-4); on the web, where Mail
// doesn't run, Email is greyed with the reason (Mail 59 b).

import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { Contact } from "../contacts/model";
import {
  barPrefill,
  onBarCompose,
  requestBarCompose,
  takeBarTemplate,
} from "./compose/bar-compose";
import type { MailtoPrefill } from "./compose/mailto";

const h = rs.hoisted(() => ({
  auth: { runtime: null as unknown, userId: "u-me" },
  workspace: {
    selectedWorkspaceId: "w1",
    modulePermissions: { tasks: "edit" },
    workspaces: [],
  },
  navigated: [] as unknown[],
  items: [] as unknown[],
}));

rs.mock("@tanstack/react-router", () => ({
  useNavigate: () => (to: unknown) => h.navigated.push(to),
}));
rs.mock("../../providers/auth-provider", () => ({ useAuth: () => h.auth }));
rs.mock("../../providers/workspace-provider", () => ({ useWorkspace: () => h.workspace }));
rs.mock("./settings/mirror", () => ({
  startEmailSettingsMirror: () => ({
    mirror: { subscribe: () => () => {}, items: () => h.items },
    stop: () => {},
  }),
}));
rs.mock("./settings/settings-changed", () => ({ refreshOnSettingsChanged: () => () => {} }));

import { NewBody } from "../../components/app/bar/new/new-body";
import type { BarTab } from "../../components/app/bar/scope";
import { addressLine, EmailNewBody, mailMatches, readEmailLine } from "./bar-type";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
});

const contact = (id: string, name: string, email: string): Contact =>
  ({ id, name, email, emails: [], deletedAt: null }) as unknown as Contact;

const TEMPLATE = {
  id: "t-intro",
  kind: "template",
  position: 1,
  deletedAt: null,
  value: { name: "Intro", subject: "Hello {first}", to: [], cc: [], body: "Hi {first}," },
};

/** What Mail's page got: the prefill, and the template its composer then takes. */
let opened: MailtoPrefill[] = [];
let stopMail: () => void = () => {};

beforeEach(() => {
  h.navigated = [];
  h.items = [TEMPLATE];
  h.auth.runtime = {
    contacts: {
      list: async () => ({
        contacts: [
          contact("c-ana", "Ana Kowalska", "ana@acme.com"),
          contact("c-adam", "Adam Nowak", "adam@nowak.pl"),
        ],
        companies: [],
        fieldDefs: [],
        truncated: [],
      }),
    },
  };
  opened = [];
  // Mail's page, already mounted: it takes each request as it comes.
  stopMail = onBarCompose((p) => opened.push(p));
});
afterEach(() => {
  stopMail();
  takeBarTemplate();
  cleanup();
  window.localStorage.clear();
});

const props = (over: Partial<Record<string, unknown>> = {}) => ({
  token: <span>Email</span>,
  tabsRow: <div>tabs</div>,
  draft: "",
  onDraftChange: () => {},
  onDone: rs.fn(),
  registerEscape: () => {},
  ...over,
});

const line = () => screen.getByRole("combobox") as HTMLInputElement;
const rows = () =>
  [...document.querySelectorAll('[role="option"]')].map((r) => r.textContent ?? "");
const pills = () => document.querySelector('[data-slot="bar-pills"]')?.textContent ?? "";

describe("the words", () => {
  it("reads typed addresses out of the subject", () => {
    expect(readEmailLine("bo@lind.se Lunch on Friday", new Set())).toEqual({
      addresses: ["bo@lind.se"],
      subject: "Lunch on Friday",
    });
    // A pill clicked keeps the address as words.
    expect(readEmailLine("bo@lind.se Lunch", new Set(["bo@lind.se"])).addresses).toEqual([]);
  });

  it("names people as Mail writes them, and matches a name's word or the address", () => {
    expect(addressLine({ name: "Ana Kowalska", email: "ana@acme.com" })).toBe(
      "Ana Kowalska <ana@acme.com>",
    );
    expect(addressLine({ name: "ana@acme.com", email: "ana@acme.com" })).toBe("ana@acme.com");
    const people = [
      { name: "Ana Kowalska", email: "ana@acme.com" },
      { name: "Bo Lind", email: "bo@lind.se" },
    ];
    expect(mailMatches(people, "kow").map((p) => p.email)).toEqual(["ana@acme.com"]);
    expect(mailMatches(people, "bo@").map((p) => p.email)).toEqual(["bo@lind.se"]);
  });
});

describe("↵ opens Mail's composer (AC29)", () => {
  it("with the @ recipients and the subject", async () => {
    const p = props();
    render(<EmailNewBody {...p} />);
    fireEvent.change(line(), { target: { value: "@ana" } });
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0]).toContain("ana@acme.com");
    // ↵ on a mention picks the person; then the rest is the subject.
    fireEvent.keyDown(line(), { key: "Enter" });
    await waitFor(() => expect(pills()).toContain("Ana Kowalska"));
    fireEvent.change(line(), { target: { value: "Contract draft bo@lind.se" } });
    fireEvent.keyDown(line(), { key: "Enter" });
    expect(opened).toEqual([
      {
        to: ["Ana Kowalska <ana@acme.com>", "bo@lind.se"],
        cc: [],
        bcc: [],
        subject: "Contract draft",
        body: "",
        inReplyTo: null,
      },
    ]);
    expect(h.navigated).toEqual([{ to: "/email" }]);
    expect(p.onDone).toHaveBeenCalled();
    // No template was asked for.
    expect(takeBarTemplate()).toBeNull();
  });

  it("@ana and a space picks Ana as you type", async () => {
    render(<EmailNewBody {...props()} />);
    await waitFor(() => expect(rows()).toHaveLength(1));
    fireEvent.change(line(), { target: { value: "@ana Hello" } });
    await waitFor(() => expect(pills()).toContain("Ana Kowalska"));
    expect(line().value).toBe("Hello");
  });

  it("an empty line offers your templates, and picking one opens it", async () => {
    render(<EmailNewBody {...props()} />);
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0]).toContain("Intro");
    expect(rows()[0]).toContain("1 blank");
    // ↵ with nothing highlighted is a blank email; ↓↵ takes the template.
    fireEvent.keyDown(line(), { key: "ArrowDown" });
    fireEvent.keyDown(line(), { key: "Enter" });
    expect(opened).toHaveLength(1);
    expect(takeBarTemplate()?.id).toBe("t-intro");
    // Once only.
    expect(takeBarTemplate()).toBeNull();
  });

  it("a click takes a template row, and the pointer passing over one doesn't highlight it", async () => {
    render(<EmailNewBody {...props()} />);
    await waitFor(() => expect(rows()).toHaveLength(1));
    const row = screen.getAllByRole("option")[0]!;
    fireEvent.pointerMove(row);
    expect(line().getAttribute("aria-activedescendant")).toBeNull();
    fireEvent.mouseDown(row);
    expect(opened).toHaveLength(1);
    expect(takeBarTemplate()?.id).toBe("t-intro");
  });

  it("a request Mail couldn't take within 15 s never opens later", () => {
    stopMail();
    const now = Date.now();
    const clock = rs.spyOn(Date, "now").mockReturnValue(now);
    requestBarCompose(barPrefill({ to: ["bo@lind.se"], cc: [], subject: "Late" }), null);
    clock.mockReturnValue(now + 16_000);
    stopMail = onBarCompose((p) => opened.push(p));
    clock.mockRestore();
    expect(opened).toEqual([]);
  });

  it("↵ with a mention that found nobody does nothing", async () => {
    const p = props();
    render(<EmailNewBody {...p} />);
    await waitFor(() => expect(rows()).toHaveLength(1));
    fireEvent.change(line(), { target: { value: "Hi @zzz" } });
    fireEvent.keyDown(line(), { key: "Enter" });
    // Nor one left earlier in the line, with words after it.
    fireEvent.change(line(), { target: { value: "Hi @zzz there" } });
    fireEvent.keyDown(line(), { key: "Enter" });
    expect(opened).toEqual([]);
    expect(p.onDone).not.toHaveBeenCalled();
  });

  it("templates go once you type", async () => {
    render(<EmailNewBody {...props()} />);
    await waitFor(() => expect(rows()).toHaveLength(1));
    fireEvent.change(line(), { target: { value: "Quick question" } });
    expect(rows()).toEqual([]);
  });
});

describe("where Mail runs (Mail 59 b)", () => {
  const tabs: BarTab[] = [
    { id: "home", n: 1, label: "Home", hidden: false },
    { id: "tasks", n: 2, label: "Tasks", hidden: false },
    { id: "email", n: 3, label: "Email", hidden: false },
  ];
  const renderNew = () =>
    render(
      <NewBody
        scope="email"
        second={false}
        query=""
        onQuery={() => {}}
        tabs={tabs}
        tabsRow={<div>tabs</div>}
        numberLabel={(n) => `⌘${n}`}
        request={null}
        openId={1}
        onPick={() => {}}
        onClose={() => {}}
        registerEscape={() => {}}
        onLineFocus={() => {}}
        foot={() => null}
      />,
    );

  it("is greyed on the web, with the reason", () => {
    renderNew();
    expect(document.body.textContent).toContain("Mail needs the desktop app");
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("opens where Mail runs", () => {
    window.localStorage.setItem("moduo:mail:engine", "fixture");
    renderNew();
    expect(line().getAttribute("aria-label")).toBe("Email");
  });
});

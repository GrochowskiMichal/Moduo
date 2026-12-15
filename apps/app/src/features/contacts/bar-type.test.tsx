// SN-10 · New: Person and Company on the bar's shared top. The duplicate guard lists the
// people and companies you can see (AC30): ↓↵ opens one instead, ↵ adds anyway. Adds hide
// once their part is set, and a view-only Contacts member gets the quiet note, not a line.

import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Toaster } from "sonner";

import { findCompanyDuplicates, findDuplicates, siteDomain } from "./dedupe";
import type { Company, Contact, ContactsModuleBundle } from "./model";

const WS = "w1";

const h = rs.hoisted(() => ({
  auth: { runtime: null as unknown, userId: "u-me" },
  workspace: {
    selectedWorkspaceId: "w1",
    modulePermissions: { tasks: "edit", contacts: "edit" } as Record<string, string>,
    workspaces: [],
  },
  opened: [] as unknown[],
  tagged: [] as unknown[],
}));

rs.mock("../../providers/auth-provider", () => ({ useAuth: () => h.auth }));
rs.mock("../../providers/workspace-provider", () => ({ useWorkspace: () => h.workspace }));
rs.mock("../spine/references/open", () => ({
  openReferenceFull: (ref: unknown) => h.opened.push(ref),
}));
rs.mock("../tags/store", () => ({
  createOrAttachByName: (_ctx: unknown, name: string, target: unknown) =>
    h.tagged.push({ name, target }),
}));

import { NewBody } from "../../components/app/bar/new/new-body";
import type { BarModuleId, BarTab } from "../../components/app/bar/scope";
import { CompanyNewBody, PersonNewBody, readCompanyLine, readPersonLine } from "./bar-type";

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

const contact = (id: string, name: string, over: Partial<Contact> = {}): Contact =>
  ({
    id,
    workspaceId: WS,
    ownerId: "u-me",
    name,
    email: null,
    emails: [],
    phone: null,
    phones: [],
    addresses: [],
    urls: [],
    dates: [],
    title: null,
    companyId: null,
    status: "",
    custom: {},
    isFavorite: false,
    notesInline: "",
    avatarUrl: null,
    createdAt: "",
    updatedAt: "",
    deletedAt: null,
    ...over,
  }) as Contact;

const company = (id: string, name: string, over: Partial<Company> = {}): Company => ({
  id,
  workspaceId: WS,
  ownerId: "u-me",
  name,
  domains: [],
  website: null,
  custom: {},
  notesInline: "",
  avatarUrl: null,
  createdAt: "",
  updatedAt: "",
  deletedAt: null,
  ...over,
});

let bundle: ContactsModuleBundle;
let api: {
  list: ReturnType<typeof rs.fn>;
  createContact: ReturnType<typeof rs.fn>;
  deleteContact: ReturnType<typeof rs.fn>;
  createCompany: ReturnType<typeof rs.fn>;
  deleteCompany: ReturnType<typeof rs.fn>;
};

beforeEach(() => {
  const acme = company("co-acme", "Acme", { domains: ["acme.com"], website: "acme.com" });
  bundle = {
    contacts: [
      contact("c-ana", "Ana Kowalska", { email: "ana@acme.com", companyId: "co-acme" }),
      contact("c-bo", "Bo Lind", { email: "bo@lind.se" }),
      contact("c-gone", "Ana Gone", { deletedAt: "2026-12-01" }),
    ],
    companies: [acme, company("co-north", "Northwind")],
    fieldDefs: [],
    truncated: [],
  };
  api = {
    list: rs.fn(async () => bundle),
    createContact: rs.fn(async (input: { name: string }) => contact("c-new", input.name)),
    deleteContact: rs.fn(async () => {}),
    createCompany: rs.fn(async (input: { name: string }) => company("co-new", input.name)),
    deleteCompany: rs.fn(async () => {}),
  };
  h.auth.runtime = { contacts: api };
  h.opened = [];
  h.tagged = [];
});
afterEach(() => {
  cleanup();
  h.workspace.modulePermissions = { tasks: "edit", contacts: "edit" };
});

const props = (over: Partial<Record<string, unknown>> = {}) => ({
  token: <span>Person</span>,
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
const adds = () => document.querySelector('[data-slot="bar-adds"]')?.textContent ?? "";

describe("reading the line", () => {
  it("takes the email, the phone and #tags out of a person's name", () => {
    expect(readPersonLine("Ana Kowalska ana@acme.com +48 600 100 200 #client")).toEqual({
      name: "Ana Kowalska",
      email: "ana@acme.com",
      phone: "+48 600 100 200",
      tags: ["client"],
    });
    // A pill clicked keeps its words in the name.
    expect(readPersonLine("Ana ana@acme.com", { email: true }).name).toBe("Ana ana@acme.com");
    // Too few digits isn't a phone.
    expect(readPersonLine("Room 101").phone).toBeNull();
  });

  it("takes the website out of a company's name", () => {
    expect(readCompanyLine("Acme https://www.acme.com/about #vendor")).toEqual({
      name: "Acme",
      website: "https://www.acme.com/about",
      tags: ["vendor"],
    });
    // A company named after its domain keeps it as the name too.
    expect(readCompanyLine("Booking.com")).toEqual({
      name: "Booking.com",
      website: "Booking.com",
      tags: [],
    });
    expect(readCompanyLine("https://www.Acme.com/about").name).toBe("Acme.com");
    expect(siteDomain("https://www.acme.com/about")).toBe("acme.com");
    expect(siteDomain("not a site")).toBeNull();
  });
});

describe("the duplicate guard (AC30)", () => {
  it("finds a person by email first, then by name, never a deleted one", () => {
    const people = [
      contact("a", "Ana Kowalska", { email: "ana@acme.com" }),
      contact("b", "Anastasia Moor"),
      contact("c", "Ana Gone", { deletedAt: "x" }),
    ];
    expect(findDuplicates({ name: "", email: "ANA@acme.com" }, people).map((c) => c.id)).toEqual([
      "a",
    ]);
    expect(findDuplicates({ name: "ana", email: null }, people).map((c) => c.id)).toEqual([
      "a",
      "b",
    ]);
    expect(findDuplicates({ name: "a", email: null }, people)).toEqual([]);
  });

  it("finds a company by its domain or its name", () => {
    const list = [company("a", "Acme", { domains: ["acme.com"] }), company("b", "Northwind")];
    expect(
      findCompanyDuplicates({ name: "Something", website: "www.acme.com" }, list).map((c) => c.id),
    ).toEqual(["a"]);
    expect(findCompanyDuplicates({ name: "north", website: null }, list).map((c) => c.id)).toEqual([
      "b",
    ]);
  });

  it("lists the people you can see that match, and ↓↵ opens one instead", async () => {
    const p = props({ draft: "Ana" });
    render(<PersonNewBody {...p} />);
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0]).toContain("Ana Kowalska");
    expect(rows()[0]).toContain("Acme, ana@acme.com");
    expect(rows()[0]).toContain("Open instead");
    // Nothing is highlighted until you go down; the pointer passing over a row doesn't.
    expect(line().getAttribute("aria-activedescendant")).toBeNull();
    fireEvent.pointerMove(document.querySelector('[role="option"]')!);
    expect(line().getAttribute("aria-activedescendant")).toBeNull();
    fireEvent.keyDown(line(), { key: "ArrowDown" });
    expect(line().getAttribute("aria-activedescendant")).toBe("bar-new-person-matches-0");
    fireEvent.keyDown(line(), { key: "Enter" });
    expect(h.opened).toEqual([{ type: "contact", id: "c-ana" }]);
    expect(api.createContact).not.toHaveBeenCalled();
    expect(p.onDone).toHaveBeenCalled();
  });

  it("↵ adds anyway, with the email and the tags; Undo deletes it", async () => {
    const p = props({ draft: "Ana Nowak ana.n@acme.com #client" });
    render(
      <>
        <PersonNewBody {...p} />
        <Toaster />
      </>,
    );
    await waitFor(() => expect(api.list).toHaveBeenCalled());
    fireEvent.keyDown(line(), { key: "Enter" });
    expect(api.createContact).toHaveBeenCalledWith({
      workspaceId: WS,
      name: "Ana Nowak",
      email: "ana.n@acme.com",
      phone: null,
      companyId: null,
    });
    expect(h.tagged.map((t) => (t as { name: string }).name)).toEqual(["client"]);
    expect(p.onDone).toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(api.deleteContact).toHaveBeenCalledWith({ workspaceId: WS, contactId: "c-new" }),
    );
  });

  it("a company's matches come from the companies you can see", async () => {
    render(<CompanyNewBody {...props({ token: <span>Company</span>, draft: "acme.com" })} />);
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0]).toContain("Acme");
    expect(rows()[0]).toContain("acme.com");
  });
});

describe("adds and making a company", () => {
  it("an email and a tag hide Email and Tags; Phone and Company stay", async () => {
    render(<PersonNewBody {...props({ draft: "Ola ola@x.pl #friend" })} />);
    await waitFor(() => expect(adds()).toContain("Phone"));
    expect(adds()).toContain("Company");
    expect(adds()).not.toContain("Email");
    expect(adds()).not.toContain("Tags");
    // A pill clicked keeps its words, and its add comes back.
    fireEvent.click(screen.getByRole("button", { name: /ola@x\.pl/ }));
    await waitFor(() => expect(adds()).toContain("Email"));
  });

  it("↵ makes a company with its website's domain", async () => {
    const p = props({ token: <span>Company</span>, draft: "Globex globex.io" });
    render(<CompanyNewBody {...p} />);
    await waitFor(() => expect(api.list).toHaveBeenCalled());
    expect(adds()).not.toContain("Website");
    fireEvent.keyDown(line(), { key: "Enter" });
    expect(api.createCompany).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: WS,
        name: "Globex",
        website: "globex.io",
        domains: ["globex.io"],
      }),
    );
  });

  it("⌘↵ adds and keeps the bar open, with an empty line", async () => {
    const p = props({ draft: "Kim" });
    render(<PersonNewBody {...p} />);
    await waitFor(() => expect(api.list).toHaveBeenCalled());
    fireEvent.keyDown(line(), { key: "Enter", metaKey: true });
    expect(api.createContact).toHaveBeenCalledTimes(1);
    expect(p.onDone).not.toHaveBeenCalled();
    expect(line().value).toBe("");
  });
});

describe("rights come from Contacts", () => {
  const tabs: BarTab[] = [
    { id: "home", n: 1, label: "Home", hidden: false },
    { id: "tasks", n: 2, label: "Tasks", hidden: false },
    { id: "contacts", n: 3, label: "Contacts", hidden: false },
  ];
  const renderNew = (scope: BarModuleId, second: boolean) =>
    render(
      <NewBody
        scope={scope}
        second={second}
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

  it("a view-only Contacts member gets the note for Person and Company, though Tasks is editable", () => {
    h.workspace.modulePermissions = { tasks: "edit", contacts: "view" };
    for (const second of [false, true]) {
      renderNew("contacts", second);
      expect(document.body.textContent).toContain("View only in Contacts");
      expect(screen.queryByRole("combobox")).toBeNull();
      cleanup();
    }
  });

  it("an editor gets the line", () => {
    renderNew("contacts", true);
    expect(screen.getByRole("combobox").getAttribute("aria-label")).toBe("Company");
  });
});

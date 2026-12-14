// G1: "Group the whole domain" never offers gmail.com and the like (a free-mail domain
// is everyone), as "Your team" reads domains (call 84).

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import {
  groupDomainFor,
  isCompanyDomain,
  readGroupedSenders,
  resetGroupedSendersForTest,
} from "./grouped-senders";
import { V4GroupHeader } from "./mail-list-header";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  resetGroupedSendersForTest();
});

function header(email: string) {
  render(
    <V4GroupHeader
      backLabel="Inbox"
      group={{ key: email, name: "Sam", email, domain: false, rows: [] }}
      onBack={() => {}}
      onDoneAll={() => {}}
      onUngroup={() => {}}
      onGroupDomain={() => {}}
      onOpenSettings={() => {}}
    />,
  );
  fireEvent.keyDown(screen.getByRole("button", { name: "More for this group" }), { key: "Enter" });
}

describe("Group the whole domain (G1)", () => {
  it("knows a company's domain from a free-mail one", () => {
    expect(isCompanyDomain("sam@gmail.com")).toBe(false);
    expect(isCompanyDomain("sam@outlook.com")).toBe(false);
    expect(isCompanyDomain("sam@northwind.example")).toBe(true);
  });

  it("isn't offered for a free-mail sender", () => {
    header("sam@gmail.com");
    expect(screen.queryByRole("menuitem", { name: /Group the whole domain/ })).toBeNull();
    // Ungroup is in the header itself, not under ⋯ (Mike's list 10).
    expect(screen.queryByRole("menuitem", { name: /Ungroup/ })).toBeNull();
    // The open menu hides the page from the accessibility tree; the button is behind it.
    screen.getByRole("button", { name: "Ungroup", hidden: true });
  });

  it("is offered for a company's sender", () => {
    header("sam@northwind.example");
    screen.getByRole("menuitem", { name: /Group the whole domain/ });
  });

  it("a free-mail domain is never grouped whole", () => {
    groupDomainFor("person-a", "sam@gmail.com");
    expect(readGroupedSenders("person-a").domains).toEqual([]);
    groupDomainFor("person-a", "sam@northwind.example");
    expect(readGroupedSenders("person-a").domains).toEqual(["northwind.example"]);
  });
});

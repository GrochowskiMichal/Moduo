// Reacting by keyboard (chat fixes D, U8): `+` opens the ⋯ menu with the
// quick reactions on top. They are menu items in one group: ←→ walk the row,
// ↑↓ leave it as one stop, Enter reacts.

import { afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";

import { message } from "../store/testing";
import { HoverToolbar, type MessageVerbs } from "./message-actions";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});
afterEach(cleanup);

const M = message(
  "00000000-0000-4000-8000-000000000001",
  "00000000-0000-4000-8000-0000000000c1",
  "2026-12-01T10:00:00Z",
  { body: "hello" },
);

function Menu({ v }: { v: MessageVerbs }) {
  const [open, setOpen] = useState(true);
  return (
    <HoverToolbar
      message={M}
      verbs={v}
      menuOpen={open}
      onMenuOpenChange={setOpen}
      menuWithReactions
      quickRow={["👍", "✅", "👀"]}
    />
  );
}

async function settle() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

const key = (k: string) => fireEvent.keyDown(document.activeElement as Element, { key: k });

describe("reacting by keyboard (U8)", () => {
  it("the quick reactions are menu items in one group", async () => {
    render(
      <Menu
        v={{
          onReact: rs.fn(),
          onReply: rs.fn(),
          onTask: rs.fn(),
          onCopyLink: rs.fn(),
          onMarkUnread: rs.fn(),
          onAnyEmoji: rs.fn(),
        }}
      />,
    );
    await settle();
    const group = screen.getByRole("group", { name: "Quick reactions" });
    expect(group.closest('[role="menu"]')).toBeTruthy();
    const items = Array.from(group.querySelectorAll('[role="menuitem"]')).map((el) =>
      el.getAttribute("aria-label"),
    );
    expect(items).toEqual(["React 👍", "React ✅", "React 👀", "Any emoji"]);
  });

  it("←→ walk the row, ↓ leaves it as one stop, Enter reacts", async () => {
    const onReact = rs.fn();
    render(
      <Menu
        v={{
          onReact,
          onReply: rs.fn(),
          onTask: rs.fn(),
          onCopyLink: rs.fn(),
          onMarkUnread: rs.fn(),
        }}
      />,
    );
    await settle();
    const first = screen.getByRole("menuitem", { name: "React 👍" });
    first.focus();
    key("ArrowRight");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "React ✅" }));
    key("ArrowRight");
    key("ArrowRight");
    // Wraps round within the row.
    expect(document.activeElement).toBe(first);
    key("ArrowLeft");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "React 👀" }));
    key("ArrowDown");
    // Past the whole row (Customize… is absent here): the menu's first verb.
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: /^Reply/ }));
    key("ArrowUp");
    await settle();
    expect(
      screen.getByRole("group", { name: "Quick reactions" }).contains(document.activeElement),
    ).toBe(true);
    // ↓ from the row's first emoji (not only its last) leaves the row, after
    // Radix's own deferred focus has had its turn too.
    first.focus();
    key("ArrowDown");
    await settle();
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: /^Reply/ }));
    key("ArrowUp");
    await settle();
    expect(
      screen.getByRole("group", { name: "Quick reactions" }).contains(document.activeElement),
    ).toBe(true);
    first.focus();
    key("ArrowRight");
    await settle();
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "React ✅" }));
    (document.activeElement as HTMLElement).blur();
    screen.getByRole("menuitem", { name: "React ✅" }).focus();
    key("Enter");
    await settle();
    expect(onReact).toHaveBeenCalledWith("✅");
  });
});

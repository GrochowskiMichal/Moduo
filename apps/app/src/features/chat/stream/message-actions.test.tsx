// The hover toolbar and the ⋯ menu: where focus goes after a verb, and where
// right-click leaves the browser's own menu alone (chat fixes A, items 8 and 13).

import { afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";

import { message } from "../store/testing";
import {
  hoverFromMove,
  HoverToolbar,
  keepsNativeMenu,
  type MessageVerbs,
  toolbarRow,
} from "./message-actions";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});
afterEach(cleanup);

const C = "00000000-0000-4000-8000-0000000000c1";
const M = message("00000000-0000-4000-8000-000000000001", C, "2026-12-01T10:00:00Z", {
  body: "hello",
});

function verbs(extra: Partial<MessageVerbs> = {}): MessageVerbs {
  return {
    onReact: rs.fn(),
    onReply: rs.fn(),
    onTask: rs.fn(),
    onCopyLink: rs.fn(),
    onMarkUnread: rs.fn(),
    ...extra,
  };
}

function Toolbar({ v }: { v: MessageVerbs }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <HoverToolbar
        message={M}
        verbs={v}
        menuOpen={open}
        onMenuOpenChange={setOpen}
        menuWithReactions={false}
        quickRow={["👍", "✅", "👀"]}
      />
      <input aria-label="Composer" />
    </>
  );
}

async function settle() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe("⋯ menu focus (item 8)", () => {
  it("Reply keeps focus where it went (the composer), not on ⋯", async () => {
    // Lexical focuses its editor after the update commits, not in the click:
    // by then the menu has closed (the bug: ⋯ took focus back after it).
    const onReply = rs.fn(() =>
      queueMicrotask(() => (screen.getByLabelText("Composer") as HTMLElement).focus()),
    );
    render(<Toolbar v={verbs({ onReply })} />);
    await settle();
    fireEvent.click(screen.getByRole("menuitem", { name: /Reply/ }));
    await settle();
    expect(onReply).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByLabelText("Composer"));
    expect(document.activeElement).not.toBe(screen.getByRole("button", { name: "More actions" }));
  });

  it("a verb that stays here (Copy link) hands focus back to ⋯", async () => {
    render(<Toolbar v={verbs()} />);
    await settle();
    fireEvent.click(screen.getByRole("menuitem", { name: /Copy link/ }));
    await settle();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "More actions" }));
  });
});

describe("Copy text and Forward to… (call 10)", () => {
  it("both sit in ⋯ and run their verbs", async () => {
    const onCopyText = rs.fn();
    const onForward = rs.fn();
    render(<Toolbar v={verbs({ onCopyText, onForward })} />);
    await settle();
    fireEvent.click(screen.getByRole("menuitem", { name: /Copy text/ }));
    expect(onCopyText).toHaveBeenCalledTimes(1);
  });

  it("Forward to… opens its dialog", async () => {
    const onForward = rs.fn();
    render(<Toolbar v={verbs({ onForward })} />);
    await settle();
    fireEvent.click(screen.getByRole("menuitem", { name: /Forward to…/ }));
    expect(onForward).toHaveBeenCalledTimes(1);
  });

  it("no verb, no item", async () => {
    render(<Toolbar v={verbs()} />);
    await settle();
    expect(screen.queryByRole("menuitem", { name: /Forward to…/ })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: /Copy text/ })).toBeNull();
  });
});

describe("right-click keeps the browser's menu (item 13)", () => {
  const inside = (html: string, selector: string) => {
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    const el = host.querySelector(selector);
    return { el, done: () => host.remove() };
  };

  it("in the edit box, on a link and in a field", () => {
    for (const [html, selector] of [
      ['<div contenteditable="true"><p><span id="t">word</span></p></div>', "#t"],
      ['<a href="https://example.com"><span id="t">a link</span></a>', "#t"],
      ['<input id="t" />', "#t"],
    ] as const) {
      const { el, done } = inside(html, selector);
      expect(keepsNativeMenu(el)).toBe(true);
      done();
    }
  });

  it("not on the message's own text, a button or a link without a target", () => {
    for (const [html, selector] of [
      ['<article><p id="t">plain words</p></article>', "#t"],
      ['<button id="t">Reply</button>', "#t"],
      ['<a id="t">not a link</a>', "#t"],
      ['<div contenteditable="false"><span id="t">chip</span></div>', "#t"],
    ] as const) {
      const { el, done } = inside(html, selector);
      expect(keepsNativeMenu(el)).toBe(false);
      done();
    }
    expect(keepsNativeMenu(null)).toBe(false);
  });
});

describe("one toolbar, on the right row (item 9)", () => {
  const none = { menu: null, picker: null, hovered: null, selected: null };

  it("hover wins over the keyboard's selection: never two toolbars", () => {
    expect(toolbarRow({ ...none, hovered: "b", selected: "a" })).toBe("b");
    // A key clears `hovered` (select()), so the selection shows again.
    expect(toolbarRow({ ...none, selected: "a" })).toBe("a");
  });

  it("an open ⋯ menu or picker keeps its row's toolbar wherever the pointer goes", () => {
    expect(toolbarRow({ ...none, menu: "a", hovered: "b" })).toBe("a");
    expect(toolbarRow({ ...none, picker: "a", hovered: "b", selected: "c" })).toBe("a");
  });

  it("over a day line, an event or the gap before a person, nothing is hovered", () => {
    const item = document.createElement("div");
    item.innerHTML = '<div id="gap"><div data-message-id="m1"><p id="words">hi</p></div></div>';
    document.body.append(item);
    const words = item.querySelector("#words");
    const gap = item.querySelector("#gap");
    expect(hoverFromMove(item, words, "m1")).toBe("m1");
    expect(hoverFromMove(item, gap, "m1")).toBeNull();
    const day = document.createElement("div");
    day.innerHTML = '<div role="separator"><span id="label">Mon</span></div>';
    document.body.append(day);
    expect(hoverFromMove(day, day.querySelector("#label"), "day:1")).toBeNull();
    // A move inside a portaled menu says nothing about this item.
    const portal = document.createElement("div");
    document.body.append(portal);
    expect(hoverFromMove(item, portal, "m1")).toBeUndefined();
    item.remove();
    day.remove();
    portal.remove();
  });
});

describe("any emoji from the toolbar (item 10)", () => {
  it("☺ opens the full picker, its state held by the stream", () => {
    const onEmojiOpenChange = rs.fn();
    render(
      <HoverToolbar
        message={M}
        verbs={verbs({ onAnyEmoji: () => {} })}
        menuOpen={false}
        onMenuOpenChange={() => {}}
        menuWithReactions={false}
        quickRow={["👍", "✅", "👀"]}
        onEmojiOpenChange={onEmojiOpenChange}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Any emoji" }));
    expect(onEmojiOpenChange).toHaveBeenCalledWith(true);
  });

  it("the right-click menu's reaction row offers it too", async () => {
    const onAnyEmoji = rs.fn();
    function WithReactions() {
      const [open, setOpen] = useState(true);
      return (
        <HoverToolbar
          message={M}
          verbs={verbs({ onAnyEmoji })}
          menuOpen={open}
          onMenuOpenChange={setOpen}
          menuWithReactions
          quickRow={["👍", "✅", "👀"]}
        />
      );
    }
    render(<WithReactions />);
    await settle();
    const inMenu = screen
      .getAllByRole("menuitem", { name: "Any emoji" })
      .find((b) => b.closest('[role="menu"]'));
    expect(inMenu).toBeTruthy();
    fireEvent.click(inMenu!);
    expect(onAnyEmoji).toHaveBeenCalledTimes(1);
  });
});

describe("⋯ → Remove preview (CF-7)", () => {
  it("shows only when the stream offers it (the sender's message with a card) and calls it", async () => {
    const onRemovePreview = rs.fn();
    render(<Toolbar v={verbs({ onRemovePreview })} />);
    await settle();
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove preview" }));
    expect(onRemovePreview).toHaveBeenCalledTimes(1);
    cleanup();
    render(<Toolbar v={verbs()} />);
    await settle();
    expect(screen.queryByRole("menuitem", { name: "Remove preview" })).toBeNull();
  });
});

describe("Make a note (CF-11, call 22)", () => {
  it("⋯ offers Make a note right after Make a task, and runs it", async () => {
    const onNote = rs.fn();
    render(<Toolbar v={verbs({ onNote })} />);
    await settle();
    const items = screen.getAllByRole("menuitem").map((el) => el.textContent ?? "");
    const task = items.findIndex((t) => t.startsWith("Make a task"));
    expect(items[task + 1]).toBe("Make a note");
    fireEvent.click(screen.getByRole("menuitem", { name: "Make a note" }));
    await settle();
    expect(onNote).toHaveBeenCalledTimes(1);
  });

  it("is absent where it can't run (an unsent message, no Notes)", async () => {
    render(<Toolbar v={verbs()} />);
    await settle();
    expect(screen.queryByRole("menuitem", { name: "Make a note" })).toBeNull();
  });
});

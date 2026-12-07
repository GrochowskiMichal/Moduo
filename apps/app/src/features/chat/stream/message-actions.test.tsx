// The hover toolbar and the ⋯ menu: where focus goes after a verb, and where
// right-click leaves the browser's own menu alone (chat fixes A, items 8 and 13).

import { afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";

import { message } from "../store/testing";
import { HoverToolbar, keepsNativeMenu, type MessageVerbs } from "./message-actions";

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

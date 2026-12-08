// Call 16: Esc marks read only when nothing nearer took it; ⌥-click marks
// unread except on a link or button inside the message.

import { describe, expect, it } from "@rstest/core";

import { escapeIsFree, isMarkUnreadClick } from "./escape-keys";

function el(html: string, pick: string): Element {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root.querySelector(pick)!;
}

describe("escapeIsFree", () => {
  it("an Esc on the page or the stream is free", () => {
    expect(escapeIsFree({ defaultPrevented: false, target: document.body })).toBe(true);
  });

  it("an Esc something nearer claimed isn't", () => {
    expect(escapeIsFree({ defaultPrevented: true, target: document.body })).toBe(false);
  });

  it("an Esc that started in a menu or a dialog closes that, never marks read", () => {
    const item = el('<div role="menu"><div role="menuitem" id="i">Copy</div></div>', "#i");
    expect(escapeIsFree({ defaultPrevented: false, target: item })).toBe(false);
    const field = el('<div role="dialog"><button id="b">Move</button></div>', "#b");
    expect(escapeIsFree({ defaultPrevented: false, target: field })).toBe(false);
  });
});

describe("isMarkUnreadClick", () => {
  const body = el('<article><p id="t">hi <a id="a" href="#">x</a></p></article>', "#t");
  const link = body.querySelector("#a")!;
  const click = (target: Element, mods: Partial<Record<string, boolean>> = {}) => ({
    altKey: false,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    target,
    ...mods,
  });

  it("⌥-click on the words marks unread", () => {
    expect(isMarkUnreadClick(click(body, { altKey: true }))).toBe(true);
  });

  it("a plain click, ⌥⌘-click or ⌥-click on a link doesn't", () => {
    expect(isMarkUnreadClick(click(body))).toBe(false);
    expect(isMarkUnreadClick(click(body, { altKey: true, metaKey: true }))).toBe(false);
    expect(isMarkUnreadClick(click(link, { altKey: true }))).toBe(false);
  });
});

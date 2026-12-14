// Mail v4 final pass: the shell's key handlers decline under an open dialog, menu or sheet
// (L1), and j/k step from where a row that left on its own sat (L10).
import { afterEach, describe, expect, it, rs } from "@rstest/core";

import { EMPTY_SELECTION, type MailSelection } from "../shell/selection";
import { mailShellHandlers, type MailShellKeys, placeOf } from "./use-mail-shell-keys";

afterEach(() => {
  document.body.replaceChildren();
});

function keys(over: Partial<MailShellKeys> = {}) {
  let sel: MailSelection = over.sel ?? { ...EMPTY_SELECTION, cursor: "b" };
  const k: MailShellKeys = {
    ids: ["a", "b", "c"],
    sel,
    setSel: (next) => {
      sel = typeof next === "function" ? next(sel) : next;
    },
    targets: () => (sel.cursor ? [sel.cursor] : []),
    expandAt: () => false,
    focusReader: () => false,
    actKey: rs.fn(),
    toggle: rs.fn(),
    undo: rs.fn(),
    cycleTab: () => false,
    openLegend: rs.fn(),
    intent: () => undefined,
    goTo: () => undefined,
    selectAll: rs.fn(),
    setPanel: () => undefined,
    togglePanel: rs.fn(),
    cyclePane: rs.fn(),
    goTab: () => false,
    ...over,
  };
  return { k, sel: () => sel };
}

const event = (key: string) => new KeyboardEvent("keydown", { key, cancelable: true });

function overlay(role: string, state = "open") {
  const el = document.createElement("div");
  el.setAttribute("role", role);
  el.setAttribute("data-state", state);
  document.body.append(el);
}

describe("keys under an open overlay (L1)", () => {
  it("e, # and j decline while a dialog, an alert or a menu is open", () => {
    for (const role of ["dialog", "alertdialog", "menu"]) {
      document.body.replaceChildren();
      overlay(role);
      const { k, sel } = keys();
      const h = mailShellHandlers(k);
      expect(h["email.archive"]!(event("e"))).toBe(false);
      expect(h["email.delete"]!(event("#"))).toBe(false);
      expect(h["email.next"]!(event("j"))).toBe(false);
      expect(k.actKey).not.toHaveBeenCalled();
      expect(sel().cursor).toBe("b");
    }
  });

  it("Esc leaves the picks under the overlay for it to close itself", () => {
    overlay("dialog");
    const { k, sel } = keys({ sel: { ...EMPTY_SELECTION, cursor: "b", picked: ["a", "b"] } });
    const h = mailShellHandlers(k);
    expect(h["email.clear-selection"]!(event("Escape"))).toBe(false);
    expect(sel().picked).toEqual(["a", "b"]);
  });

  it("a closed overlay, or a plain floating window, leaves the keys alone", () => {
    overlay("dialog", "closed");
    const win = document.createElement("div");
    win.setAttribute("role", "dialog");
    document.body.append(win);
    const { k } = keys();
    mailShellHandlers(k)["email.archive"]!(event("e"));
    expect(k.actKey).toHaveBeenCalledWith("done", ["b"]);
  });
});

describe("j/k after the cursor's row left on its own (L10)", () => {
  it("steps from the row's old place, not the top", () => {
    const at = { id: "c", before: "b", after: "d" };
    expect(placeOf(at, "c", ["a", "b", "d", "e"])).toBe(2);
    // Its next row left too: after its previous one.
    expect(placeOf(at, "c", ["a", "b", "e"])).toBe(2);
    // Another list (a tab) has neither neighbour: from the top, as before.
    expect(placeOf(at, "c", ["x", "y"])).toBeNull();
    // Still in the list, or another cursor: nothing remembered.
    expect(placeOf(at, "c", ["a", "c"])).toBeNull();
    expect(placeOf(at, "z", ["a", "b"])).toBeNull();
  });

  it("the handler uses it", () => {
    const { k, sel } = keys({
      ids: ["a", "b", "d", "e"],
      sel: { ...EMPTY_SELECTION, cursor: "c" },
      lastIndex: () => 2,
    });
    mailShellHandlers(k)["email.next"]!(event("j"));
    expect(sel().cursor).toBe("d");
  });
});

// Call 152 a: Mail's one-time welcome. One screen ("Mail", e / ⇧S / ?, "Got it"), shown
// once per person on their first visit to Mail v4 with an account connected; Esc and the
// button close it and record it as seen, so it never shows again. On Windows the keys read
// in words.

import { afterEach, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { mailStore } from "../store/mail-store";
import { pinPlatform } from "../testing/platform";
import { SignedIn, TEST_PERSON } from "../testing/signed-in";
import { MailWelcome, mailWelcomeSeen } from "./welcome";

const tick = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
const settle = async () => {
  for (let i = 0; i < 6; i++) await tick();
};

const ACCOUNT = { id: "acc-1", address: "me@northwind.test", displayName: "Northwind" };

let unpin = () => {};
beforeEach(() => {
  unpin = pinPlatform("MacIntel");
  window.localStorage.clear();
  mailStore.setState({ accounts: [ACCOUNT as never] });
});
afterEach(() => {
  cleanup();
  unpin();
  mailStore.setState({ accounts: [] });
});

async function mount(signedIn = true) {
  const view = render(signedIn ? <SignedIn>{<MailWelcome />}</SignedIn> : <MailWelcome />);
  await settle();
  return view;
}

const dialog = () => screen.queryByRole("dialog", { name: "Mail" });

describe("Mail's first-visit welcome (call 152 a)", () => {
  it("shows once: the title, three keys and Got it; the button records it as seen", async () => {
    await mount();
    const d = dialog()!;
    expect(d).toBeTruthy();
    expect([...d.querySelectorAll("li")].map((li) => li.textContent)).toEqual([
      "e marks an email Done",
      "⇧S sets it aside for later",
      "? shows every key",
    ]);
    expect([...d.querySelectorAll("kbd")].map((k) => k.textContent)).toEqual(["e", "⇧S", "?"]);
    expect(d.querySelectorAll("button")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    await settle();
    expect(dialog()).toBeNull();
    expect(mailWelcomeSeen(TEST_PERSON)).toBe(true);
    // The next visit: never again.
    cleanup();
    await mount();
    expect(dialog()).toBeNull();
  });

  it("Esc closes it and records it as seen", async () => {
    await mount();
    fireEvent.keyDown(dialog()!, { key: "Escape" });
    await settle();
    expect(dialog()).toBeNull();
    expect(mailWelcomeSeen(TEST_PERSON)).toBe(true);
  });

  it("waits for a connected account, and for someone signed in", async () => {
    mailStore.setState({ accounts: [] });
    await mount();
    expect(dialog()).toBeNull();
    cleanup();
    mailStore.setState({ accounts: [ACCOUNT as never] });
    await mount(false);
    expect(dialog()).toBeNull();
  });

  it("the lab shows it only when its scenario names welcome", async () => {
    window.localStorage.setItem("moduo:mail:engine", "fixture");
    window.localStorage.setItem("moduo:mail:fixture-scenario", "v4");
    await mount();
    expect(dialog()).toBeNull();
    cleanup();
    window.localStorage.setItem("moduo:mail:fixture-scenario", "v4,welcome");
    await mount();
    expect(dialog()).toBeTruthy();
  });

  it("on Windows the keys read in words", async () => {
    pinPlatform("Win32");
    await mount();
    expect([...dialog()!.querySelectorAll("kbd")].map((k) => k.textContent)).toEqual([
      "e",
      "Shift S",
      "?",
    ]);
  });
});

import { afterEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { WaitlistBumpResult } from "@/features/auth/waitlist-bump";

import { OnListStep } from "./tobi";
import { rememberTobiBump, TOBI_MEMORY_KEY, wasBumpedHere } from "./tobi-memory";

const ADDRESS = "tom@becker.studio";
const MOVED = "Tobi moved you up 10 places on the waitlist.";
const ALREADY = "Tobi already moved you up. He's still a good boy.";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/** A bump that answers when the test says so, recording every ask. */
function deferredBump() {
  const calls: string[] = [];
  let answer: (r: WaitlistBumpResult) => void = () => {};
  const bump = (email: string) => {
    calls.push(email);
    return new Promise<WaitlistBumpResult>((resolve) => {
      answer = resolve;
    });
  };
  return { calls, bump, answer: (r: WaitlistBumpResult) => answer(r) };
}

async function renderS6(bump: (email: string) => Promise<WaitlistBumpResult>) {
  render(<OnListStep address={ADDRESS} headingRef={null} bump={bump} />);
  // Let the device-memory read settle while S6 is up.
  await act(async () => {});
}

async function openDog() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Look at Mike's dog" }));
  });
}

function goodBoys() {
  return screen.getAllByRole("button", { name: "Good boy" });
}

describe("Tobi (AO-8 AC15)", () => {
  it("S6's link opens S6b: his photo, the line about him, two Good boy buttons", async () => {
    const { calls, bump } = deferredBump();
    await renderS6(bump);
    expect(screen.getByRole("heading", { name: "You're on the list" })).toBeTruthy();

    await openDog();
    const heading = screen.getByRole("heading", { name: "This is Tobi" });
    expect(document.activeElement).toBe(heading.closest("header"));
    expect(screen.getByText("Mike's dog. He has a say in who gets in next.")).toBeTruthy();

    const photo = screen.getByRole("img", {
      name: "Tobi, a golden cocker spaniel, on a forest path",
    }) as HTMLImageElement;
    expect(photo.getAttribute("srcset")).toBe("/auth/tobi@1x.jpg 1x, /auth/tobi@2x.jpg 2x");
    expect(photo.closest("picture")?.querySelector("source")?.getAttribute("type")).toBe(
      "image/webp",
    );
    expect(photo.closest("[data-slot=auth-card-media]")?.className).toContain("h-70");

    // Secondary, then primary; both say the same thing.
    const [secondary, primary] = goodBoys();
    expect(secondary?.getAttribute("data-variant")).toBe("outline");
    expect(primary?.getAttribute("data-variant")).toBe("default");
    expect(screen.queryByRole("heading", { name: "You're on the list" })).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("one bump per address: both buttons pressed fast ask once, then S6c, then S6d on a later visit", async () => {
    const first = deferredBump();
    await renderS6(first.bump);
    await openDog();

    const [secondary, primary] = goodBoys();
    await act(async () => {
      fireEvent.click(secondary as HTMLElement);
      fireEvent.click(primary as HTMLElement);
      fireEvent.click(primary as HTMLElement);
    });
    expect(first.calls).toEqual([ADDRESS]);
    // Not disabled while asking (focus stays put), only marked busy.
    expect((primary as HTMLButtonElement).disabled).toBe(false);
    // The wait shows in the first button pressed, as S5's Join shows it.
    expect(secondary?.getAttribute("aria-busy")).toBe("true");
    expect(primary?.getAttribute("aria-busy")).toBeNull();
    expect(primary?.getAttribute("aria-disabled")).toBe("true");

    await act(async () => first.answer("first"));
    // S6c: the line takes the buttons' place, at the control height, and takes focus.
    expect(screen.queryAllByRole("button", { name: "Good boy" })).toHaveLength(0);
    const line = screen.getByText(MOVED);
    expect(line.className).toContain("min-h-(--auth-ctrl-h)");
    expect(line.querySelector("svg")).not.toBeNull();
    expect(document.activeElement).toBe(line);
    expect(await wasBumpedHere(ADDRESS)).toBe(true);

    // A later visit on this device: S6d with no buttons and no second ask.
    cleanup();
    const later = deferredBump();
    await renderS6(later.bump);
    await openDog();
    const again = screen.getByText(ALREADY);
    expect(again.className).toContain("min-h-(--auth-ctrl-h)");
    expect(again.querySelector("svg")).toBeNull();
    expect(screen.queryAllByRole("button", { name: "Good boy" })).toHaveLength(0);
    expect(later.calls).toHaveLength(0);
    // Arriving on S6d, focus is on the heading, not the line.
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "This is Tobi" }).closest("header"),
    );
  });

  it("opened before the device's memory answers, S6b still lands on S6d without asking", async () => {
    await rememberTobiBump(ADDRESS);
    const early = deferredBump();
    render(<OnListStep address={ADDRESS} headingRef={null} bump={early.bump} />);
    // No settle first: the dog opens while the digest is still being read.
    fireEvent.click(screen.getByRole("button", { name: "Look at Mike's dog" }));
    await act(async () => {});
    expect(screen.getByText(ALREADY)).toBeTruthy();
    expect(screen.queryAllByRole("button", { name: "Good boy" })).toHaveLength(0);
    expect(early.calls).toHaveLength(0);
  });

  it("an address already moved from another device gets S6d after the press", async () => {
    const other = deferredBump();
    await renderS6(other.bump);
    await openDog();
    await act(async () => {
      fireEvent.click(goodBoys()[1] as HTMLElement);
    });
    await act(async () => other.answer("already"));
    expect(screen.getByText(ALREADY)).toBeTruthy();
    expect(screen.queryByText(MOVED)).toBeNull();
    expect(await wasBumpedHere(ADDRESS)).toBe(true);
  });

  it("a failed ask keeps the buttons, reading Try again, remembers nothing, and asks again", async () => {
    const flaky = deferredBump();
    await renderS6(flaky.bump);
    await openDog();
    const pressed = goodBoys()[1] as HTMLElement;
    pressed.focus();
    await act(async () => {
      fireEvent.click(pressed);
    });
    await act(async () => flaky.answer("failed"));

    const retries = screen.getAllByRole("button", { name: "Try again" });
    expect(retries).toHaveLength(2);
    expect(document.activeElement).toBe(retries[1]);
    expect(screen.queryByText(MOVED)).toBeNull();
    expect(await wasBumpedHere(ADDRESS)).toBe(false);

    await act(async () => {
      fireEvent.click(retries[0] as HTMLElement);
    });
    expect(flaky.calls).toEqual([ADDRESS, ADDRESS]);
    await act(async () => flaky.answer("first"));
    expect(screen.getByText(MOVED)).toBeTruthy();
  });

  it("keeps a digest of the address on the device, never the address", async () => {
    await rememberTobiBump(" Tom@Becker.studio ");
    const raw = window.localStorage.getItem(TOBI_MEMORY_KEY) ?? "";
    expect(raw).not.toContain("becker");
    expect(JSON.parse(raw)).toHaveLength(1);
    expect(await wasBumpedHere(ADDRESS)).toBe(true);
    expect(await wasBumpedHere("someone@else.com")).toBe(false);
  });

  it("broken storage means not bumped here, and never throws", async () => {
    window.localStorage.setItem(TOBI_MEMORY_KEY, "{not json");
    expect(await wasBumpedHere(ADDRESS)).toBe(false);
    await rememberTobiBump(ADDRESS);
    expect(await wasBumpedHere(ADDRESS)).toBe(true);
  });
});

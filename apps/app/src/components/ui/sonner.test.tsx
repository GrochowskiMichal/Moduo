// LC-4 (specs/live-capsules.md AC8, dock-island DI19 a): toasts sit just above
// the bottom bar's centre, floating over the content, two stacking upward with
// the newest nearest the bar.

import { afterEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, render } from "@testing-library/react";
import { toast } from "sonner";

import { useMarkBottomBar } from "@/lib/bottom-bar-presence";

import { TOAST_OFFSET_ABOVE_BAR, TOAST_OFFSET_NO_BAR, Toaster } from "./sonner";

/** The app shell's bottom bar, as far as toasts care: it's on screen. */
function Bar() {
  useMarkBottomBar();
  return null;
}

/** Sonner adds and removes toasts on a timer (setTimeout + flushSync): fire, then let it run. */
async function settle(fire: () => void) {
  await act(async () => {
    fire();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

afterEach(async () => {
  await settle(() => {
    toast.dismiss();
  });
  cleanup();
});

describe("Toaster", () => {
  it("toasts sit above the bar's centre", async () => {
    render(
      <>
        <Bar />
        <Toaster />
      </>,
    );
    await settle(() => {
      toast("Archived");
    });
    const list = document.querySelector<HTMLElement>("[data-sonner-toaster]");
    expect(list).not.toBeNull();
    expect({
      x: list?.dataset.xPosition,
      y: list?.dataset.yPosition,
      bottom: list?.style.getPropertyValue("--offset-bottom"),
    }).toEqual({
      x: "center",
      y: "bottom",
      bottom: TOAST_OFFSET_ABOVE_BAR,
    });
    expect(TOAST_OFFSET_ABOVE_BAR).toBe("calc(var(--bar-h) + var(--panel-gap))");
  });

  it("without the bar (join, connect an app) they drop to the window's edge, and rise when it comes", async () => {
    // One tree throughout, so the toaster stays mounted while the bar comes and goes.
    const Page = ({ bar }: { bar: boolean }) => (
      <>
        {bar ? <Bar /> : null}
        <Toaster />
      </>
    );
    const view = render(<Page bar={false} />);
    await settle(() => {
      toast("Copied");
    });
    const bottom = () =>
      document
        .querySelector<HTMLElement>("[data-sonner-toaster]")
        ?.style.getPropertyValue("--offset-bottom");
    expect(bottom()).toBe(TOAST_OFFSET_NO_BAR);
    // The shell mounts: above the bar.
    view.rerender(<Page bar />);
    expect(bottom()).toBe(TOAST_OFFSET_ABOVE_BAR);
    // And leaves again.
    view.rerender(<Page bar={false} />);
    expect(bottom()).toBe(TOAST_OFFSET_NO_BAR);
  });

  it("two show at most, 6 px apart (frame 4); a third pushes the oldest out of sight", async () => {
    render(<Toaster />);
    await settle(() => {
      toast("One");
      toast("Two");
      toast("Three");
    });
    const list = document.querySelector<HTMLElement>("[data-sonner-toaster]");
    expect(list?.style.getPropertyValue("--gap")).toBe("6px");
    const items = Array.from(document.querySelectorAll<HTMLElement>("[data-sonner-toast]"));
    const shown = items.filter((item) => item.dataset.visible === "true").map((i) => i.textContent);
    // Newest first in the DOM: the two latest show, "One" is hidden.
    expect(shown).toEqual(["Three", "Two"]);
  });

  it("two toasts stack upward in full, the newest nearest the bar", async () => {
    render(<Toaster />);
    await settle(() => {
      toast("Archived");
      toast("Moved to Later");
    });
    const list = document.querySelector<HTMLElement>("[data-sonner-toaster]");
    const items = Array.from(document.querySelectorAll<HTMLElement>("[data-sonner-toast]"));
    expect({
      expanded: items.map((item) => item.dataset.expanded),
      // Sonner's index 0 is the front toast, which at the bottom sits nearest the bar.
      front: items.find((item) => item.dataset.index === "0")?.textContent,
      y: list?.dataset.yPosition,
    }).toEqual({ expanded: ["true", "true"], front: "Moved to Later", y: "bottom" });
  });
});

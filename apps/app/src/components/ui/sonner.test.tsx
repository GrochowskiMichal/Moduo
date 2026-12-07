// LC-4 (specs/live-capsules.md AC8, dock-island DI19 a): toasts sit just above
// the bottom bar's centre, floating over the content, two stacking upward with
// the newest nearest the bar.

import { afterEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, render } from "@testing-library/react";
import { toast } from "sonner";

import { Toaster } from "./sonner";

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
    render(<Toaster />);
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
      bottom: "calc(var(--bar-h) + var(--panel-gap))",
    });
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

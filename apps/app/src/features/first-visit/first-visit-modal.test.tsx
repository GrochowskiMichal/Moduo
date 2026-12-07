// AO-10 · frame M1: the clip 6 px inside the card, a title and a line, dots,
// Skip and Next (Done on the last); Skip, Esc and Done all close it.

import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { FirstVisitModal } from "./first-visit-modal";
import { firstVisitEntry } from "./registry";

afterEach(cleanup);

function renderModal(module: "tasks" | "calendar", index = 0) {
  const entry = firstVisitEntry(module);
  if (!entry) throw new Error(`no entry for ${module}`);
  const onClose = rs.fn();
  const onIndexChange = rs.fn();
  render(
    <FirstVisitModal
      entry={entry}
      open
      index={index}
      onIndexChange={onIndexChange}
      onClose={onClose}
    />,
  );
  return { onClose, onIndexChange };
}

describe("the first-visit modal (M1)", () => {
  it("sits on the card system: media 6 px inside, words on the card's edge, no ×", async () => {
    renderModal("calendar");
    // Calendar's still loads on its own (kept out of the first load).
    await screen.findByText("Mon 7");
    const card = document.querySelector("[data-slot=first-visit]");
    expect(card?.className).toContain("p-(--inset-media)");
    expect(card?.className).toContain("w-(--auth-card-w-lg)");
    expect(card?.querySelector("[data-slot=auth-card-media]")).toBeTruthy();
    expect(card?.querySelector("[data-slot=auth-card-media-body]")).toBeTruthy();
    expect(card?.querySelector("[data-slot=dialog-close]")).toBeNull();
    // Calendar's highlight is a still until its rebuild records the clip.
    expect(card?.querySelector("[data-slot=first-visit-still]")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Calendar plans your day" })).toBeTruthy();
  });

  it("a highlight with more after it: dots, Skip and Next, with Next focused", () => {
    const { onClose, onIndexChange } = renderModal("tasks");
    expect(screen.getByRole("heading", { name: "Above the line is yours" })).toBeTruthy();
    expect(document.querySelector("[data-slot=first-visit-clip] img")).toBeTruthy();
    expect(screen.getByText("1 of 3")).toBeTruthy();
    const next = screen.getByRole("button", { name: "Next" });
    expect(document.activeElement).toBe(next);
    fireEvent.click(next);
    expect(onIndexChange).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("the last highlight says Done, which closes it", () => {
    const { onClose } = renderModal("tasks", 2);
    expect(screen.getByText(/runs commands/)).toBeTruthy();
    // Skip is always there (AC17, M1).
    expect(screen.getByRole("button", { name: "Skip" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("one highlight: no dots, Skip and Done", async () => {
    renderModal("calendar");
    await screen.findByText("Mon 7");
    expect(document.querySelector("[data-slot=first-visit-dots]")).toBeNull();
    expect(screen.getByRole("button", { name: "Skip" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
  });

  it("Esc closes it", () => {
    const { onClose } = renderModal("tasks");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("Focus's highlight is the Focus empty state's own words (TV-F7)", () => {
    renderModal("tasks", 1);
    expect(screen.getByText(/one task at a time/)).toBeTruthy();
    expect(screen.getByText(/to add it to Focus/)).toBeTruthy();
  });
});

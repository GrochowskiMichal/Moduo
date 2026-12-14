// SN-12 (AC16): "Reset what Search learned" in Settings → Keyboard clears every pick of
// yours; it shows only with the bar (the search-and-new flag), the one thing that learns.
import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { AuthContext, type AuthContextValue } from "@/providers/auth-provider";

import { KeyboardSection } from "./keyboard-section";
import { LEARNED_LABEL, LearnedRow, matchesLearnedRow } from "./learned-row";

const flag = rs.hoisted(() => ({ on: true }));
rs.mock("@/hooks/use-flag", () => ({ useFlag: () => flag.on }));

afterEach(() => {
  cleanup();
  flag.on = true;
});

function setup(clearPicks: () => Promise<void>, page = false) {
  const value = { runtime: { spine: { clearPicks } } } as unknown as AuthContextValue;
  render(
    <AuthContext.Provider value={value}>
      {page ? <KeyboardSection /> : <LearnedRow />}
    </AuthContext.Provider>,
  );
}

describe("Reset what Search learned", () => {
  it("clears what Search learned and says Search starts fresh", async () => {
    const clearPicks = rs.fn(async () => {});
    setup(clearPicks);
    const button = screen.getByRole("button", { name: LEARNED_LABEL });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(clearPicks).toHaveBeenCalledTimes(1);
    screen.getByText("Search starts fresh");
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it("a failed reset can be tried again", async () => {
    const clearPicks = rs.fn(async () => {
      throw new Error("offline");
    });
    setup(clearPicks);
    const button = screen.getByRole("button", { name: LEARNED_LABEL });
    await act(async () => {
      fireEvent.click(button);
    });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    screen.getByText("Results you open rank higher next time");
  });

  it("isn't there without the bar", () => {
    flag.on = false;
    setup(async () => {});
    expect(screen.queryByRole("button", { name: LEARNED_LABEL })).toBeNull();
  });

  it("ends the Search and New group, and Find finds it by its words alone", () => {
    setup(async () => {}, true);
    const group = screen.getByRole("region", { name: "Search and New" });
    expect(group.querySelector("[data-learned-row]")).not.toBeNull();
    fireEvent.change(screen.getByPlaceholderText("Find a command or a key"), {
      target: { value: "learned" },
    });
    screen.getByRole("button", { name: LEARNED_LABEL });
    expect(screen.queryByText(/No command or key matches/)).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("Find a command or a key"), {
      target: { value: "Go to Notes" },
    });
    expect(screen.queryByRole("button", { name: LEARNED_LABEL })).toBeNull();
  });

  it("Find shows it for its words", () => {
    expect(matchesLearnedRow("")).toBe(true);
    expect(matchesLearnedRow("learned")).toBe(true);
    expect(matchesLearnedRow("reset search")).toBe(true);
    expect(matchesLearnedRow("⌘K")).toBe(false);
  });
});

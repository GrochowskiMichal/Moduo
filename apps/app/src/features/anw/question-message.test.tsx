// ANW-11 (specs/anw-v1.md decisions 12–14; AC16, AC17): a D.I.'s question in
// the D.I. channel shows its numbered options, then how it ended. No buttons:
// people answer only by Reply.

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, render, screen } from "@testing-library/react";

import type { AnwQuestion } from "../../lib/runtime.types.anw";
import { QuestionMessage } from "./question-message";

afterEach(cleanup);

const NORA = "u-nora";
const names: Record<string, string> = { [NORA]: "Nora Ng", "u-mike": "Mike Grochowski" };
const nameOf = (id: string) => names[id] ?? "Former member";

const base: AnwQuestion = {
  id: "q-1",
  workspaceId: "w-1",
  diId: "d-mike",
  askedBy: "u-mike",
  addressedTo: NORA,
  about: { type: "task", id: "t-1" },
  question: "Which day suits the review?",
  options: ["Friday", "Monday"],
  defaultOption: 2,
  dueAt: null,
  state: "open",
  answer: null,
  answerOption: null,
  answeredBy: null,
  answeredAt: null,
  messageId: "m-1",
};

const outcome = () => document.querySelector('[data-slot="anw-question-outcome"]')?.textContent;

describe("QuestionMessage", () => {
  it("numbered options, answer shown after the reply", () => {
    const { rerender } = render(<QuestionMessage question={base} nameOf={nameOf} selfId={NORA} />);
    expect(screen.getByText("Which day suits the review?")).toBeTruthy();
    expect(screen.getByText("Asks you:", { exact: false })).toBeTruthy();
    const items = screen.getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(["1.Friday", "2.Monday"]);
    expect(outcome()).toBe("Reply with 1–2 or your own answer");
    // Reply-only: nothing to press.
    expect(screen.queryAllByRole("button")).toEqual([]);

    // Nora's reply "2" picked Monday.
    rerender(
      <QuestionMessage
        question={{
          ...base,
          state: "answered",
          answer: "Monday",
          answerOption: 2,
          answeredBy: NORA,
          answeredAt: "2026-12-01T10:00:00Z",
        }}
        nameOf={nameOf}
        selfId="u-mike"
      />,
    );
    expect(screen.getByText("Asks Nora Ng:", { exact: false })).toBeTruthy();
    const picked = screen
      .getAllByRole("listitem")
      .filter((li) => li.getAttribute("aria-current") === "true");
    expect(picked.map((li) => li.textContent)).toEqual(["2.Monday"]);
    expect(outcome()).toBe("Nora Ng answered: 2. Monday");

    // A free-text answer picks no option.
    rerender(
      <QuestionMessage
        question={{
          ...base,
          state: "answered",
          answer: "Thursday works",
          answerOption: null,
          answeredBy: NORA,
          answeredAt: "2026-12-01T10:00:00Z",
        }}
        nameOf={nameOf}
        selfId="u-mike"
      />,
    );
    expect(screen.getAllByRole("listitem").some((li) => li.getAttribute("aria-current"))).toBe(
      false,
    );
    expect(outcome()).toBe("Nora Ng answered: Thursday works");
  });

  it("past due shows the default taken, or that it expired (AC17)", () => {
    const { rerender } = render(
      <QuestionMessage
        question={{
          ...base,
          state: "defaulted",
          answer: "Monday",
          answerOption: 2,
          answeredAt: "2026-12-01T10:00:00Z",
        }}
        nameOf={nameOf}
        selfId={NORA}
      />,
    );
    expect(outcome()).toBe("No reply in time · took the default: 2. Monday");
    rerender(
      <QuestionMessage
        question={{
          ...base,
          options: null,
          defaultOption: null,
          state: "expired",
          answeredAt: "2026-12-01T10:00:00Z",
        }}
        nameOf={nameOf}
        selfId={NORA}
      />,
    );
    expect(screen.queryAllByRole("listitem")).toEqual([]);
    expect(outcome()).toBe("No reply in time · expired");
  });

  it("an open question without options asks for a reply, with its due time", () => {
    render(
      <QuestionMessage
        question={{ ...base, options: null, defaultOption: null, dueAt: "2026-12-02T09:00:00Z" }}
        nameOf={nameOf}
        selfId={NORA}
      />,
    );
    expect(outcome()).toMatch(/^Reply to answer · due /);
  });
});

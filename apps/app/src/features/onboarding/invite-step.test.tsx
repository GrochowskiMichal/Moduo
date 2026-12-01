// AC13 (specs/auth-onboarding.md, AO-6): there's always one empty row;
// typing adds a row and paste fills a row per address; past five rows the
// list scrolls; the button counts; "Later" skips; no copy-link control. Plus
// the spec's edge cases: an invalid address, an address already in, and the
// Team trial at its seats. The scroll itself needs layout: it's measured in a
// browser (the PR's live check); here the list carries the scroll box.
// Run: bun run --cwd apps/app test src/features/onboarding/invite-step.test.tsx
import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { parsePlanState } from "../billing/plan-state";
import { type InviteRoom, inviteRoom } from "./flow";
import { pasteRows, splitPaste, withEmptyRow } from "./invite-rows";
import { InviteStep, type SendResults } from "./invite-step";
import { refusalLine } from "./send-invites";

afterEach(cleanup);

const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

const NO_LIMIT: InviteRoom = { free: null, limit: null, teamTrial: false };

function setup(
  over: Partial<{
    room: InviteRoom;
    madeFor: "duo" | "team";
    onSend: (rows: Array<{ id: string; value: string }>) => Promise<SendResults>;
  }> = {},
) {
  const sent: string[][] = [];
  const later = rs.fn();
  const onSend =
    over.onSend ??
    (async (rows: Array<{ id: string; value: string }>) => {
      sent.push(rows.map((row) => row.value));
      return Object.fromEntries(rows.map((row) => [row.id, null]));
    });
  render(
    <InviteStep
      madeFor={over.madeFor ?? "team"}
      workspaceName="Becker Studio"
      step={4}
      count={4}
      room={over.room ?? NO_LIMIT}
      known={new Set(["tom@becker.studio"])}
      trialLine="You're on Team for 14 days. No card needed."
      onSend={onSend}
      onLater={later}
    />,
  );
  return { sent, later };
}

const rows = () => screen.getAllByRole("textbox", { name: "Email address" }) as HTMLInputElement[];
const values = () => rows().map((row) => row.value);
const type = (index: number, value: string) =>
  fireEvent.change(rows()[index], { target: { value } });
const paste = (index: number, text: string) =>
  fireEvent.paste(rows()[index], { clipboardData: { getData: () => text } });

describe("rows grow, paste splits, count", () => {
  it("opens on one empty row, focused, with the frame's words", () => {
    setup();
    expect(screen.getByRole("heading", { name: "Invite your team" })).toBeTruthy();
    expect(
      screen.getByText("They'll get an email from Moduo with a link to Becker Studio."),
    ).toBeTruthy();
    expect(values()).toEqual([""]);
    expect(rows()[0].placeholder).toBe("Add another, or paste a list");
    expect(document.activeElement).toBe(rows()[0]);
    const send = screen.getByRole("button", { name: "Send invites" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(screen.getByText("You're on Team for 14 days. No card needed.")).toBeTruthy();
  });

  it("for two, the title is Invite the other person", () => {
    setup({ madeFor: "duo" });
    expect(screen.getByRole("heading", { name: "Invite the other person" })).toBeTruthy();
  });

  it("typing in the empty row adds the next one; there's always one empty row at the end", () => {
    setup();
    type(0, "a");
    expect(values()).toEqual(["a", ""]);
    // Focus stays in the row being typed in.
    type(0, "anna@becker.studio");
    expect(values()).toEqual(["anna@becker.studio", ""]);
    type(1, "marek@becker.studio");
    expect(values()).toEqual(["anna@becker.studio", "marek@becker.studio", ""]);
    // Only the last row shows the hint.
    expect(rows()[0].placeholder).toBe("");
    expect(rows()[2].placeholder).toBe("Add another, or paste a list");
    // An emptied row that isn't the last goes when left.
    type(0, "");
    fireEvent.blur(rows()[0]);
    expect(values()).toEqual(["marek@becker.studio", ""]);
  });

  it("the button counts once more than one address is filled", () => {
    setup();
    type(0, "anna@becker.studio");
    expect(screen.getByRole("button", { name: "Send invites" })).toBeTruthy();
    type(1, "marek@becker.studio");
    expect(screen.getByRole("button", { name: "Send 2 invites" })).toBeTruthy();
  });

  it("a pasted list fills a row per address, and the button counts them (O4b)", () => {
    setup();
    paste(
      0,
      "anna@becker.studio, marek@becker.studio; ola@becker.studio\npiotr@becker.studio kasia@becker.studio\tjan@becker.studio\newa@becker.studio",
    );
    expect(values()).toEqual([
      "anna@becker.studio",
      "marek@becker.studio",
      "ola@becker.studio",
      "piotr@becker.studio",
      "kasia@becker.studio",
      "jan@becker.studio",
      "ewa@becker.studio",
      "",
    ]);
    expect(screen.getByRole("button", { name: "Send 7 invites" })).toBeTruthy();
  });

  it("a paste of one address types as usual; a named one keeps the address", () => {
    expect(splitPaste("anna@becker.studio")).toBeNull();
    expect(splitPaste("Anna Nowak <anna@becker.studio>")).toEqual(["anna@becker.studio"]);
    expect(splitPaste('"Anna" <anna@x.co>, Marek <marek@x.co>')).toEqual([
      "anna@x.co",
      "marek@x.co",
    ]);
  });

  it("past five rows the list scrolls inside the card, so the button never moves", () => {
    setup();
    paste(0, "a@x.co b@x.co c@x.co d@x.co e@x.co f@x.co g@x.co");
    const list = document.querySelector('[data-slot="invite-rows"]') as HTMLElement;
    expect(list.contains(rows()[7])).toBe(true);
    expect(list.className).toContain("max-h-(--invite-rows-max-h)");
    expect(list.className).toContain("overflow-y-auto");
    // The button sits after the list, outside the scroll box.
    const send = screen.getByRole("button", { name: "Send 7 invites" });
    expect(list.contains(send)).toBe(false);
  });

  it("Later skips, and there's no copy-link control", () => {
    const { later, sent } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Later" }));
    expect(later).toHaveBeenCalledTimes(1);
    expect(sent).toEqual([]);
    expect(screen.queryByText(/copy/i)).toBeNull();
    expect(screen.queryByText(/link$/i)).toBeNull();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Send invites",
      "Later",
    ]);
  });

  it("Later is never the focused control", () => {
    setup();
    expect(document.activeElement).not.toBe(screen.getByRole("button", { name: "Later" }));
  });

  it("sends the filled rows, each address once", async () => {
    const { sent } = setup();
    paste(0, "anna@becker.studio marek@becker.studio");
    type(2, "ANNA@becker.studio");
    // The count is of addresses, so the repeat doesn't add one.
    fireEvent.click(screen.getByRole("button", { name: "Send 2 invites" }));
    await flush();
    expect(sent).toEqual([["anna@becker.studio", "marek@becker.studio"]]);
  });
});

describe("the spec's edge cases", () => {
  it("an invalid address reads Check this address, and nothing is sent", async () => {
    const { sent } = setup();
    type(0, "anna@becker.studio");
    type(1, "marek at becker");
    fireEvent.click(screen.getByRole("button", { name: "Send 2 invites" }));
    await flush();
    expect(screen.getByRole("alert").textContent).toBe("Check this address");
    expect(rows()[1].getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(rows()[1]);
    expect(sent).toEqual([]);
  });

  it("an address already in the workspace says so and isn't sent; the rest go", async () => {
    const { sent } = setup();
    type(0, "tom@becker.studio");
    fireEvent.blur(rows()[0]);
    expect(screen.getByText("Already in Becker Studio")).toBeTruthy();
    type(1, "anna@becker.studio");
    fireEvent.click(screen.getByRole("button", { name: "Send invites" }));
    await flush();
    expect(sent).toEqual([["anna@becker.studio"]]);
    expect(screen.getByText("Already in Becker Studio")).toBeTruthy();
    expect(rows()[0].getAttribute("aria-invalid")).toBeNull();
  });

  it("the Team trial at its seats: the empty row goes and the line names the limit", () => {
    // 10 seats from the server, the owner plus 7 invites already: room for 2.
    setup({ room: { free: 2, limit: 10, teamTrial: true } });
    type(0, "anna@becker.studio");
    expect(values()).toEqual(["anna@becker.studio", ""]);
    expect(document.querySelector('[data-slot="seats-line"]')).toBeNull();
    type(1, "marek@becker.studio");
    expect(values()).toEqual(["anna@becker.studio", "marek@becker.studio"]);
    expect(screen.getByText("The trial covers 10 people")).toBeTruthy();
  });

  it("a pasted list stops at the plan's room", () => {
    setup({ room: { free: 3, limit: 10, teamTrial: true } });
    paste(0, "a@x.co b@x.co c@x.co d@x.co e@x.co");
    expect(values()).toEqual(["a@x.co", "b@x.co", "c@x.co"]);
    expect(screen.getByText("The trial covers 10 people")).toBeTruthy();
  });

  it("another plan at its seats says so in the same words", () => {
    setup({ madeFor: "duo", room: { free: 1, limit: 2, teamTrial: false } });
    type(0, "anna@becker.studio");
    expect(values()).toEqual(["anna@becker.studio"]);
    expect(screen.getByText("Your plan covers 2 people")).toBeTruthy();
  });

  it("a refused invite keeps its row and line; the ones that went leave", async () => {
    setup({
      onSend: async (sending) =>
        Object.fromEntries(
          sending.map((row) => [
            row.id,
            row.value.startsWith("marek") ? "We couldn't send this invite. Try again." : null,
          ]),
        ),
    });
    paste(0, "anna@becker.studio marek@becker.studio");
    fireEvent.click(screen.getByRole("button", { name: "Send 2 invites" }));
    await flush();
    expect(values()).toEqual(["marek@becker.studio", ""]);
    expect(screen.getByRole("alert").textContent).toBe("We couldn't send this invite. Try again.");
    expect(document.activeElement).toBe(rows()[0]);
  });
});

describe("the row model", () => {
  it("keeps exactly one empty row at the end while there's room", () => {
    const filled = withEmptyRow([], null);
    expect(filled.map((row) => row.value)).toEqual([""]);
    const pasted = pasteRows(filled, filled[0].id, ["a@x.co", "a@x.co", "b@x.co"], null);
    expect(pasted.map((row) => row.value)).toEqual(["a@x.co", "b@x.co", ""]);
    expect(withEmptyRow(pasted, 2).map((row) => row.value)).toEqual(["a@x.co", "b@x.co"]);
  });
});

describe("the server's seats and refusals", () => {
  const plan = (workspace: Record<string, unknown> | null) =>
    parsePlanState({ state: "trialing", plan: "team", trial_ends_at: null, workspace });

  it("room comes from billing_plan_state, never a client constant", () => {
    const seats = { owner_plan: "team", read_only: false };
    expect(inviteRoom(plan({ ...seats, seats_used: 1, seat_limit: 10, trial_seats: 3 }))).toEqual({
      free: 9,
      limit: 10,
      teamTrial: true,
    });
    expect(
      inviteRoom(
        plan({ ...seats, owner_plan: "duo", seats_used: 1, seat_limit: 2, trial_seats: null }),
      ),
    ).toEqual({ free: 1, limit: 2, teamTrial: false });
    // Founders have no limit; a failed or unknown read leaves it to the server.
    expect(
      inviteRoom(plan({ ...seats, seats_used: 4, seat_limit: null, trial_seats: null })),
    ).toEqual({ free: null, limit: null, teamTrial: false });
    expect(inviteRoom(null)).toEqual({ free: null, limit: null, teamTrial: false });
    expect(parsePlanState({ state: "nope" })).toBeNull();
  });

  it("a refused insert reads as the seats, a bad address, the daily cap or try again", () => {
    const seats = "The trial covers 10 people";
    expect(
      refusalLine(new Error('new row violates row-level security policy for table "x"'), seats),
    ).toBe(seats);
    expect(refusalLine(new Error("Enter an email address like name@company.com."), seats)).toBe(
      "Check this address",
    );
    expect(
      refusalLine(new Error("You've sent 20 invites today. You can send more tomorrow."), seats),
    ).toBe("You've sent 20 invites today. You can send more tomorrow.");
    expect(refusalLine(new Error("fetch failed"), seats)).toBe(
      "We couldn't send this invite. Try again.",
    );
  });
});

describe("seats from the review", () => {
  it("no room at all: no row, the seats line, Send off, Later", () => {
    setup({ room: { free: 0, limit: 1, teamTrial: false } });
    expect(screen.queryAllByRole("textbox", { name: "Email address" })).toHaveLength(0);
    expect(screen.getByText("Your plan covers 1 person")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Send invites" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getByRole("button", { name: "Later" })).toBeTruthy();
  });

  it("invites that went take seats: the room shrinks after a partial send", async () => {
    // 3 free seats; 2 go, 1 is refused, so 1 seat is left: the refused row fills it.
    setup({
      room: { free: 3, limit: 10, teamTrial: true },
      onSend: async (sending) =>
        Object.fromEntries(
          sending.map((row) => [
            row.id,
            row.value.startsWith("c@") ? "We couldn't send this invite. Try again." : null,
          ]),
        ),
    });
    paste(0, "a@x.co b@x.co c@x.co");
    fireEvent.click(screen.getByRole("button", { name: "Send 3 invites" }));
    await flush();
    expect(values()).toEqual(["c@x.co"]);
    expect(screen.getByText("The trial covers 10 people")).toBeTruthy();
  });

  it("the count leaves out an address already in, and Send is off when that's all", () => {
    setup();
    type(0, "tom@becker.studio");
    expect(
      (screen.getByRole("button", { name: "Send invites" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    type(1, "anna@becker.studio");
    type(2, "marek@becker.studio");
    expect(screen.getByRole("button", { name: "Send 2 invites" })).toBeTruthy();
  });

  it("a seat refusal with no known limit says the seats are full, not try again", () => {
    expect(refusalLine(new Error("new row violates row-level security policy"), null)).toBe(
      "There are no seats left on this plan.",
    );
  });

  it("a trial the plan read hasn't caught up with leaves the room unknown", () => {
    const read = parsePlanState({
      state: "trialing",
      plan: "free",
      trial_ends_at: null,
      workspace: {
        owner_plan: "free",
        seats_used: 1,
        seat_limit: 1,
        trial_seats: null,
        read_only: false,
      },
    });
    const started = {
      started: true,
      state: "trialing" as const,
      plan: "team",
      trial_ends_at: null,
    };
    expect(inviteRoom(read, started)).toEqual({ free: null, limit: null, teamTrial: false });
    expect(inviteRoom(read, null)).toEqual({ free: 0, limit: 1, teamTrial: false });
    // No answer from start-trial and no trial in the read yet: it may still be starting.
    const noTrialYet = parsePlanState({
      state: "trial_available",
      plan: "free",
      trial_ends_at: null,
      workspace: {
        owner_plan: "free",
        seats_used: 1,
        seat_limit: 1,
        trial_seats: null,
        read_only: false,
      },
    });
    expect(inviteRoom(noTrialYet, null)).toEqual({ free: null, limit: null, teamTrial: false });
  });
});

describe("already invited", () => {
  it("a pending invite's address reads Already invited, isn't counted and isn't sent", async () => {
    const sent: string[][] = [];
    render(
      <InviteStep
        madeFor="team"
        workspaceName="Becker Studio"
        step={4}
        count={4}
        room={NO_LIMIT}
        known={new Set(["tom@becker.studio"])}
        invited={new Set(["anna@becker.studio"])}
        onSend={async (rows) => {
          sent.push(rows.map((row) => row.value));
          return Object.fromEntries(rows.map((row) => [row.id, null]));
        }}
        onLater={() => {}}
      />,
    );
    type(0, "anna@becker.studio");
    fireEvent.blur(rows()[0]);
    expect(screen.getByText("Already invited")).toBeTruthy();
    expect(rows()[0].getAttribute("aria-invalid")).toBeNull();
    type(1, "marek@becker.studio");
    fireEvent.click(screen.getByRole("button", { name: "Send invites" }));
    await flush();
    expect(sent).toEqual([["marek@becker.studio"]]);
  });
});

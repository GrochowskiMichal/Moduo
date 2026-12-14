// AC11 and AC12 (specs/auth-onboarding.md, AO-5): O2 records who it's for and
// names the workspace; O3 shows six equal tiles worded by O2 plus "Something
// else" and stores the role; the last step's trial line follows the plan
// start-trial reports. AC13 and AC14 (AO-6): two or a team go on to Invite
// (O4), or to O6 when the trial was used before.
// Tile heights need layout: they're measured in a browser (the PR's live check).
// Run: bun run --cwd apps/app test src/features/onboarding/onboarding-flow.test.tsx
import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import type { TrialAnswer } from "../billing/checkout";

const h = rs.hoisted(() => {
  const ME = "00000000-0000-4000-8000-0000000000a5";
  const state = {
    navigate: [] as Array<{ to: string }>,
    trialCalls: [] as Array<{ token: string | null; madeFor: string | undefined }>,
    trialAnswer: null as unknown,
    /** billing_plan_state's answer (AO-S1), or null for a failed read. */
    plan: null as unknown,
    planReads: [] as string[],
    invites: [] as Array<{ workspaceId: string; email: string; role: string }>,
    inviteFails: new Set<string>(),
    /** When set, start-trial answers only once this settles (a slow server). */
    trialGate: null as Promise<void> | null,
    workspaces: [] as Array<{ id: string; name: string; owner_id?: string }>,
    pendingInvites: [] as Array<{ email: string; status: string }>,
    created: [] as string[],
    createFails: 0,
    auth: null as unknown,
  };
  const runtime = {
    auth: {
      getLocalAuthState: async () => ({ data: { displayName: null } }),
    },
    workspace: {
      list: async () => state.workspaces,
      create: async (name: string) => {
        if (state.createFails > 0) {
          state.createFails--;
          throw new Error("insert failed");
        }
        state.created.push(name);
        state.workspaces.push({ id: `ws-${state.created.length}`, name, owner_id: ME });
        return state.workspaces.at(-1);
      },
      listInvites: async () => state.pendingInvites,
      issueInvite: async (workspaceId: string, email: string, role: string) => {
        if (state.inviteFails.has(email)) throw new Error("insert failed");
        state.invites.push({ workspaceId, email, role });
        return { id: `inv-${state.invites.length}` };
      },
    },
  };
  state.auth = {
    accessToken: "token-1",
    isSignedIn: true,
    loading: false,
    runtime,
    userEmail: "tom@becker.studio",
    userId: ME,
  };
  return state;
});

rs.mock("@/providers/auth-provider", () => ({ useAuth: () => h.auth }));
rs.mock("@tanstack/react-router", () => ({
  useSearch: () => ({}),
  useNavigate: () => (to: { to: string }) => {
    h.navigate.push(to);
    return Promise.resolve();
  },
}));
rs.mock("@/features/onboarding/save-you", () => ({
  saveYou: async () => ({ ok: true, photoFailed: false }),
}));
rs.mock("@/features/billing/plan-state", () => ({
  readPlanState: async (_runtime: unknown, workspaceId: string) => {
    h.planReads.push(workspaceId);
    return h.plan;
  },
}));
rs.mock("sonner", () => ({ toast: () => {} }));
rs.mock("@/features/billing/checkout", () => ({
  startTrial: async (token: string | null, madeFor?: string) => {
    h.trialCalls.push({ token, madeFor });
    if (h.trialGate) await h.trialGate;
    return h.trialAnswer;
  },
}));

import { currentPreferences, DEFAULT_PREFERENCES, updatePreferences } from "@/lib/preferences";
import { OnboardingPage } from "@/routes/pages/onboarding-page";

import { stepCount, trialLine } from "./flow";

const ME_ID = "00000000-0000-4000-8000-0000000000a5";

const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

function answer(over: Partial<TrialAnswer>): TrialAnswer {
  return { started: false, state: "trial_available", plan: "free", trial_ends_at: null, ...over };
}

beforeAll(() => {
  // Radix's radio group measures its items.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});

beforeEach(() => {
  localStorage.clear();
  updatePreferences({ tasksOnboarding: { ...DEFAULT_PREFERENCES.tasksOnboarding } });
  h.navigate = [];
  h.trialCalls = [];
  h.trialAnswer = answer({ started: true, state: "trialing", plan: "pro" });
  h.workspaces = [];
  h.created = [];
  h.createFails = 0;
  h.trialGate = null;
  h.plan = null;
  h.planReads = [];
  h.invites = [];
  h.inviteFails = new Set();
  h.pendingInvites = [];
});
afterEach(cleanup);

async function throughYou(name = "Tom Becker") {
  render(<OnboardingPage />);
  await flush();
  fireEvent.change(screen.getByRole("textbox", { name: "Your name" }), {
    target: { value: name },
  });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await flush();
}

async function throughWho(madeFor: "Just me" | "Two of us" | "A team") {
  fireEvent.click(screen.getByRole("radio", { name: new RegExp(`^${madeFor}`) }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await flush();
}

/** Through O3 for two or a team: a role, then Continue. */
async function throughRun(role = "(Software|A software team)") {
  fireEvent.click(screen.getByRole("radio", { name: new RegExp(`^${role}`) }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await flush();
}

function seats(over: Record<string, unknown> = {}) {
  return {
    state: "trialing",
    plan: "team",
    trial_ends_at: new Date(Date.now() + 14 * 86_400_000).toISOString(),
    workspace: {
      owner_plan: "team",
      seats_used: 1,
      seat_limit: 10,
      trial_seats: 3,
      read_only: false,
      ...over,
    },
  };
}

function tileTitles(): string[] {
  const group = screen.getByRole("radiogroup", { name: "What will you run in Moduo?" });
  return within(group)
    .getAllByRole("radio")
    .map((tile) => tile.querySelector("span")?.textContent ?? "");
}

describe("steps follow the answers", () => {
  it("just me: four bars until it's answered, then three, ending on O3 with Start using Moduo", async () => {
    await throughYou();
    expect(screen.getByRole("heading", { name: "Who's it for?" })).toBeTruthy();
    expect(screen.getByText("Step 2 of 4")).toBeTruthy();
    // Nothing is picked for the person: Continue waits for an answer.
    expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(
      (screen.getByRole("textbox", { name: "Workspace name" }) as HTMLInputElement).value,
    ).toBe("Tom's workspace");
    // O2 opens on its first tile, with nothing picked.
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: /^Just me/ }));
    fireEvent.click(screen.getByRole("radio", { name: /^Just me/ }));
    expect(screen.getByText("Step 2 of 3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await flush();

    expect(h.created).toEqual(["Tom's workspace"]);
    expect(h.trialCalls).toEqual([{ token: "token-1", madeFor: "solo" }]);
    expect(currentPreferences().tasksOnboarding.madeFor).toBe("solo");
    expect(screen.getByRole("heading", { name: "What will you run in Moduo?" })).toBeTruthy();
    expect(screen.getByText("Step 3 of 3")).toBeTruthy();
    expect(tileTitles()).toEqual([
      "Client work",
      "My own business",
      "Software",
      "Content",
      "School or study",
      "My life outside work",
    ]);
    const start = screen.getByRole("button", { name: "Start using Moduo" }) as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: /^Software/ }));
    fireEvent.click(start);
    expect(currentPreferences().tasksOnboarding).toMatchObject({
      madeFor: "solo",
      role: "developer",
    });
    expect(currentPreferences().tasksOnboarding.roleAt).not.toBeNull();
    expect(h.navigate).toEqual([{ to: "/", replace: true }]);
  });

  it("a team: the tiles take the team's words, then O3 continues to Invite as step 4 of 4", async () => {
    await throughYou("Tom");
    fireEvent.change(screen.getByRole("textbox", { name: "Workspace name" }), {
      target: { value: "Becker Studio" },
    });
    await throughWho("A team");
    expect(h.created).toEqual(["Becker Studio"]);
    expect(h.trialCalls).toEqual([{ token: "token-1", madeFor: "team" }]);
    expect(currentPreferences().tasksOnboarding.madeFor).toBe("team");
    expect(tileTitles()).toEqual([
      "An agency or studio",
      "A company or startup",
      "A software team",
      "A content team",
      "A class or study group",
      "A club or community",
    ]);
    expect(screen.getByText("Step 3 of 4")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start using Moduo" })).toBeNull();
    // O3 isn't the last step here, so it carries no trial line.
    expect(document.querySelector('[data-slot="trial-line"]')).toBeNull();
    await throughRun("An agency or studio");
    expect(currentPreferences().tasksOnboarding).toMatchObject({
      madeFor: "team",
      role: "client_work",
    });
    expect(h.planReads).toEqual(["ws-1"]);
    expect(screen.getByRole("heading", { name: "Invite your team" })).toBeTruthy();
    expect(screen.getByText("Step 4 of 4")).toBeTruthy();
    expect(
      screen.getByText("They'll get an email from Moduo with a link to Becker Studio."),
    ).toBeTruthy();
    expect(h.navigate).toEqual([]);
  });

  it("two of us: six tiles in the pair's words", async () => {
    await throughYou();
    await throughWho("Two of us");
    expect(h.trialCalls).toEqual([{ token: "token-1", madeFor: "duo" }]);
    expect(tileTitles()).toEqual([
      "Client work",
      "Our business",
      "Software",
      "Content",
      "Studying together",
      "Our home",
    ]);
  });

  it("Something else finishes with no role, recorded as asked", async () => {
    await throughYou();
    await throughWho("Just me");
    const somethingElse = screen.getByRole("button", { name: "Something else" });
    // The step opens on its first tile, unpicked; the link under the button is never focused.
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: /^Client work/ }));
    expect(document.activeElement?.getAttribute("aria-checked")).toBe("false");
    expect(document.activeElement).not.toBe(somethingElse);
    fireEvent.click(somethingElse);
    expect(currentPreferences().tasksOnboarding.role).toBeNull();
    expect(currentPreferences().tasksOnboarding.roleAt).not.toBeNull();
    expect(h.navigate).toEqual([{ to: "/", replace: true }]);
  });

  it("a failed workspace keeps O2 with a line; the retry makes exactly one", async () => {
    h.createFails = 1;
    await throughYou();
    await throughWho("Just me");
    expect(screen.getByRole("alert").textContent).toBe(
      "We couldn't set up your workspace. Try again.",
    );
    expect(h.trialCalls).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await flush();
    expect(h.created).toEqual(["Tom's workspace"]);
    expect(h.trialCalls).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "What will you run in Moduo?" })).toBeTruthy();
  });

  it("a double Continue on O2 makes one workspace and asks for one trial", async () => {
    await throughYou();
    fireEvent.click(screen.getByRole("radio", { name: /^Just me/ }));
    const go = screen.getByRole("button", { name: "Continue" });
    fireEvent.click(go);
    fireEvent.click(go);
    fireEvent.submit(go.closest("form") as HTMLFormElement);
    await flush();
    expect(h.created).toEqual(["Tom's workspace"]);
    expect(h.trialCalls).toHaveLength(1);
  });

  it("a slow trial answer doesn't hold O2 past 3 s, and lands on the last step", async () => {
    let answerNow = () => {};
    h.trialGate = new Promise((resolve) => {
      answerNow = resolve;
    });
    h.trialAnswer = answer({ started: true, state: "trialing", plan: "pro" });
    await throughYou();
    rs.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole("radio", { name: /^Just me/ }));
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
      await act(async () => {
        await rs.advanceTimersByTimeAsync(2900);
      });
      expect(screen.getByRole("heading", { name: "Who's it for?" })).toBeTruthy();
      await act(async () => {
        await rs.advanceTimersByTimeAsync(200);
      });
    } finally {
      rs.useRealTimers();
    }
    expect(screen.getByRole("heading", { name: "What will you run in Moduo?" })).toBeTruthy();
    expect(document.querySelector('[data-slot="trial-line"]')).toBeNull();
    await act(async () => {
      answerNow();
    });
    await flush();
    expect(screen.getByText("You're on Pro for 14 days. No card needed.")).toBeTruthy();
  });

  it("a workspace that already exists isn't made again", async () => {
    h.workspaces = [{ id: "ws-0", name: "Earlier" }];
    await throughYou();
    await throughWho("Just me");
    expect(h.created).toEqual([]);
    expect(h.trialCalls).toHaveLength(1);
  });

  it("counts four steps before the answer, three for just me, four for two or a team", () => {
    expect(stepCount(null)).toBe(4);
    expect(stepCount("solo")).toBe(3);
    expect(stepCount("duo")).toBe(4);
    expect(stepCount("team")).toBe(4);
  });
});

describe("trial line", () => {
  it("a new trial per answer: Pro, Duo or Team for 14 days, no card", () => {
    expect(trialLine(answer({ started: true, state: "trialing", plan: "pro" }))).toBe(
      "You're on Pro for 14 days. No card needed.",
    );
    expect(trialLine(answer({ started: true, state: "trialing", plan: "duo" }))).toBe(
      "You're both on Duo for 14 days. No card needed.",
    );
    expect(trialLine(answer({ started: true, state: "trialing", plan: "team" }))).toBe(
      "You're on Team for 14 days. No card needed.",
    );
  });

  it("a trial already running counts the days it has left", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    const running = answer({
      state: "trialing",
      plan: "team",
      trial_ends_at: "2026-12-10T09:00:00Z",
      reason: "already_had_subscription",
    });
    expect(trialLine(running, now)).toBe("You're on Team for 9 days. No card needed.");
    expect(trialLine({ ...running, trial_ends_at: "2026-12-02T09:00:00Z" }, now)).toBe(
      "You're on Team for 1 day. No card needed.",
    );
  });

  it("a used trial is Free; founders, paying people and a failed call get no line", () => {
    expect(trialLine(answer({ state: "trial_used", reason: "already_had_subscription" }))).toBe(
      "You're on Free.",
    );
    expect(trialLine(answer({ state: "founder", plan: "founder", reason: "founder" }))).toBeNull();
    expect(trialLine(answer({ state: "paying", plan: "team" }))).toBeNull();
    expect(trialLine(answer({ state: "trial_available" }))).toBeNull();
    expect(trialLine(null)).toBeNull();
  });

  it("shows on the last step from what the server reported: Invite, for two", async () => {
    h.trialAnswer = answer({ started: true, state: "trialing", plan: "duo" });
    await throughYou();
    await throughWho("Two of us");
    expect(screen.queryByText(/You're both on Duo/)).toBeNull();
    await throughRun();
    expect(screen.getByRole("heading", { name: "Invite the other person" })).toBeTruthy();
    expect(screen.getByText("You're both on Duo for 14 days. No card needed.")).toBeTruthy();
  });

  it("shows nothing for a founder", async () => {
    h.trialAnswer = answer({ state: "founder", plan: "founder", reason: "founder" });
    await throughYou();
    await throughWho("Just me");
    expect(screen.queryByText(/You're on/)).toBeNull();
    expect(document.querySelector('[data-slot="trial-line"]')).toBeNull();
  });

  it("a used trial reads Free on the last step", async () => {
    h.trialAnswer = answer({ state: "trial_used", reason: "already_had_subscription" });
    await throughYou();
    await throughWho("Just me");
    expect(screen.getByText("You're on Free.")).toBeTruthy();
  });
});

describe("O6: a used trial with two or a team (AC14)", () => {
  const used = () => answer({ state: "trial_used", reason: "already_had_subscription" });

  it("a team whose trial is used sees O6 instead of Invite, with no trial line", async () => {
    h.trialAnswer = used();
    await throughYou();
    await throughWho("A team");
    await throughRun();
    expect(screen.getByRole("heading", { name: "Inviting needs Duo or Team" })).toBeTruthy();
    expect(
      screen.getByText(
        "You've used your free trial, so this workspace is on Free, which is for one person. You can invite people after you pick a plan.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Step 4 of 4")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Invite your team" })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(document.querySelector('[data-slot="trial-line"]')).toBeNull();
    // The step opens on See plans; the link is never the focused control.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "See plans" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue on my own" }));
    expect(h.navigate).toEqual([{ to: "/", replace: true }]);
  });

  it("two of us with a used trial: See plans opens the plans page", async () => {
    h.trialAnswer = used();
    await throughYou();
    await throughWho("Two of us");
    await throughRun();
    fireEvent.click(screen.getByRole("button", { name: "See plans" }));
    expect(h.navigate).toEqual([{ to: "/paywall", replace: true }]);
  });

  it("the plan read saying the trial is used is enough when start-trial didn't answer", async () => {
    h.trialAnswer = null;
    h.plan = { ...seats({ seat_limit: 1, trial_seats: null }), state: "trial_used", plan: "free" };
    await throughYou();
    await throughWho("A team");
    await throughRun();
    expect(screen.getByRole("heading", { name: "Inviting needs Duo or Team" })).toBeTruthy();
  });

  it("a trial running, or none used yet, shows Invite", async () => {
    h.trialAnswer = answer({ started: true, state: "trialing", plan: "team" });
    h.plan = seats();
    await throughYou();
    await throughWho("A team");
    await throughRun();
    expect(screen.getByRole("heading", { name: "Invite your team" })).toBeTruthy();
    expect(screen.getByText("You're on Team for 14 days. No card needed.")).toBeTruthy();
  });
});

describe("Invite's trial line", () => {
  it("falls back to the plan read when start-trial didn't answer", async () => {
    h.trialAnswer = null;
    h.plan = seats();
    await throughYou();
    await throughWho("A team");
    await throughRun();
    expect(screen.getByRole("heading", { name: "Invite your team" })).toBeTruthy();
    expect(document.querySelector('[data-slot="trial-line"]')?.textContent).toMatch(
      /^You're on Team for \d+ days?\. No card needed\.$/,
    );
  });
});

describe("Invite on the page (AC13)", () => {
  async function toInvite(madeFor: "Two of us" | "A team" = "A team") {
    h.trialAnswer = answer({ started: true, state: "trialing", plan: "team" });
    h.plan = seats();
    await throughYou();
    fireEvent.change(screen.getByRole("textbox", { name: "Workspace name" }), {
      target: { value: "Becker Studio" },
    });
    await throughWho(madeFor);
    await throughRun();
  }

  it("sends one invite per address, as a member, to the new workspace, then opens the app", async () => {
    await toInvite();
    const first = screen.getAllByRole("textbox", { name: "Email address" })[0];
    fireEvent.change(first, { target: { value: "anna@becker.studio" } });
    fireEvent.change(screen.getAllByRole("textbox", { name: "Email address" })[1], {
      target: { value: "marek@becker.studio" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send 2 invites" }));
    await flush();
    expect(h.invites).toEqual([
      { workspaceId: "ws-1", email: "anna@becker.studio", role: "editor" },
      { workspaceId: "ws-1", email: "marek@becker.studio", role: "editor" },
    ]);
    expect(h.navigate).toEqual([{ to: "/", replace: true }]);
  });

  it("Later skips Invite and opens the app", async () => {
    await toInvite("Two of us");
    fireEvent.click(screen.getByRole("button", { name: "Later" }));
    expect(h.invites).toEqual([]);
    expect(h.navigate).toEqual([{ to: "/", replace: true }]);
  });

  it("a refused invite keeps its row with a line; the one that went leaves the list", async () => {
    h.inviteFails = new Set(["marek@becker.studio"]);
    await toInvite();
    fireEvent.change(screen.getAllByRole("textbox", { name: "Email address" })[0], {
      target: { value: "anna@becker.studio" },
    });
    fireEvent.change(screen.getAllByRole("textbox", { name: "Email address" })[1], {
      target: { value: "marek@becker.studio" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send 2 invites" }));
    await flush();
    expect(h.navigate).toEqual([]);
    const rows = screen.getAllByRole("textbox", { name: "Email address" }) as HTMLInputElement[];
    expect(rows.map((row) => row.value)).toEqual(["marek@becker.studio", ""]);
    expect(screen.getByRole("alert").textContent).toBe("We couldn't send this invite. Try again.");
    // Trying again sends only the one that didn't go.
    h.inviteFails = new Set();
    fireEvent.click(screen.getByRole("button", { name: "Send invites" }));
    await flush();
    expect(h.invites.map((invite) => invite.email)).toEqual([
      "anna@becker.studio",
      "marek@becker.studio",
    ]);
    expect(h.navigate).toEqual([{ to: "/", replace: true }]);
  });

  it("the person's own address is already in the workspace: its row says so and isn't sent", async () => {
    await toInvite();
    fireEvent.change(screen.getAllByRole("textbox", { name: "Email address" })[0], {
      target: { value: "Tom@Becker.studio" },
    });
    fireEvent.blur(screen.getAllByRole("textbox", { name: "Email address" })[0]);
    expect(screen.getByText("Already in Becker Studio")).toBeTruthy();
    const send = screen.getByRole("button", { name: "Send invites" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.submit(send.closest("form") as HTMLFormElement);
    await flush();
    expect(h.invites).toEqual([]);
    expect(h.navigate).toEqual([]);
  });
});

describe("AO-6 review cases", () => {
  it("a team trial the plan read hasn't caught up with leaves the room to the server", async () => {
    // start-trial says Team started; the read still sees a Free owner with one seat.
    h.trialAnswer = answer({ started: true, state: "trialing", plan: "team" });
    h.plan = {
      ...seats({ owner_plan: "free", seat_limit: 1, trial_seats: null }),
      state: "trialing",
    };
    await throughYou();
    await throughWho("A team");
    await throughRun();
    expect(screen.getAllByRole("textbox", { name: "Email address" })).toHaveLength(1);
    expect(document.querySelector('[data-slot="seats-line"]')).toBeNull();
  });

  it("a slow start-trial that answers trial_used after O2's wait still leads to O6", async () => {
    let answerNow = () => {};
    h.trialGate = new Promise((resolve) => {
      answerNow = resolve;
    });
    h.trialAnswer = answer({ state: "trial_used", reason: "already_had_subscription" });
    await throughYou();
    rs.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole("radio", { name: /^A team/ }));
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
      await act(async () => {
        await rs.advanceTimersByTimeAsync(3100);
      });
    } finally {
      rs.useRealTimers();
    }
    expect(screen.getByRole("heading", { name: "What will you run in Moduo?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /^A software team/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await act(async () => {
      answerNow();
    });
    await flush();
    expect(screen.getByRole("heading", { name: "Inviting needs Duo or Team" })).toBeTruthy();
  });

  it("with no workspace of their own, a team ends on O3 as its last step", async () => {
    h.workspaces = [{ id: "ws-other", name: "Someone else's", owner_id: "someone-else" }];
    await throughYou();
    await throughWho("A team");
    expect(screen.getByText("Step 3 of 3")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /^A software team/ }));
    fireEvent.click(screen.getByRole("button", { name: "Start using Moduo" }));
    await flush();
    expect(h.navigate).toEqual([{ to: "/", replace: true }]);
    expect(h.planReads).toEqual([]);
  });

  it("an address with an invite pending from an earlier visit isn't sent again", async () => {
    h.workspaces = [{ id: "ws-0", name: "Becker Studio", owner_id: ME_ID }];
    h.pendingInvites = [{ email: "anna@becker.studio", status: "pending" }];
    h.trialAnswer = answer({ started: true, state: "trialing", plan: "team" });
    h.plan = seats();
    await throughYou();
    await throughWho("A team");
    await throughRun();
    fireEvent.change(screen.getAllByRole("textbox", { name: "Email address" })[0], {
      target: { value: "anna@becker.studio" },
    });
    fireEvent.blur(screen.getAllByRole("textbox", { name: "Email address" })[0]);
    expect(screen.getByText("Already invited")).toBeTruthy();
    const send = screen.getByRole("button", { name: "Send invites" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(h.invites).toEqual([]);
  });

  it("an expired invite doesn't hold its address", async () => {
    h.workspaces = [{ id: "ws-0", name: "Becker Studio", owner_id: ME_ID }];
    h.pendingInvites = [
      { email: "anna@becker.studio", status: "pending", expires_at: "2020-01-01T00:00:00Z" },
    ] as never;
    h.trialAnswer = answer({ started: true, state: "trialing", plan: "team" });
    h.plan = seats();
    await throughYou();
    await throughWho("A team");
    await throughRun();
    fireEvent.change(screen.getAllByRole("textbox", { name: "Email address" })[0], {
      target: { value: "anna@becker.studio" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send invites" }));
    await flush();
    expect(h.invites.map((invite) => invite.email)).toEqual(["anna@becker.studio"]);
  });

  it("a double Send sends each address once", async () => {
    h.trialAnswer = answer({ started: true, state: "trialing", plan: "team" });
    h.plan = seats();
    await throughYou();
    await throughWho("A team");
    await throughRun();
    fireEvent.change(screen.getAllByRole("textbox", { name: "Email address" })[0], {
      target: { value: "anna@becker.studio" },
    });
    const send = screen.getByRole("button", { name: "Send invites" });
    fireEvent.submit(send.closest("form") as HTMLFormElement);
    fireEvent.submit(send.closest("form") as HTMLFormElement);
    await flush();
    expect(h.invites.map((invite) => invite.email)).toEqual(["anna@becker.studio"]);
  });
});

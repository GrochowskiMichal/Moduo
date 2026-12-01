// AC11 and AC12 (specs/auth-onboarding.md, AO-5): O2 records who it's for and
// names the workspace; O3 shows six equal tiles worded by O2 plus "Something
// else" and stores the role; every answer ends on O3 until AO-6 adds Invite;
// the last step's trial line follows the plan start-trial reports.
// Tile heights need layout: they're measured in a browser (the PR's live check).
// Run: bun run --cwd apps/app test src/features/onboarding/onboarding-flow.test.tsx
import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import type { TrialAnswer } from "../billing/checkout";

const h = rs.hoisted(() => {
  const state = {
    navigate: [] as Array<{ to: string }>,
    trialCalls: [] as Array<{ token: string | null; madeFor: string | undefined }>,
    trialAnswer: null as unknown,
    /** When set, start-trial answers only once this settles (a slow server). */
    trialGate: null as Promise<void> | null,
    workspaces: [] as Array<{ id: string; name: string }>,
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
        state.workspaces.push({ id: `ws-${state.created.length}`, name });
        return state.workspaces.at(-1);
      },
    },
  };
  state.auth = {
    accessToken: "token-1",
    isSignedIn: true,
    loading: false,
    runtime,
    userId: "00000000-0000-4000-8000-0000000000a5",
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

  it("a team: the tiles take the team's words, and until Invite (AO-6) it ends on O3", async () => {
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
    expect(screen.getByText("Step 3 of 3")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start using Moduo" })).toBeTruthy();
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
    h.trialAnswer = answer({ started: true, state: "trialing", plan: "team" });
    await throughYou();
    rs.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole("radio", { name: /^A team/ }));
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
    expect(screen.getByText("You're on Team for 14 days. No card needed.")).toBeTruthy();
  });

  it("a workspace that already exists isn't made again", async () => {
    h.workspaces = [{ id: "ws-0", name: "Earlier" }];
    await throughYou();
    await throughWho("Just me");
    expect(h.created).toEqual([]);
    expect(h.trialCalls).toHaveLength(1);
  });

  it("counts four steps before the answer and three after it, for now for every answer", () => {
    expect(stepCount(null)).toBe(4);
    expect(stepCount("solo")).toBe(3);
    // Interim until AO-6 adds Invite: two of us and a team end on O3.
    expect(stepCount("duo")).toBe(3);
    expect(stepCount("team")).toBe(3);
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

  it("shows on the last step from what the server reported", async () => {
    h.trialAnswer = answer({ started: true, state: "trialing", plan: "duo" });
    await throughYou();
    await throughWho("Two of us");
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
    await throughWho("A team");
    expect(screen.getByText("You're on Free.")).toBeTruthy();
  });
});

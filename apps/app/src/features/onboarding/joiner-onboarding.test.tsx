// AC8 (specs/auth-onboarding.md, AO-7): after an invite's code, a new person
// gets You, then What you'll run in the team wording, then the workspace they
// joined. No Who it's for, no workspace made, no trial asked for, and no
// `madeFor` stored (the app gate would send it to start-trial later).
// Run: bun run --cwd apps/app test src/features/onboarding/joiner-onboarding.test.tsx
import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const h = rs.hoisted(() => {
  const state = {
    navigate: [] as Array<{ to: string }>,
    search: { joined: 1 } as { joined?: 1 },
    trialCalls: 0,
    workspaces: [{ id: "w-north" }] as Array<{ id: string }>,
    created: 0,
    auth: null as unknown,
  };
  const runtime = {
    auth: { getLocalAuthState: async () => ({ data: { displayName: "Tom Becker" } }) },
    workspace: {
      list: async () => state.workspaces,
      create: async () => {
        state.created += 1;
      },
    },
  };
  state.auth = {
    accessToken: "token-1",
    isSignedIn: true,
    loading: false,
    runtime,
    userId: "u-tom",
  };
  return state;
});

rs.mock("@/providers/auth-provider", () => ({ useAuth: () => h.auth }));
// One navigate for every render, as the router's own is.
const navigate = (to: { to: string }) => {
  h.navigate.push(to);
  return Promise.resolve();
};
rs.mock("@tanstack/react-router", () => ({
  useSearch: () => h.search,
  useNavigate: () => navigate,
}));
rs.mock("@/features/onboarding/save-you", () => ({
  saveYou: async () => ({ ok: true, photoFailed: false }),
}));
rs.mock("@/features/billing/checkout", () => ({
  startTrial: async () => {
    h.trialCalls += 1;
    return null;
  },
}));

import { currentPreferences, DEFAULT_PREFERENCES, updatePreferences } from "@/lib/preferences";
import { OnboardingPage } from "@/routes/pages/onboarding-page";

const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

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
  h.search = { joined: 1 };
  h.trialCalls = 0;
  h.workspaces = [{ id: "w-north" }];
  h.created = 0;
});
afterEach(cleanup);

describe("the joiner's onboarding (AO-7 AC8)", () => {
  it("You, then What you'll run in the team wording, then the workspace; no trial", async () => {
    render(<OnboardingPage />);
    await flush();
    expect(screen.getByRole("heading", { name: "What should we call you?" })).toBeTruthy();
    expect(screen.getByText("Step 1 of 2")).toBeTruthy();
    // The account's name fills the field.
    expect((screen.getByRole("textbox", { name: "Your name" }) as HTMLInputElement).value).toBe(
      "Tom Becker",
    );
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await flush();

    // No Who it's for: straight to What you'll run, the last step.
    expect(screen.queryByRole("heading", { name: "Who's it for?" })).toBeNull();
    expect(screen.getByText("Step 2 of 2")).toBeTruthy();
    const group = screen.getByRole("radiogroup", { name: "What will you run in Moduo?" });
    expect(
      within(group)
        .getAllByRole("radio")
        .map((tile) => tile.querySelector("span")?.textContent ?? ""),
    ).toEqual([
      "An agency or studio",
      "A company or startup",
      "A software team",
      "A content team",
      "A class or study group",
      "A club or community",
    ]);
    expect(screen.queryByText(/No card needed|You're on Free/)).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: /^A software team/ }));
    fireEvent.click(screen.getByRole("button", { name: "Start using Moduo" }));
    await flush();

    expect(h.navigate).toEqual([{ to: "/", replace: true }]);
    const stored = currentPreferences().tasksOnboarding;
    expect(stored.role).toBe("developer");
    expect(stored.roleAt).toBeTruthy();
    expect(stored.madeFor ?? null).toBeNull();
    expect(h.created).toBe(0);
    expect(h.trialCalls).toBe(0);
  });

  it("with no workspace it's the person's own onboarding instead", async () => {
    h.workspaces = [];
    render(<OnboardingPage />);
    await flush();
    expect(h.navigate).toEqual([{ to: "/onboarding", replace: true }]);
  });

  it("a failed workspace read keeps the joiner's steps", async () => {
    const auth = h.auth as { runtime: { workspace: { list: () => Promise<unknown> } } };
    const list = auth.runtime.workspace.list;
    auth.runtime.workspace.list = async () => {
      throw new Error("offline");
    };
    try {
      render(<OnboardingPage />);
      await flush();
      expect(h.navigate).toEqual([]);
      expect(screen.getByText("Step 1 of 2")).toBeTruthy();
    } finally {
      auth.runtime.workspace.list = list;
    }
  });

  it("without the flag it's the usual onboarding", async () => {
    h.search = {};
    render(<OnboardingPage />);
    await flush();
    expect(screen.getByText("Step 1 of 4")).toBeTruthy();
  });
});

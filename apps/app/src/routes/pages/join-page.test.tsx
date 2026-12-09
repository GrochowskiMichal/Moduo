import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { PENDING_JOIN_KEY } from "@/features/workspaces/invite-join";
import type { InvitePreview } from "@/features/workspaces/invite-join";
import { storageKey } from "@/features/workspaces/workspace-mappers";
import type { ModuoRuntime } from "@/lib/runtime";
import { AuthContext, type AuthContextValue } from "@/providers/auth-provider";

const h = rs.hoisted(() => ({
  search: { invite: "ab+cd/ef==" } as { invite?: string; refused?: string },
  navigate: [] as unknown[],
}));

// One navigate for every render, as the router's own is.
const navigate = (to: unknown) => {
  h.navigate.push(to);
  return Promise.resolve();
};
rs.mock("@tanstack/react-router", () => ({
  useNavigate: () => navigate,
  useSearch: () => h.search,
}));

import { JoinPage } from "./join-page";

const TOKEN = "ab+cd/ef==";
const NAMES = { workspaceName: "Northwind Studio", inviterName: "Jamie Ross" };
const VALID: InvitePreview = {
  state: "valid",
  ...NAMES,
  email: "tom@becker.studio",
  roleName: "Member",
  roleKey: "member",
};

type Calls = {
  previews: string[];
  joins: string[];
  signOuts: number;
  verified: string[];
  created: number;
};

function fakeRuntime(
  preview: (token: string) => InvitePreview,
  join: (token: string) => Promise<unknown> = async () => ({ workspace_id: "w-north" }),
  workspaces: { id: string }[] = [],
): { runtime: ModuoRuntime; calls: Calls } {
  const calls: Calls = { previews: [], joins: [], signOuts: 0, verified: [], created: 0 };
  const runtime = {
    capabilities: { hasLocalMnemonic: false },
    auth: {
      sendOtp: async () => ({ data: {}, error: null }),
      verifyOtp: async ({ token }: { token: string }) => {
        calls.verified.push(token);
        return { data: { isNewUser: true, user: { id: "u-tom" } }, error: null };
      },
    },
    workspace: {
      previewInvite: async (token: string) => {
        calls.previews.push(token);
        return preview(token);
      },
      joinInvite: (token: string) => {
        calls.joins.push(token);
        return join(token);
      },
      list: async () => workspaces,
      create: async () => {
        calls.created += 1;
      },
    },
  } as unknown as ModuoRuntime;
  return { runtime, calls };
}

function authValue(
  runtime: ModuoRuntime,
  signedIn: boolean,
  signOut: () => Promise<void> = async () => {},
): AuthContextValue {
  return {
    userId: signedIn ? "u-tom" : null,
    userEmail: signedIn ? "tom@gmail.com" : null,
    accessToken: signedIn ? "token" : null,
    isSignedIn: signedIn,
    loading: false,
    configError: null,
    runtime,
    planTier: "free",
    signOut,
    refreshPlanTier: async () => {},
  };
}

function renderJoin(value: AuthContextValue) {
  const view = render(
    <AuthContext.Provider value={value}>
      <JoinPage />
    </AuthContext.Provider>,
  );
  return {
    ...view,
    rerenderWith: (next: AuthContextValue) =>
      view.rerender(
        <AuthContext.Provider value={next}>
          <JoinPage />
        </AuthContext.Provider>,
      ),
  };
}

const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

/** The context card's words (its tile apart), or null when there is none. */
function contextCard(): string | null {
  const card = document.querySelector('[data-slot="invite-context"]');
  if (!card) return null;
  const tile = card.querySelector('[data-slot="context-card-tile"]')?.textContent ?? "";
  expect(tile).toBe("N");
  return card.textContent?.slice(tile.length) ?? null;
}

/** The text of the paragraph holding `start`, whole (addresses sit in their own <b>). */
function paragraphStarting(start: string): string | null {
  const p = [...document.querySelectorAll("p")].find((el) => el.textContent?.startsWith(start));
  return p?.textContent ?? null;
}

const email = () => screen.getByRole("textbox", { name: "Email" }) as HTMLInputElement;

beforeEach(() => {
  h.search = { invite: TOKEN };
  h.navigate = [];
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(cleanup);

describe("JoinPage signed-out invite is one page (AO-7 AC8)", () => {
  it("I1: the workspace and inviter in a context card, the invited address filled, the note", async () => {
    const { runtime, calls } = fakeRuntime(() => VALID);
    renderJoin(authValue(runtime, false));

    expect(await screen.findByRole("heading", { name: "Join Northwind Studio" })).toBeTruthy();
    expect(contextCard()).toBe("Northwind StudioInvited by Jamie Ross");
    expect(screen.getByText("We'll email you a 6-digit code to join.")).toBeTruthy();
    expect(email().value).toBe("tom@becker.studio");
    expect(screen.getByText("The invite was sent to this address.")).toBeTruthy();
    expect(calls.previews).toEqual([TOKEN]);
  });

  it("I2: the code comes on the same card under the same context card; the code joins, no trial", async () => {
    const { runtime, calls } = fakeRuntime(() => VALID);
    renderJoin(authValue(runtime, false));
    await screen.findByRole("heading", { name: "Join Northwind Studio" });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    });
    expect(screen.getByRole("heading", { name: "Check your email" })).toBeTruthy();
    expect(contextCard()).toBe("Northwind StudioInvited by Jamie Ross");
    expect(h.navigate).toEqual([]);

    await act(async () => {
      fireEvent.change(document.querySelector('input[autocomplete="one-time-code"]') as Element, {
        target: { value: "482913" },
      });
    });
    await flush();
    expect(calls.verified).toEqual(["482913"]);
    expect(calls.joins).toEqual([TOKEN]);
    // The workspace they joined is the one the app opens.
    expect(window.localStorage.getItem(storageKey("u-tom"))).toBe("w-north");
    // No workspace of their own and no trial on this path (call 26a; joiner-onboarding.test.tsx).
    expect(calls.created).toBe(0);
  });

  it("keeps the code card while the session arrives, never flashing I3", async () => {
    const { runtime } = fakeRuntime(() => VALID);
    const view = renderJoin(authValue(runtime, false));
    await screen.findByRole("heading", { name: "Join Northwind Studio" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    });

    view.rerenderWith(authValue(runtime, true));
    await flush();
    expect(screen.getByRole("heading", { name: "Check your email" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Join" })).toBeNull();
  });

  it("keeps the code card through a session check and a new runtime, without reading again", async () => {
    const { runtime, calls } = fakeRuntime(() => VALID);
    const view = renderJoin(authValue(runtime, false));
    await screen.findByRole("heading", { name: "Join Northwind Studio" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    });

    view.rerenderWith({ ...authValue(runtime, true), loading: true });
    await flush();
    expect(screen.getByRole("heading", { name: "Check your email" })).toBeTruthy();
    // The provider keeps one runtime; were it to change, the page still doesn't read the used invite again.
    view.rerenderWith(authValue({ ...runtime } as ModuoRuntime, true));
    await flush();
    expect(calls.previews).toEqual([TOKEN]);
    expect(screen.queryByRole("heading", { name: "This invite has been used" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Join" })).toBeNull();
  });

  it("an invite that can't be read: I1 without the context card, never a blank", async () => {
    for (const state of ["unavailable", "not_found", "rate_limited"] as const) {
      const { runtime } = fakeRuntime(() => ({ state }));
      renderJoin(authValue(runtime, false));
      expect(await screen.findByRole("heading", { name: "Join Moduo" })).toBeTruthy();
      expect(contextCard()).toBeNull();
      expect(email().value).toBe("");
      expect(screen.queryByText("The invite was sent to this address.")).toBeNull();
      cleanup();
    }
  });

  it("a read that throws, or no runtime at all, still shows I1 without the card", async () => {
    const { runtime } = fakeRuntime(() => {
      throw new Error("boom");
    });
    renderJoin(authValue(runtime, false));
    expect(await screen.findByRole("heading", { name: "Join Moduo" })).toBeTruthy();
    cleanup();

    // No runtime: the page leaves the mark for the sign-in panel, which shows what /auth shows then.
    renderJoin({ ...authValue(runtime, false), runtime: null });
    await flush();
    expect(document.querySelector('[data-slot="auth-checking"]')).toBeNull();
    expect(document.querySelector('[data-slot="auth-card"]')).toBeTruthy();
    expect(contextCard()).toBeNull();
  });

  it("I5 and I6 signed out: Sign in to Moduo, without carrying the dead invite into sign-in", async () => {
    const cases: [InvitePreview, string, string][] = [
      [
        { state: "expired", ...NAMES },
        "This invite has expired",
        "Ask Jamie Ross to send a new one.",
      ],
      [
        { state: "used", ...NAMES },
        "This invite has been used",
        "It already brought someone into Northwind Studio. If that was you, sign in.",
      ],
    ];
    for (const [preview, title, line] of cases) {
      const { runtime } = fakeRuntime(() => preview);
      renderJoin(authValue(runtime, false));
      expect(await screen.findByRole("heading", { name: title })).toBeTruthy();
      expect(screen.getByText(line)).toBeTruthy();
      expect(contextCard()).toBe("Northwind StudioInvited by Jamie Ross");
      fireEvent.click(screen.getByRole("button", { name: "Sign in to Moduo" }));
      expect(h.navigate.at(-1)).toEqual({ to: "/auth", replace: true });
      expect(window.localStorage.getItem(PENDING_JOIN_KEY)).toBeNull();
      cleanup();
    }
  });

  it("warns once the field holds another address, and says nothing on an empty one (call 8b)", async () => {
    const { runtime } = fakeRuntime(() => VALID);
    renderJoin(authValue(runtime, false));
    await screen.findByRole("heading", { name: "Join Northwind Studio" });
    const warning = `This invite is for ${VALID.email}. Another address won't join the workspace.`;
    expect(screen.queryByText(warning)).toBeNull();
    fireEvent.change(email(), { target: { value: "tom@gmail.com" } });
    expect(screen.queryByText("The invite was sent to this address.")).toBeNull();
    expect(screen.getByText(warning)).toBeTruthy();
    fireEvent.change(email(), { target: { value: "  " } });
    expect(screen.queryByText(warning)).toBeNull();
    fireEvent.change(email(), { target: { value: " Tom@Becker.studio" } });
    expect(screen.getByText("The invite was sent to this address.")).toBeTruthy();
    expect(screen.queryByText(warning)).toBeNull();
  });

  it("words the context card without Invited by when the inviter has no name", async () => {
    const { runtime } = fakeRuntime(() => ({ ...VALID, inviterName: null }));
    renderJoin(authValue(runtime, false));
    await screen.findByRole("heading", { name: "Join Northwind Studio" });
    expect(contextCard()).toBe("Northwind Studio");
  });
});

describe("JoinPage signed-in invite states (AO-7 AC9)", () => {
  it("I3: the role and the address; Join joins and lands in the workspace", async () => {
    const { runtime, calls } = fakeRuntime(() => VALID);
    renderJoin(authValue(runtime, true));

    expect(await screen.findByRole("heading", { name: "Join Northwind Studio?" })).toBeTruthy();
    expect(paragraphStarting("You'll join as")).toBe(
      "You'll join as a member, signed in as tom@gmail.com.",
    );
    expect(contextCard()).toBe("Northwind StudioInvited by Jamie Ross");
    const buttons = screen.getAllByRole("button").map((b) => b.textContent);
    expect(buttons).toEqual(["Not now", "Join"]);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Join" }));
    });
    expect(calls.joins).toEqual([TOKEN]);
    expect(window.localStorage.getItem(storageKey("u-tom"))).toBe("w-north");
    expect(h.navigate).toEqual([{ to: "/", replace: true }]);
  });

  it("I3 names a custom role and picks the article", async () => {
    const { runtime } = fakeRuntime(() => ({ ...VALID, roleKey: null, roleName: "Editor" }));
    renderJoin(authValue(runtime, true));
    await screen.findByRole("heading", { name: "Join Northwind Studio?" });
    expect(paragraphStarting("You'll join as")).toBe(
      "You'll join as an Editor, signed in as tom@gmail.com.",
    );
  });

  it("Not now leaves without joining", async () => {
    const { runtime, calls } = fakeRuntime(() => VALID);
    renderJoin(authValue(runtime, true));
    await screen.findByRole("heading", { name: "Join Northwind Studio?" });
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(calls.joins).toEqual([]);
    expect(h.navigate).toEqual([{ to: "/", replace: true }]);
  });

  it("I4: another address names both; Sign in as signs out and stays for I1", async () => {
    let signedOut = 0;
    const { runtime } = fakeRuntime((token) =>
      signedOut
        ? { ...VALID, email: "tom@becker.studio" }
        : { state: "other_address", ...NAMES, maskedEmail: "t•••@becker.studio" },
    );
    const view = renderJoin(
      authValue(runtime, true, async () => {
        signedOut += 1;
      }),
    );

    expect(
      await screen.findByRole("heading", { name: "This invite is for another address" }),
    ).toBeTruthy();
    expect(paragraphStarting("Jamie Ross invited")).toBe(
      "Jamie Ross invited t•••@becker.studio, and you're signed in as tom@gmail.com.",
    );
    expect(contextCard()).toBe("Northwind StudioInvited by Jamie Ross");
    expect(screen.getByRole("button", { name: "Go to my workspaces" })).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sign in as t•••@becker.studio" }));
    });
    expect(signedOut).toBe(1);
    expect(h.navigate).toEqual([]);

    view.rerenderWith(authValue(runtime, false));
    expect(await screen.findByRole("heading", { name: "Join Northwind Studio" })).toBeTruthy();
    expect(email().value).toBe("tom@becker.studio");
  });

  it("I4 stays with a line when signing out fails", async () => {
    const { runtime } = fakeRuntime(() => ({
      state: "other_address",
      ...NAMES,
      maskedEmail: "t•••@becker.studio",
    }));
    renderJoin(
      authValue(runtime, true, async () => {
        throw new Error("offline");
      }),
    );
    await screen.findByRole("heading", { name: "This invite is for another address" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sign in as t•••@becker.studio" }));
    });
    expect(screen.getByRole("alert").textContent).toBe("We couldn't sign you out. Try again.");
    expect(h.navigate).toEqual([]);
  });

  it("I5 and I6 signed in: their words, and the way on is the person's workspaces", async () => {
    const cases: [InvitePreview, string, string][] = [
      [
        { state: "expired", ...NAMES },
        "This invite has expired",
        "Ask Jamie Ross to send a new one.",
      ],
      [
        { state: "expired", workspaceName: "Northwind Studio", inviterName: null },
        "This invite has expired",
        "Ask the person who invited you to send a new one.",
      ],
      [
        { state: "used", ...NAMES },
        "This invite has been used",
        "It already brought someone into Northwind Studio. If that was you, sign in.",
      ],
    ];
    for (const [preview, title, line] of cases) {
      h.navigate = [];
      const { runtime } = fakeRuntime(() => preview);
      renderJoin(authValue(runtime, true));
      expect(await screen.findByRole("heading", { name: title })).toBeTruthy();
      expect(screen.getByText(line)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Go to my workspaces" }));
      expect(h.navigate).toEqual([{ to: "/", replace: true }]);
      cleanup();
    }
  });

  it("Join that finds another address shows I4; one gone since shows I5", async () => {
    const { InviteEmailMismatchError } = await import("@/features/workspaces/invite-join");
    const { runtime } = fakeRuntime(
      () => VALID,
      () => Promise.reject(new InviteEmailMismatchError("t•••@becker.studio")),
    );
    renderJoin(authValue(runtime, true));
    await screen.findByRole("heading", { name: "Join Northwind Studio?" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Join" }));
    });
    expect(
      screen.getByRole("heading", { name: "This invite is for another address" }),
    ).toBeTruthy();
    cleanup();

    const gone = fakeRuntime(
      () => VALID,
      () => Promise.reject(new Error("Invalid or expired invite")),
    );
    renderJoin(authValue(gone.runtime, true));
    await screen.findByRole("heading", { name: "Join Northwind Studio?" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Join" }));
    });
    expect(screen.getByRole("heading", { name: "This invite has expired" })).toBeTruthy();
  });

  it("already a member goes in; a failed Join keeps I3 with a line to try again", async () => {
    const member = fakeRuntime(
      () => VALID,
      () => Promise.reject(new Error("You're already a member of this workspace.")),
    );
    renderJoin(authValue(member.runtime, true));
    await screen.findByRole("heading", { name: "Join Northwind Studio?" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Join" }));
    });
    expect(h.navigate).toEqual([{ to: "/", replace: true }]);
    cleanup();

    h.navigate = [];
    const offline = fakeRuntime(
      () => VALID,
      () => Promise.reject(new Error("Failed to fetch")),
    );
    renderJoin(authValue(offline.runtime, true));
    await screen.findByRole("heading", { name: "Join Northwind Studio?" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Join" }));
    });
    expect(screen.getByRole("alert").textContent).toBe(
      "We couldn't join you. Try again in a minute.",
    );
    expect((screen.getByRole("button", { name: "Join" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(h.navigate).toEqual([]);
  });

  it("a refusal the code brought back shows I5 or I4, unless the read names the state", async () => {
    h.search = { invite: TOKEN, refused: "gone" };
    const unread = fakeRuntime(() => ({ state: "unavailable" }));
    renderJoin(authValue(unread.runtime, true));
    expect(await screen.findByRole("heading", { name: "This invite has expired" })).toBeTruthy();
    cleanup();

    const used = fakeRuntime(() => ({ state: "used", ...NAMES }));
    renderJoin(authValue(used.runtime, true));
    expect(await screen.findByRole("heading", { name: "This invite has been used" })).toBeTruthy();
    cleanup();

    h.search = { invite: TOKEN, refused: "other_address" };
    h.navigate = [];
    const other = fakeRuntime(() => ({ state: "unavailable" }));
    renderJoin(authValue(other.runtime, true));
    expect(
      await screen.findByRole("heading", { name: "This invite is for another address" }),
    ).toBeTruthy();
    expect(paragraphStarting("You're signed in as")).toBe("You're signed in as tom@gmail.com.");
    // The reason leaves the address once read, so a reload or Back doesn't repeat it.
    expect(h.navigate).toEqual([{ to: "/join", search: { invite: TOKEN }, replace: true }]);
    cleanup();

    // A readable invite always wins over a leftover reason.
    const valid = fakeRuntime(() => VALID);
    renderJoin(authValue(valid.runtime, true));
    expect(await screen.findByRole("heading", { name: "Join Northwind Studio?" })).toBeTruthy();
  });

  it("an invite that can't be read signed in: Join this workspace?, no context card", async () => {
    const { runtime } = fakeRuntime(() => ({ state: "unavailable" }));
    renderJoin(authValue(runtime, true));
    expect(await screen.findByRole("heading", { name: "Join this workspace?" })).toBeTruthy();
    expect(paragraphStarting("You're signed in as")).toBe("You're signed in as tom@gmail.com.");
    expect(contextCard()).toBeNull();
  });

  it("a link with no invite in it says so", async () => {
    h.search = {};
    const { runtime, calls } = fakeRuntime(() => VALID);
    renderJoin(authValue(runtime, true));
    expect(screen.getByRole("heading", { name: "This invite link is incomplete" })).toBeTruthy();
    expect(calls.previews).toEqual([]);
  });
});

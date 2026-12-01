import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, render, screen } from "@testing-library/react";

import { isAccountDeletedMarked, markAccountDeleted } from "../../features/settings/delete-account";
import { AuthPage } from "./auth-page";

const h = rs.hoisted(() => ({
  search: {} as { deleted?: 1 },
  auth: { isSignedIn: false, loading: false },
  navigate: rs.fn((_to: unknown) => Promise.resolve()),
}));

rs.mock("@tanstack/react-router", () => ({
  useNavigate: () => h.navigate,
  useSearch: () => h.search,
}));
rs.mock("../../providers/auth-provider", () => ({
  useAuth: () => h.auth,
}));
rs.mock("../../components/auth/email-auth-panel", () => ({
  // The panel draws the notice it's handed (email-auth-panel.test.tsx); here it says which.
  EmailAuthPanel: ({ notice }: { notice?: string | null }) => (
    <div>
      sign-in form
      {notice ? <p role="status">{notice}</p> : null}
    </div>
  ),
}));
rs.mock("../../features/settings/about", () => ({ IS_STAGING_PORTAL: false }));

beforeEach(() => {
  h.search = {};
  h.auth = { isSignedIn: false, loading: false };
  h.navigate.mockClear();
  window.sessionStorage.clear();
});

afterEach(() => cleanup());

describe("AuthPage — deleted notice (PRIV-2 AC11)", () => {
  it("says the account and its data were deleted when the Danger zone sent you here", () => {
    markAccountDeleted();
    h.search = { deleted: 1 };
    render(<AuthPage />);

    expect(screen.getByRole("status").textContent).toBe("deleted");
    expect(screen.getByText("sign-in form")).toBeTruthy();
  });

  it("shows it once: signed out, the marker goes, so a reload says nothing", () => {
    markAccountDeleted();
    h.search = { deleted: 1 };
    render(<AuthPage />);
    expect(isAccountDeletedMarked()).toBe(false);

    cleanup();
    render(<AuthPage />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says nothing on a plain visit", () => {
    render(<AuthPage />);

    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText("sign-in form")).toBeTruthy();
  });

  it("says nothing for a link that only carries the flag", () => {
    h.search = { deleted: 1 };
    render(<AuthPage />);

    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps the notice up while the sign-out that follows the deletion is still running", () => {
    markAccountDeleted();
    h.search = { deleted: 1 };
    h.auth = { isSignedIn: true, loading: false };
    render(<AuthPage />);

    expect(h.navigate).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe("deleted");
    expect(isAccountDeletedMarked()).toBe(true);
  });

  it("still sends a signed-in visitor into the app, flag or not, when no deletion happened here", () => {
    h.auth = { isSignedIn: true, loading: false };
    h.search = { deleted: 1 };
    render(<AuthPage />);

    expect(h.navigate).toHaveBeenCalledWith({ to: "/", replace: true });
  });
});

describe("AuthPage — the canvas (AO-2)", () => {
  it("is the mark alone, centred, while the session is checked (S0)", () => {
    h.auth = { isSignedIn: false, loading: true };
    const { container } = render(<AuthPage />);

    expect(screen.getByRole("status").textContent).toBe("Checking your session");
    expect(screen.queryByText("sign-in form")).toBeNull();
    expect(container.querySelectorAll("svg")).toHaveLength(1);
  });

  it("hangs the card from the shared top offset on the theme's own surface (AC1, AC22)", () => {
    const { container } = render(<AuthPage />);
    const screenEl = container.querySelector('[data-slot="auth-screen"]') as HTMLElement;

    expect(screenEl.textContent).toContain("sign-in form");
    // Tokens only: Dark, or the surface this device used last, comes from <html>.
    expect(screenEl.className).toContain("bg-background");
    expect(screenEl.className).toContain("pt-(--auth-card-top)");
  });

  it("asks the panel for one notice: an invite link's confirmation, an expired link, or a connecting app", async () => {
    window.history.replaceState(null, "", "/auth");
    const authUrl = await import("../../lib/auth-url");
    const cases: [string | null, string][] = [
      ["session", "confirmed"],
      ["error", "link_expired"],
    ];
    for (const [kind, notice] of cases) {
      const spy = rs.spyOn(authUrl, "ignoredAuthLink").mockReturnValue(kind as "session" | "error");
      render(<AuthPage />);
      expect(screen.getByRole("status").textContent).toBe(notice);
      spy.mockRestore();
      cleanup();
    }

    const { setPendingConsent } = await import("../../features/workspaces/pending-consent");
    setPendingConsent("auth-123");
    render(<AuthPage />);
    expect(screen.getByRole("status").textContent).toBe("connecting");
    window.localStorage.clear();
  });
});

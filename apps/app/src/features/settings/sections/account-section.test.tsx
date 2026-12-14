// BRAND-2 · Settings → Account: without a photo the profile picture is your
// initials on a neutral circle, never a placeholder image (brand brief 32).
import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, render, screen } from "@testing-library/react";

const mocks = rs.hoisted(() => {
  const runtime = {
    capabilities: { hasLocalMnemonic: false },
    auth: {
      getLocalAuthState: rs.fn(async () => ({ data: { displayName: "Tom Becker" } })),
    },
  };
  return {
    avatar: { current: null as string | null },
    auth: {
      runtime,
      userId: "u-tom",
      userEmail: "tom@becker.studio",
      accessToken: "token",
      signOut: async () => {},
    },
  };
});

rs.mock("../../../providers/auth-provider", () => ({ useAuth: () => mocks.auth }));
rs.mock("@tanstack/react-router", () => ({ useNavigate: () => () => {} }));
rs.mock("../../branding/profile-avatar", () => ({
  ensureProfileAvatar: async () => mocks.avatar.current,
}));

import { supabaseClient } from "../../../lib/runtime.web.client";
import { AccountSection } from "./account-section";

beforeEach(() => {
  mocks.avatar.current = null;
  // The provider line reads the cached session; keep the test off the network.
  rs.spyOn(supabaseClient.auth, "getSession").mockResolvedValue({
    data: { session: null },
    error: null,
  } as never);
});
afterEach(cleanup);

describe("AccountSection profile picture (BRAND-2)", () => {
  it("shows your initial on a neutral circle and no image when you have no photo", async () => {
    render(<AccountSection />);
    const button = await screen.findByRole("button", { name: "Change profile picture" });
    expect(await screen.findByText("T")).toBeTruthy();
    expect(button.querySelector("img")).toBeNull();
    expect(button.querySelector("[data-slot=avatar-fallback]")).not.toBeNull();
  });
});

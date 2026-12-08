// Settings → Chat → Link previews (CF-7, call 13): "Show link previews for my
// messages", on by default, kept on the server (`link_previews` through
// user_op_set_chat_prefs); off, your direct messages show no previews.

import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const mocks = rs.hoisted(() => {
  const state = {
    saved: [] as Array<Record<string, unknown>>,
    prefs: {
      noticeShowText: true,
      emailWhenAway: true,
      showOnline: true,
      showFocusTask: false,
      linkPreviews: true,
    },
    fail: false,
  };
  return {
    state,
    auth: { userId: "00000000-0000-4000-8000-000000000001" },
    toast: rs.fn(),
  };
});

rs.mock("../../../providers/auth-provider", () => ({ useAuth: () => mocks.auth }));
rs.mock("sonner", () => ({ toast: mocks.toast }));
rs.mock("../../../lib/notices/chat-prefs", () => ({
  readChatServerPrefs: async () => ({ ...mocks.state.prefs }),
  setChatServerPrefs: async (patch: Record<string, unknown>) => {
    mocks.state.saved.push(patch);
    if (mocks.state.fail) throw new Error("nope");
    mocks.state.prefs = { ...mocks.state.prefs, ...patch };
    return { ...mocks.state.prefs };
  },
}));

import { LinkPreviewsGroup } from "./chat-section";

afterEach(() => {
  cleanup();
  mocks.state.saved = [];
  mocks.state.prefs.linkPreviews = true;
  mocks.state.fail = false;
  mocks.toast.mockClear();
});

async function mount() {
  render(<LinkPreviewsGroup />);
  await act(async () => {
    await Promise.resolve();
  });
  return screen.getByRole("switch", { name: "Show link previews for my messages" });
}

describe("Link previews setting", () => {
  it("is on by default and says it is about direct messages", async () => {
    const sw = await mount();
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(/In direct messages/)).toBeTruthy();
  });

  it("turning it off saves link_previews: false on the server", async () => {
    const sw = await mount();
    await act(async () => {
      fireEvent.click(sw);
    });
    expect(mocks.state.saved).toEqual([{ linkPreviews: false }]);
    expect(sw.getAttribute("aria-checked")).toBe("false");
  });

  it("a failed save puts the switch back and says so", async () => {
    mocks.state.fail = true;
    const sw = await mount();
    await act(async () => {
      fireEvent.click(sw);
    });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(mocks.toast).toHaveBeenCalledTimes(1);
  });
});

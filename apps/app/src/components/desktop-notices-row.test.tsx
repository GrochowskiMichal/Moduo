// Chat-final call 9: the bell asks about desktop notices instead of Catch up.
// One quiet row, "Turn on desktop notices", while the browser hasn't decided;
// its button asks the browser; it shows once and never once allowed.

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { TooltipProvider } from "./ui/tooltip";

const h = rs.hoisted(() => ({
  state: "off" as string,
  enabled: [] as string[],
}));

rs.mock("../lib/notices/browser-push", () => ({
  browserPushState: async () => h.state,
  enableBrowserPush: async (_runtime: unknown, userId: string) => {
    h.enabled.push(userId);
    return "on";
  },
}));
rs.mock("../providers/auth-provider", () => ({
  useAuth: () => ({ runtime: { spine: {} }, userId: "me" }),
}));

import { CHAT_ASK_KEY } from "../lib/notices/chat-ask";
import { NOTICES_ROW_KEY, showNoticesRow } from "../lib/notices/notices-row";
import { DesktopNoticesRow } from "./desktop-notices-row";

let permission: NotificationPermission = "default";

beforeEach(() => {
  h.state = "off";
  h.enabled = [];
  permission = "default";
  window.localStorage.clear();
  (globalThis as { Notification?: unknown }).Notification = {
    get permission() {
      return permission;
    },
  };
});
afterEach(cleanup);

const show = () =>
  render(
    <TooltipProvider>
      <DesktopNoticesRow />
    </TooltipProvider>,
  );

describe("the bell's desktop notices row", () => {
  it("shows only while the browser hasn't decided, and never once put away", () => {
    expect(showNoticesRow("off", "default", false)).toBe(true);
    expect(showNoticesRow("off", "granted", false)).toBe(false);
    expect(showNoticesRow("on", "granted", false)).toBe(false);
    expect(showNoticesRow("denied", "denied", false)).toBe(false);
    expect(showNoticesRow("unsupported", null, false)).toBe(false);
    expect(showNoticesRow("off", "default", true)).toBe(false);
  });

  it("its button asks the browser, and the row goes for good", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    expect(screen.queryByText("Turn on desktop notices")).toBeNull();
    await waitFor(() => expect(h.enabled).toEqual(["me"]));
    expect(window.localStorage.getItem(NOTICES_ROW_KEY)).toBe("done");
    // Chat's own first-open ask doesn't ask again either.
    await waitFor(() => expect(window.localStorage.getItem(CHAT_ASK_KEY)).toBe("allowed"));
    cleanup();
    show();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Turn on desktop notices")).toBeNull();
  });

  it("Not now puts it away without asking", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(screen.queryByText("Turn on desktop notices")).toBeNull();
    expect(h.enabled).toEqual([]);
    expect(window.localStorage.getItem(NOTICES_ROW_KEY)).toBe("done");
  });

  it("never shows while notices are allowed", async () => {
    permission = "granted";
    show();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Turn on desktop notices")).toBeNull();
  });
});

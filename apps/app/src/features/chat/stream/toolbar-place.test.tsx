// The hover toolbar for the top message in view (chat fixes D, U9): lifted
// over its row's top edge it would sit under the stuck day pill and the top
// fade, so near the stream's top it moves inside the row, clear of both.
// (The stream measures it for real in e2e/tests/chat-fixes-d.spec.ts.)

import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, render, screen } from "@testing-library/react";

import { message } from "../store/testing";
import { HoverToolbar, TOOLBAR_CLEAR_PX, toolbarInset } from "./message-actions";

afterEach(cleanup);

describe("where the toolbar sits (U9)", () => {
  it("over the row's top edge when the row is well below the stream's top", () => {
    expect(toolbarInset(200, 40)).toBeNull();
    expect(toolbarInset(TOOLBAR_CLEAR_PX + 16, 40)).toBeNull();
  });

  it("inside the row near the top, its top clear of the pill and the fade", () => {
    // The row starts 20 px down: the toolbar sits 28 px into it (48 px down).
    expect(toolbarInset(20, 80)).toBe(TOOLBAR_CLEAR_PX - 20);
    // Just under the threshold: a little way in, never less than 4 px.
    expect(toolbarInset(60, 80)).toBe(4);
    // A row starting above the top: as far in as it takes, never past the row.
    expect(toolbarInset(-30, 60)).toBe(60);
  });

  it("draws inside with its measured top, or above with the usual lift", () => {
    const m = message(
      "00000000-0000-4000-8000-000000000001",
      "00000000-0000-4000-8000-0000000000c1",
      "2026-12-01T10:00:00Z",
      { body: "hi" },
    );
    const verbs = {
      onReact: rs.fn(),
      onReply: rs.fn(),
      onTask: rs.fn(),
      onCopyLink: rs.fn(),
      onMarkUnread: rs.fn(),
    };
    const props = {
      message: m,
      verbs,
      menuOpen: false,
      onMenuOpenChange: () => {},
      menuWithReactions: false,
      quickRow: ["👍"],
    };
    const { rerender } = render(<HoverToolbar {...props} inset={28} />);
    const bar = () => screen.getByRole("toolbar", { name: "Message actions" });
    expect(bar().dataset.placement).toBe("inside");
    expect(bar().style.top).toBe("28px");
    expect(bar().className).not.toContain("-top-4");
    rerender(<HoverToolbar {...props} />);
    expect(bar().dataset.placement).toBe("above");
    expect(bar().className).toContain("-top-4");
  });
});

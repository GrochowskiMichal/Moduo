// Chat's error boundary (chat fixes D, CF-12, MOD-408): a crash inside Chat
// shows a quiet "Chat couldn't load" with Reload in the centre, never a blank
// page; another workspace tries again.

import { afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { ChatErrorBoundary } from "./chat-error-boundary";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});
afterEach(cleanup);

let crash = true;
function Screen() {
  if (crash) throw new Error("boom");
  return <p>Chat is here</p>;
}

describe("Chat's error boundary (MOD-408)", () => {
  it("a crash shows Chat couldn't load with Reload, inside the centre panel", () => {
    const quiet = rs.spyOn(console, "error").mockImplementation(() => {});
    crash = true;
    const onReload = rs.fn();
    const { container } = render(
      <ChatErrorBoundary resetKey="w1" onReload={onReload}>
        <Screen />
      </ChatErrorBoundary>,
    );
    expect(screen.getByText("Chat couldn't load")).toBeTruthy();
    expect(container.querySelector("main [data-slot='chat-crashed']")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(onReload).toHaveBeenCalledTimes(1);
    quiet.mockRestore();
  });

  it("another workspace draws Chat again", () => {
    const quiet = rs.spyOn(console, "error").mockImplementation(() => {});
    crash = true;
    const { rerender } = render(
      <ChatErrorBoundary resetKey="w1">
        <Screen />
      </ChatErrorBoundary>,
    );
    crash = false;
    rerender(
      <ChatErrorBoundary resetKey="w2">
        <Screen />
      </ChatErrorBoundary>,
    );
    expect(screen.getByText("Chat is here")).toBeTruthy();
    quiet.mockRestore();
  });
});

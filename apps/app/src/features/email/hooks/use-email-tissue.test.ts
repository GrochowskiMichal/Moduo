// S18: a failed read of the email tissue says so (`failed`), so the web page can say it
// couldn't load instead of "No linked conversations yet".

import { describe, expect, it } from "@rstest/core";
import { renderHook, waitFor } from "@testing-library/react";

import { useEmailTissue } from "./use-email-tissue";

const runtime = (listModule: () => Promise<unknown>) => ({ email: { listModule } }) as never;

describe("useEmailTissue (S18)", () => {
  it("a failed read is failed, not an empty tissue", async () => {
    const rt = runtime(() => Promise.reject(new Error("offline")));
    const { result } = renderHook(() => useEmailTissue(rt, "w1"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.failed).toBe(true);
    expect(result.current.complete).toBe(false);
  });

  it("a read that worked isn't failed", async () => {
    const rt = runtime(() => Promise.resolve({ refs: [] }));
    const { result } = renderHook(() => useEmailTissue(rt, "w1"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.failed).toBe(false);
    expect(result.current.complete).toBe(true);
  });
});

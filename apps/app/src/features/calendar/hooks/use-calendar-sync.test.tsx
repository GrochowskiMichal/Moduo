// EB-2 AC3: on desktop, a Google login whose access was revoked shows Reconnect
// (reauth), the same as on the web, not an error. The hook runs over the real
// desktop fetch; the function's answer is faked at fetch().

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, renderHook } from "@testing-library/react";

import type { ModuoRuntime } from "../../../lib/runtime.types";
import type { CalendarAccountModel } from "../events";
import { useCalendarSync } from "./use-calendar-sync";

const h = rs.hoisted(() => ({ invoke: rs.fn(async () => undefined as unknown) }));
rs.mock("@tauri-apps/api/core", () => ({ invoke: h.invoke }));

import { tauriRuntime } from "../../../lib/runtime.tauri";

const account: CalendarAccountModel = {
  id: "acc-1",
  workspaceId: "w1",
  ownerId: "u1",
  provider: "google",
  externalId: "google:kai@example.com",
  displayLabel: "kai@example.com",
  isDefaultTarget: false,
  color: null,
  lastSyncAt: "2026-11-29T09:00:00.000Z",
  status: "ok",
  syncToken: null,
  deletedAt: null,
};

function answerWith(answer: { status: number; body: unknown } | "offline") {
  return rs.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.includes("/functions/v1/calendar-google-web")) {
      throw new Error(`unexpected request: ${url}`);
    }
    if (answer === "offline") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(answer.body), {
      status: answer.status,
      headers: { "Content-Type": "application/json" },
    });
  });
}

function desktopRuntime() {
  const upsertAccount = rs.fn(async () => ({}));
  const mirrorEvents = rs.fn(async () => ({ upserted: 0, removed: 0 }));
  const runtime = {
    calendar: {
      fetchExternalEvents: tauriRuntime.calendar.fetchExternalEvents,
      upsertAccount,
      mirrorEvents,
    },
  } as unknown as ModuoRuntime;
  return { runtime, upsertAccount, mirrorEvents };
}

async function flush() {
  await act(async () => {
    for (let i = 0; i < 20; i += 1) await new Promise((r) => setTimeout(r, 0));
  });
}

function mount(runtime: ModuoRuntime) {
  return renderHook(() =>
    useCalendarSync({
      runtime,
      workspaceId: "w1",
      accounts: [account],
      events: [],
      enabled: true,
      onSynced: () => {},
    }),
  );
}

beforeEach(() => {
  h.invoke.mockReset();
  h.invoke.mockResolvedValue(undefined);
  rs.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  rs.restoreAllMocks();
});

describe("desktop Google sync status (EB-2)", () => {
  it("desktop google reauth marks the login reauth", async () => {
    answerWith({ status: 409, body: { error: "google_reauth" } });
    const { runtime, upsertAccount, mirrorEvents } = desktopRuntime();
    const view = mount(runtime);
    await flush();

    expect(upsertAccount).toHaveBeenLastCalledWith(
      expect.objectContaining({
        externalId: "google:kai@example.com",
        status: "reauth",
        lastSyncAt: account.lastSyncAt,
      }),
    );
    expect(mirrorEvents).not.toHaveBeenCalled();
    view.unmount();
  });

  it("offline is a quiet error, never reauth, and the mirror is kept", async () => {
    answerWith("offline");
    const { runtime, upsertAccount, mirrorEvents } = desktopRuntime();
    const view = mount(runtime);
    await flush();

    expect(upsertAccount).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: "error", lastSyncAt: account.lastSyncAt }),
    );
    expect(mirrorEvents).not.toHaveBeenCalled();
    view.unmount();
  });
});

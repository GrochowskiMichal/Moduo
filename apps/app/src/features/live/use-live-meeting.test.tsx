import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, render } from "@testing-library/react";

import type { ModuoRuntime } from "../../lib/runtime.types";
import { attachConductorUser } from "../../lib/sync/conductor/leader";
import type { CalendarEventModel } from "../calendar/events";
import { useLiveMeeting } from "./use-live-meeting";

const at = (hh: number, mm: number) => new Date(2026, 11, 1, hh, mm).getTime();

const standup = {
  id: "e1",
  workspaceId: "ws-1",
  ownerId: "u1",
  sourceAccountId: null,
  externalEventId: null,
  calendarId: "c1",
  title: "Standup",
  description: "",
  startsAt: new Date(at(10, 0)).toISOString(),
  endsAt: new Date(at(10, 30)).toISOString(),
  allDay: false,
  rrule: null,
  status: "confirmed",
  color: null,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  deletedAt: null,
  attendees: [{ email: "anna@example.com", name: "Anna", status: "accepted" }],
} satisfies CalendarEventModel;

function runtimeWith(listModule: () => Promise<unknown>) {
  return { calendar: { listModule: rs.fn(listModule) } } as unknown as ModuoRuntime & {
    calendar: { listModule: ReturnType<typeof rs.fn> };
  };
}

let seen: string | null = "unset";
function Probe(props: { runtime: ModuoRuntime | null; enabled: boolean }) {
  const now = useLiveMeeting({ ...props, workspaceId: "ws-1", me: "u1" });
  seen = now ? `${now.event.title} ${now.phase}` : null;
  return null;
}

async function flush() {
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
}

beforeEach(() => {
  rs.useFakeTimers();
  rs.setSystemTime(at(9, 45));
  // DP-2 (AC5): polls run only for a signed-in person.
  attachConductorUser("u1");
  seen = "unset";
});

afterEach(() => {
  cleanup();
  attachConductorUser(null);
  rs.useRealTimers();
});

describe("useLiveMeeting (AC3)", () => {
  it("reads a day either side, then looks each minute", async () => {
    const runtime = runtimeWith(() =>
      Promise.resolve({ events: [standup], accounts: [], degraded: false, truncated: [] }),
    );
    render(<Probe runtime={runtime} enabled />);
    await flush();
    const range = runtime.calendar.listModule.mock.calls[0]?.[1] as {
      fromIso: string;
      toIso: string;
    };
    expect(Date.parse(range.toIso) - Date.parse(range.fromIso)).toBe(2 * 86_400_000);
    // 15 minutes ahead: not yet.
    expect(seen).toBeNull();
    // Five minutes on, it's 10 minutes ahead: the capsule comes.
    act(() => {
      rs.advanceTimersByTime(5 * 60_000);
    });
    await flush();
    expect(seen).toBe("Standup soon");
  });

  it("a calendar read that fails means no meeting, never an error", async () => {
    const runtime = runtimeWith(() => Promise.reject(new Error("offline")));
    render(<Probe runtime={runtime} enabled />);
    await flush();
    expect(seen).toBeNull();
  });

  it("doesn't read without calendar access or a runtime", async () => {
    const runtime = runtimeWith(() => Promise.resolve({ events: [standup] }));
    render(<Probe runtime={runtime} enabled={false} />);
    await flush();
    expect(runtime.calendar.listModule).not.toHaveBeenCalled();
    expect(seen).toBeNull();
    cleanup();
    render(<Probe runtime={null} enabled />);
    await flush();
    expect(seen).toBeNull();
  });
});

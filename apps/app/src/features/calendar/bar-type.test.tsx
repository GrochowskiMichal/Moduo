// SN-9 · New → Event and New → Booking link in the bar (AC24, AC27, AC28): the event's day
// strip places it among your events and names the first overlap; its words read as
// Calendar's composer reads them, a pill clicked back stays words, and an add leaves once
// the line has what it adds. A booking link shows its length (30 min first), your hours and
// its address, and says when no video is connected.

import { afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { ComposerContext } from "./composer/parse";
import type { CalendarEventModel } from "./events";

const DAY = new Date(2026, 11, 17).getTime(); // a Thursday, local midnight
const at = (h: number, m = 0) => new Date(2026, 11, 17, h, m).getTime();

const h = rs.hoisted(() => ({
  auth: { runtime: null as unknown, userId: "u-me" },
  workspace: { selectedWorkspaceId: "w1", members: [] as unknown[] },
  video: { google: false, zoom: false },
  created: [] as Record<string, unknown>[],
  listFails: false,
  videoFails: false,
}));

rs.mock("../../providers/auth-provider", () => ({ useAuth: () => h.auth }));
rs.mock("../../providers/workspace-provider", () => ({ useWorkspace: () => h.workspace }));

import { dayStrip, eventPills, readEventLine } from "./bar-event";
import { BookingNewBody, EventNewBody, hoursLine } from "./bar-type";

const ev = (title: string, start: number, end: number): CalendarEventModel => ({
  id: title,
  workspaceId: "w1",
  ownerId: "u-me",
  sourceAccountId: null,
  externalEventId: null,
  calendarId: "moduo",
  title,
  description: "",
  startsAt: new Date(start).toISOString(),
  endsAt: new Date(end).toISOString(),
  allDay: false,
  rrule: null,
  status: "confirmed",
  color: null,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  deletedAt: null,
});

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  h.auth.runtime = {
    calendar: {
      listModule: async () => {
        // The web port never rejects: a failed read resolves `degraded`.
        if (h.listFails) return { events: [], accounts: [], degraded: true, truncated: [] };
        return { events: [ev("Standup", at(10), at(11))], accounts: [], degraded: false };
      },
      bookingVideo: async () => {
        if (h.videoFails) throw new Error("offline");
        return { google_meet: h.video.google, zoom: h.video.zoom };
      },
      bookingHost: async () => ({
        email: "alex@example.com",
        displayName: "Alex",
        avatarUrl: null,
      }),
      createBookingLink: async (row: Record<string, unknown>) => {
        h.created.push(row);
        return "link-1";
      },
    },
    contacts: { list: async () => ({ contacts: [] }) },
  };
});

afterEach(cleanup);

const ctx = (over: Partial<ComposerContext> = {}): ComposerContext => ({
  nowMs: at(8),
  base: { dayStartMs: DAY, startMinute: null },
  workStartMinute: 9 * 60,
  workEndMinute: 17 * 60,
  busyOn: () => [],
  calendars: [{ id: "moduo", name: "Your calendar", google: false }],
  people: [],
  ...over,
});

describe("the event's day strip", () => {
  const busyOn = () => [{ startMs: at(10), endMs: at(11), title: "Standup" }];

  it("places the new event among yours and names the overlap", () => {
    const strip = dayStrip({
      startMs: at(10, 30),
      endMs: at(11, 30),
      title: "Review",
      workStartMinute: 9 * 60,
      workEndMinute: 17 * 60,
      busyOn,
    });
    expect(strip.dayStartMs).toBe(DAY);
    expect(strip.events).toHaveLength(1);
    expect(strip.clash?.title).toBe("Standup");
    // Working hours 9–17: 10:30 is 1.5 of 8 hours in.
    expect(strip.placed.left).toBeCloseTo(18.75);
    expect(strip.placed.width).toBeCloseTo(12.5);
  });

  it("is free beside your events, and widens to hold an evening one", () => {
    const strip = dayStrip({
      startMs: at(19),
      endMs: at(20),
      title: "Dinner",
      workStartMinute: 9 * 60,
      workEndMinute: 17 * 60,
      busyOn,
    });
    expect(strip.clash).toBeNull();
    expect(strip.placed.left + strip.placed.width).toBeCloseTo(100);
  });
});

describe("the event's words", () => {
  it("reads a day and time the way Calendar's composer does, as one When pill", () => {
    const text = "Review thu 2pm";
    const parsed = readEventLine(text, [], ctx());
    expect(parsed.title).toBe("Review");
    expect(new Date(parsed.startMs).getHours()).toBe(14);
    const pills = eventPills(text, parsed);
    expect(pills.map((p) => p.kind)).toEqual(["when"]);
  });

  it("keeps words a pill gave back as words in the title", () => {
    const text = "Review thu 2pm";
    const parsed = readEventLine(text, ["thu", "2pm"], ctx());
    expect(parsed.title).toBe("Review thu 2pm");
    expect(eventPills(text, parsed)).toEqual([]);
  });
});

function renderEvent(draft = "") {
  render(
    <EventNewBody
      token={null}
      tabsRow={null}
      draft={draft}
      onDraftChange={() => {}}
      onDone={() => {}}
      day={DAY}
    />,
  );
}

describe("the Event body", () => {
  it("shows the day with your events and says what the new one overlaps", async () => {
    renderEvent("Review 10:30");
    await screen.findByText("Overlaps Standup");
  });

  it("says Free when nothing's in the way", async () => {
    renderEvent("Review 3pm");
    await waitFor(() => expect(screen.getByText("Free")).toBeTruthy());
  });

  it("drops the When add once the line has a time, and keeps the others", async () => {
    renderEvent();
    await screen.findByText("Free");
    expect(screen.getByRole("button", { name: /When/ })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Event"), { target: { value: "Review thu 2pm" } });
    expect(screen.queryByRole("button", { name: /When/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Guests/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Notes/ })).toBeTruthy();
  });
});

function renderBooking() {
  render(
    <BookingNewBody
      token={null}
      tabsRow={null}
      draft=""
      onDraftChange={() => {}}
      onDone={() => {}}
    />,
  );
}

describe("the Booking link body", () => {
  it("starts at 30 minutes, in your working hours, with its address", async () => {
    h.video = { google: true, zoom: false };
    renderBooking();
    const checked = screen
      .getAllByRole("radio")
      .filter((r) => r.getAttribute("aria-checked") === "true");
    expect(checked.map((r) => r.textContent)).toEqual(["30 min"]);
    expect(screen.getByText(/^Working hours, /)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Booking link name"), {
      target: { value: "Intro call" },
    });
    expect(screen.getByText(/\/book\/intro-call-/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });

  it("↵ makes the link through Calendar: its length, the address shown, Meet", async () => {
    h.video = { google: true, zoom: false };
    h.created = [];
    const onDone = rs.fn();
    render(
      <BookingNewBody
        token={null}
        tabsRow={null}
        draft=""
        onDraftChange={() => {}}
        onDone={onDone}
      />,
    );
    // The video and calendar reads answer first.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.queryByRole("status")).toBeNull();
    const line = screen.getByLabelText("Booking link name");
    fireEvent.change(line, { target: { value: "Intro call" } });
    const shown = screen.getByText(/\/book\/intro-call-/).textContent ?? "";
    fireEvent.keyDown(line, { key: "Enter" });
    expect(onDone).toHaveBeenCalled();
    await waitFor(() => expect(h.created).toHaveLength(1));
    const row = h.created[0] ?? {};
    expect(row.duration_minutes).toBe(30);
    expect(row.video_provider).toBe("google_meet");
    expect(row.workspace_id).toBe("w1");
    expect(shown.endsWith(`/book/${String(row.slug)}`)).toBe(true);
  });

  it("says to connect video first when neither Google nor Zoom is", async () => {
    h.video = { google: false, zoom: false };
    renderBooking();
    await screen.findByText("Connect Google or Zoom in Calendar's booking links first.");
  });

  it("makes no link while your calendars are unread: it can't tell when you're busy", async () => {
    h.video = { google: true, zoom: false };
    h.created = [];
    h.listFails = true;
    try {
      const onDone = rs.fn();
      render(
        <BookingNewBody
          token={null}
          tabsRow={null}
          draft=""
          onDraftChange={() => {}}
          onDone={onDone}
        />,
      );
      await screen.findByText(/Couldn't read your calendars/);
      const line = screen.getByLabelText("Booking link name");
      fireEvent.change(line, { target: { value: "Intro call" } });
      fireEvent.keyDown(line, { key: "Enter" });
      expect(onDone).not.toHaveBeenCalled();
      expect(h.created).toEqual([]);
      // That ↵ read again; once the read answers, ↵ makes the link.
      h.listFails = false;
      fireEvent.keyDown(line, { key: "Enter" });
      await waitFor(() => expect(screen.queryByText(/Couldn't read your calendars/)).toBeNull());
      fireEvent.keyDown(line, { key: "Enter" });
      expect(onDone).toHaveBeenCalled();
      await waitFor(() => expect(h.created).toHaveLength(1));
    } finally {
      h.listFails = false;
    }
  });

  it("says when the video check failed, and ↵ checks again", async () => {
    h.video = { google: true, zoom: false };
    h.created = [];
    h.videoFails = true;
    try {
      const onDone = rs.fn();
      render(
        <BookingNewBody
          token={null}
          tabsRow={null}
          draft=""
          onDraftChange={() => {}}
          onDone={onDone}
        />,
      );
      await screen.findByText("Couldn't check your video connection. Press ↵ to try again.");
      const line = screen.getByLabelText("Booking link name");
      fireEvent.change(line, { target: { value: "Intro call" } });
      h.videoFails = false;
      fireEvent.keyDown(line, { key: "Enter" });
      expect(onDone).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.queryByText(/video connection/)).toBeNull());
      fireEvent.keyDown(line, { key: "Enter" });
      expect(onDone).toHaveBeenCalled();
      await waitFor(() => expect(h.created).toHaveLength(1));
    } finally {
      h.videoFails = false;
    }
  });

  it("says to wait when ↵ comes before the reads answer, and makes nothing", () => {
    h.video = { google: true, zoom: false };
    h.created = [];
    const onDone = rs.fn();
    render(
      <BookingNewBody
        token={null}
        tabsRow={null}
        draft=""
        onDraftChange={() => {}}
        onDone={onDone}
      />,
    );
    const line = screen.getByLabelText("Booking link name");
    fireEvent.change(line, { target: { value: "Intro call" } });
    fireEvent.keyDown(line, { key: "Enter" });
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByText("Reading your calendars. Press ↵ again in a moment.")).toBeTruthy();
  });

  it("reads working hours as one line", () => {
    const week = {
      ...Object.fromEntries(
        ["mon", "tue", "wed", "thu", "fri"].map((d) => [d, [{ start: "09:00", end: "17:00" }]]),
      ),
      sat: [],
      sun: [],
    };
    expect(hoursLine(week as never)).toBe("Mon to Fri, 09:00 to 17:00");
  });
});

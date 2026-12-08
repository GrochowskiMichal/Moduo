import { describe, expect, it } from "@rstest/core";

import { cancelledNotice } from "./book-cancel-page";
import { confirmationNotice, noTimesNotice } from "./book-page";

describe("book page · confirmation copy", () => {
  it("promises Google's invite when Google created the event", () => {
    expect(confirmationNotice(true, "tom@becker.studio")).toBe(
      "A calendar invite from Google and a short email with a way to cancel are on their way to tom@becker.studio.",
    );
  });

  it("promises our email with a calendar file on a Zoom-only booking", () => {
    expect(confirmationNotice(false, "tom@becker.studio")).toBe(
      "A short email with the details and a calendar file is on its way to tom@becker.studio.",
    );
  });
});

describe("book page · no times to offer", () => {
  const base = { paused: false, calendarUnavailable: false };

  it("says the host's calendar is unavailable instead of offering times", () => {
    expect(noTimesNotice({ ...base, calendarUnavailable: true }, "Ana")).toEqual({
      title: "Ana's calendar is unavailable right now.",
      body: "We can't confirm their open times at the moment. Try again later, or reach out to them directly.",
    });
  });

  it("keeps the paused and fully booked wording", () => {
    expect(noTimesNotice({ ...base, paused: true }, "Ana")?.title).toBe(
      "Ana isn't taking bookings on this link right now.",
    );
    expect(noTimesNotice(base, "Ana")?.title).toBe("Ana has no open times in the next few weeks.");
  });
});

describe("cancel page · what happens next", () => {
  it("only promises our email when one is on its way", () => {
    expect(cancelledNotice({ googleInvites: true, emailed: true })).toBe(
      "The time is free again. Google will drop the calendar invite.",
    );
    expect(cancelledNotice({ googleInvites: false, emailed: true })).toBe(
      "The time is free again. An email with a calendar update that removes it is on its way.",
    );
    // Canceled after the meeting started: nothing is emailed.
    expect(cancelledNotice({ googleInvites: false, emailed: false })).toBe(
      "The time is free again.",
    );
  });
});

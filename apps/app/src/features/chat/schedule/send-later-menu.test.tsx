// CF-8 (call 14): Send later's chevron menu. Its choices are the person's own
// Tomorrow 9:00 and Monday 9:00 (Time & region's zone), "Pick a date and
// time…" opens the picker, and it's off for an empty box or with files.

import { afterAll, afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { applyTimeRegion, EMPTY_TIME_REGION } from "@/lib/time-region";

import { SendLaterMenu, sendLaterBlocked } from "./send-later-menu";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  rs.useFakeTimers({ toFake: ["Date"] });
  // Tue 8 Dec 2026, 15:00 in Warsaw.
  rs.setSystemTime(new Date("2026-12-08T14:00:00Z"));
  applyTimeRegion({ ...EMPTY_TIME_REGION, timeZone: "Europe/Warsaw", hourCycle: "h23" }, null);
});
afterAll(() => {
  rs.useRealTimers();
  applyTimeRegion({ ...EMPTY_TIME_REGION }, null);
});
afterEach(cleanup);

function openMenu() {
  const chevron = screen.getByRole("button", { name: "Send later" });
  act(() => {
    fireEvent.pointerDown(chevron, { button: 0, pointerType: "mouse" });
  });
  return chevron;
}

describe("SendLaterMenu", () => {
  it("offers Tomorrow 9:00, Monday 9:00 and Pick a date and time, in the person's zone", () => {
    const onPick = rs.fn();
    render(<SendLaterMenu ready blocked={null} onPick={onPick} />);
    openMenu();
    const items = screen.getAllByRole("menuitem").map((el) => el.textContent);
    expect(items).toEqual(["Tomorrow09:00", "Monday09:00", "Pick a date and time…"]);
    expect(screen.getByText("Send later")).toBeTruthy();
    for (const text of items) expect(text).not.toContain("·");
  });

  it("Tomorrow picks 9:00 tomorrow on the person's clock", () => {
    const onPick = rs.fn();
    render(<SendLaterMenu ready blocked={null} onPick={onPick} />);
    openMenu();
    act(() => {
      fireEvent.click(screen.getByRole("menuitem", { name: /Tomorrow/ }));
    });
    expect(onPick).toHaveBeenCalledTimes(1);
    expect((onPick.mock.calls[0]?.[0] as Date).toISOString()).toBe("2026-12-09T08:00:00.000Z");
  });

  it("Monday picks next Monday 9:00", () => {
    const onPick = rs.fn();
    render(<SendLaterMenu ready blocked={null} onPick={onPick} />);
    openMenu();
    act(() => {
      fireEvent.click(screen.getByRole("menuitem", { name: /Monday/ }));
    });
    expect((onPick.mock.calls[0]?.[0] as Date).toISOString()).toBe("2026-12-14T08:00:00.000Z");
  });

  it("Pick a date and time opens the picker; a past time is refused, a future one picked", () => {
    const onPick = rs.fn();
    render(<SendLaterMenu ready blocked={null} onPick={onPick} />);
    openMenu();
    act(() => {
      fireEvent.click(screen.getByRole("menuitem", { name: /Pick a date and time/ }));
    });
    const field = screen.getByLabelText("Date and time") as HTMLInputElement;
    // It opens on Tomorrow 9:00.
    expect(field.value).toBe("2026-12-09T09:00");
    act(() => {
      fireEvent.change(field, { target: { value: "2026-12-01T09:00" } });
    });
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Schedule" }));
    });
    expect(screen.getByRole("alert").textContent).toBe("Pick a time in the future.");
    expect(onPick).not.toHaveBeenCalled();
    act(() => {
      fireEvent.change(field, { target: { value: "2026-12-24T17:30" } });
    });
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Schedule" }));
    });
    expect((onPick.mock.calls[0]?.[0] as Date).toISOString()).toBe("2026-12-24T16:30:00.000Z");
  });

  it("is off while blocked, and says why", () => {
    render(
      <SendLaterMenu
        ready={false}
        blocked={sendLaterBlocked({ hasText: false, hasFiles: false })}
        onPick={rs.fn()}
      />,
    );
    const chevron = screen.getByRole("button", { name: "Send later" }) as HTMLButtonElement;
    expect(chevron.disabled).toBe(true);
    expect(chevron.title).toBe("Write a message to send it later");
  });
});

describe("sendLaterBlocked", () => {
  it("needs words, and no files", () => {
    expect(sendLaterBlocked({ hasText: true, hasFiles: false })).toBeNull();
    expect(sendLaterBlocked({ hasText: false, hasFiles: false })).toBe(
      "Write a message to send it later",
    );
    expect(sendLaterBlocked({ hasText: true, hasFiles: true })).toBe(
      "Send later works for messages without files",
    );
  });
});

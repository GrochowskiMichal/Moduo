// The stream is a feed (CV-7a), and a feed holds only articles (axe's
// aria-required-children, CF-12): the day line and the New pill are drawn for
// the eye, an event line is an article holding its note, and each message's
// name says its day (and "New" for the first one under the pill).

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, render, screen } from "@testing-library/react";

import { formatPastDay, formatTime } from "@/lib/time-format";

import { message } from "../store/testing";
import type { StreamItem } from "../timeline";
import { freshKeyOf } from "./estimate";
import { DaySeparator, EventLine, MessageRow, NewPill } from "./rows";

afterEach(cleanup);

const C = "00000000-0000-4000-8000-0000000000c1";
const at = "2026-12-01T10:30:00Z";
const ctx = { selfId: null, personOf: () => undefined };

describe("the feed holds only articles (CF-12)", () => {
  it("the day line and the New pill are hidden from assistive tech", () => {
    render(
      <>
        <DaySeparator at={at} />
        <NewPill />
      </>,
    );
    expect(screen.queryAllByRole("separator")).toHaveLength(0);
    expect(screen.getAllByRole("separator", { hidden: true })).toHaveLength(2);
  });

  it("an event line is an article holding its note", () => {
    const m = message("00000000-0000-4000-8000-000000000001", C, at, {
      kind: "event",
      event: { type: "moved_out", count: 2 },
    });
    render(<EventLine message={m} actor="You" />);
    const article = screen.getByRole("article");
    expect(article.getAttribute("aria-label")).toBe(`You moved 2 messages to, ${formatTime(at)}`);
    expect(article.querySelector('[role="note"]')).toBeTruthy();
  });

  it("a message's name says its day, and New for the first one under the pill", () => {
    const m = message("00000000-0000-4000-8000-000000000002", C, at, { body: "hi" });
    const { rerender } = render(
      <MessageRow message={m} first person={undefined} ctx={ctx} handlers={{}} />,
    );
    const label = () => screen.getByRole("article").getAttribute("aria-label");
    expect(label()).toBe(`Former member, ${formatPastDay(at)} ${formatTime(at)}`);
    rerender(<MessageRow message={m} first fresh person={undefined} ctx={ctx} handlers={{}} />);
    expect(label()?.startsWith("New, ")).toBe(true);
  });

  it("finds the first message under the pill, and none without a pill", () => {
    const msg = (id: string) =>
      ({
        type: "message",
        key: id,
        message: message(id, C, at, { body: id }),
        first: true,
      }) as StreamItem;
    const a = msg("00000000-0000-4000-8000-00000000000a");
    const b = msg("00000000-0000-4000-8000-00000000000b");
    expect(freshKeyOf([a, { type: "new", key: "new" } as StreamItem, b])).toBe(b.key);
    expect(freshKeyOf([a, b])).toBeUndefined();
  });
});

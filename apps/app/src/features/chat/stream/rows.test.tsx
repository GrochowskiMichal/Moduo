// ANW-7 · AC10: a D.I.'s typed message in the D.I. channel shows its type as
// a small tag before its words; a plain message has none.

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, render, screen } from "@testing-library/react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { formatShortTime, formatStamp } from "@/lib/time-format";

import type { ChatMessage } from "../model";
import { message } from "../store/testing";
import { DaySeparator, MessageRow } from "./rows";

afterEach(cleanup);

const C = "00000000-0000-4000-8000-0000000000c1";
const DI = "00000000-0000-4000-8000-0000000000d1";
const ctx = { selfId: null, personOf: () => undefined };

function row(m: ChatMessage, first = true) {
  return render(
    <MessageRow message={m} first={first} person={undefined} ctx={ctx} handlers={{}} />,
  );
}

function diPost(id: string, extra: Partial<ChatMessage>): ChatMessage {
  return message(id, C, "2026-12-01T10:00:00Z", {
    authorKind: "api_key",
    authorLabel: "D.I. Mike",
    diId: DI,
    body: "Can we move the launch?",
    topicType: "task",
    topicId: "00000000-0000-4000-8000-0000000000e1",
    ...extra,
  });
}

const tagOf = (container: HTMLElement) => container.querySelector('[data-slot="message-act"]');

describe("MessageRow · D.I. message types (ANW-7)", () => {
  it("typed messages show their tag", () => {
    const { container } = row(diPost("00000000-0000-4000-8000-000000000001", { diAct: "ask" }));
    const tag = tagOf(container);
    expect(tag?.textContent).toBe("Ask");
    // The tag comes before the message's words.
    const body = screen.getByText("Can we move the launch?");
    expect(tag!.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("a typed message under the same author's previous one keeps its tag", () => {
    const { container } = row(
      diPost("00000000-0000-4000-8000-000000000002", { diAct: "handoff" }),
      false,
    );
    expect(tagOf(container)?.textContent).toBe("Handoff");
  });

  it("a plain message has no tag", () => {
    const plain = message("00000000-0000-4000-8000-000000000003", C, "2026-12-01T10:00:00Z", {
      body: "hi",
    });
    expect(tagOf(row(plain).container)).toBeNull();
  });
});

describe("MessageRow · the hover time on a grouped line (chat fixes A, item 2)", () => {
  const at = "2026-12-01T10:30:00Z";
  const grouped = () =>
    row(message("00000000-0000-4000-8000-000000000004", C, at, { body: "and another" }), false);

  it("is short (no AM / PM) and right-anchored, so it never runs into the words", () => {
    const { container } = grouped();
    const gutter = container.querySelector('[data-slot="gutter-time"]') as HTMLElement;
    const time = gutter.querySelector("time") as HTMLElement;
    expect(time.textContent).toBe(formatShortTime(at));
    expect(time.textContent).not.toMatch(/AM|PM|am|pm/);
    expect(time.textContent?.length ?? 0).toBeLessThanOrEqual(5);
    // Right-anchored: a wider time hangs left, into the padding.
    expect(gutter.className.split(/\s+/)).toContain("justify-end");
  });

  it("names the whole moment on hover, as a first line does", () => {
    const { container } = grouped();
    const time = container.querySelector('[data-slot="gutter-time"] time') as HTMLElement;
    expect(time.getAttribute("title")).toBe(formatStamp(at));
  });
});

describe("DaySeparator · stuck at the top (chat fixes A, item 7)", () => {
  const at = "2026-12-01T10:30:00Z";
  const classes = (el: Element | null) => (el?.className ?? "").split(/\s+/);

  it("in the flow: centred words on a hairline (CH29), unchanged", () => {
    render(<DaySeparator at={at} />);
    const line = screen.getByRole("separator", { hidden: true });
    expect(classes(line)).toContain("before:bg-hairline");
    expect(classes(line)).toContain("after:bg-hairline");
  });

  it("stuck: a backed pill alone, no hairline strip and no band behind it", () => {
    const { container } = render(<DaySeparator at={at} stuck />);
    const line = screen.getByRole("separator", { hidden: true });
    expect(classes(line)).not.toContain("before:bg-hairline");
    expect(classes(line)).not.toContain("bg-card");
    expect(classes(line)).toContain("justify-center");
    const pill = line.querySelector("span") as HTMLElement;
    for (const c of ["bg-card", "border", "border-hairline", "shadow-sm", "rounded-full"]) {
      expect(classes(pill)).toContain(c);
    }
    // The same box either way, so the virtualizer's measured height holds.
    const band = container.querySelector('[data-slot="day-separator"]') as HTMLElement;
    expect(classes(band)).toContain("pt-3.5");
    expect(classes(line)).toContain("h-(--row-h-sm)");
  });
});

describe("MessageRow · reactions row (chat fixes A, items 3 and 10)", () => {
  const reacted = message("00000000-0000-4000-8000-000000000007", C, "2026-12-01T10:00:00Z", {
    body: "ship it",
    reactions: { "👍": ["00000000-0000-4000-8000-0000000000b2"] },
  });
  const draw = (handlers: Parameters<typeof MessageRow>[0]["handlers"]) =>
    render(
      <TooltipProvider>
        <MessageRow message={reacted} first person={undefined} ctx={ctx} handlers={handlers} />
      </TooltipProvider>,
    );

  it("ends in “Add reaction” where you may react", () => {
    draw({ onReact: () => {} });
    expect(screen.getByRole("button", { name: "Add reaction" })).toBeTruthy();
  });

  it("where you may not, no Add reaction and the chips are disabled", () => {
    draw({});
    expect(screen.queryByRole("button", { name: "Add reaction" })).toBeNull();
    const chip = screen.getByRole("button", { pressed: false });
    expect(chip.getAttribute("aria-disabled")).toBe("true");
  });

  it("a message with no reactions grows no row for the button", () => {
    const plain = message("00000000-0000-4000-8000-000000000008", C, "2026-12-01T10:00:00Z", {
      body: "quiet",
    });
    render(
      <TooltipProvider>
        <MessageRow
          message={plain}
          first
          person={undefined}
          ctx={ctx}
          handlers={{ onReact: () => {} }}
        />
      </TooltipProvider>,
    );
    expect(screen.queryByRole("button", { name: "Add reaction" })).toBeNull();
  });
});

describe("MessageRow · a run of replies (call 6)", () => {
  const ROOT = "00000000-0000-4000-8000-0000000000a1";
  const root = message(ROOT, C, "2026-12-01T10:00:00Z", { body: "Who takes the bird?" });
  const reply = message("00000000-0000-4000-8000-0000000000a2", C, "2026-12-01T10:02:00Z", {
    parentId: ROOT,
    replyToId: ROOT,
    body: "Then I'll take the wordmark.",
  });

  it("the run's first reply draws the quote", () => {
    const { container } = render(
      <MessageRow
        message={reply}
        first
        person={undefined}
        quoted={root}
        quotedName="Maya Chen"
        ctx={ctx}
        handlers={{}}
      />,
    );
    expect(container.querySelector('[data-slot="reply-quote"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="reply-run-link"]')).toBeNull();
  });

  it("a later reply in the run draws '↳ Maya' after the time, not the quote", () => {
    const { container } = render(
      <MessageRow
        message={reply}
        first
        inRun
        person={undefined}
        quoted={root}
        quotedName="Maya Chen"
        ctx={ctx}
        handlers={{}}
      />,
    );
    expect(container.querySelector('[data-slot="reply-quote"]')).toBeNull();
    const link = container.querySelector('[data-slot="reply-run-link"]');
    expect(link?.textContent).toBe("↳ Maya");
    expect(link?.getAttribute("title")).toContain("Reply to Maya Chen");
    const time = container.querySelector("time");
    expect(time!.compareDocumentPosition(link!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

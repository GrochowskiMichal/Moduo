// CV-14 · A decision in a reply chain can be taken back from the chain panel
// (it has no ⋯ menu): "Unmark" beside the label, for people who can post.

import { afterAll, afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { TooltipProvider } from "@/components/ui/tooltip";

import { message } from "../store/testing";
import { chainGroupStarts, ChainItem, type ChainItemProps } from "./chain-item";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});
afterEach(cleanup);

const C = "00000000-0000-4000-8000-0000000000c1";
const ROOT = "00000000-0000-4000-8000-000000000001";
const ME = "00000000-0000-4000-8000-0000000000a1";
const root = message(ROOT, C, "2026-10-16T10:00:00Z", { body: "Which logo?", replyCount: 2 });
const decided = message("00000000-0000-4000-8000-000000000002", C, "2026-10-16T10:01:00Z", {
  body: "the square one",
  parentId: ROOT,
  decisionAt: "2026-10-16T10:02:00Z",
  decisionBy: ME,
});
const plain = message("00000000-0000-4000-8000-000000000003", C, "2026-10-16T10:03:00Z", {
  body: "agreed",
  parentId: ROOT,
});

function chain(onUnmarkDecision?: (m: typeof decided) => void) {
  return (
    <ChainItem
      chat={null}
      rootId={ROOT}
      chain={{ root, replies: [decided, plain], loading: false, loaded: true }}
      selfId={ME}
      personOf={() => undefined}
      onLoad={() => {}}
      onUnmarkDecision={onUnmarkDecision}
    />
  );
}

describe("ChainItem · decisions (CV-14)", () => {
  it("a decided reply offers Unmark, which takes back that reply's decision", () => {
    const onUnmark = rs.fn();
    render(chain(onUnmark));
    const unmark = screen.getAllByRole("button", { name: "Unmark decision" });
    expect(unmark).toHaveLength(1);
    fireEvent.click(unmark[0]!);
    expect(onUnmark).toHaveBeenCalledWith(decided);
  });

  it("without post rights the label shows alone", () => {
    render(chain(undefined));
    expect(screen.getByText("Decision")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Unmark decision" })).toBeNull();
  });
});

// Chat fixes A, item 3: the chain draws a reply as the stream does.
const OTHER = "00000000-0000-4000-8000-0000000000b2";
const withFiles = message("00000000-0000-4000-8000-000000000004", C, "2026-10-16T10:04:00Z", {
  body: "",
  parentId: ROOT,
  fileCount: 1,
  reactions: { "👍": [OTHER] },
});
const unsent = message("00000000-0000-4000-8000-000000000005", C, "2026-10-16T10:05:00Z", {
  body: "one more",
  parentId: ROOT,
  authorId: ME,
  sendState: "failed",
  sendError: "Offline",
});

function full(props: Partial<ChainItemProps> = {}, replies = [withFiles, unsent]) {
  return (
    <TooltipProvider>
      <ChainItem
        chat={null}
        rootId={ROOT}
        chain={{ root, replies, loading: false, loaded: true }}
        selfId={ME}
        personOf={() => undefined}
        onLoad={() => {}}
        {...props}
      />
    </TooltipProvider>
  );
}

describe("ChainItem · a reply's files, reactions, Retry and Delete (item 3)", () => {
  it("draws a reply's files", () => {
    const renderFiles = rs.fn((m: { id: string }) => <div data-testid={`files-${m.id}`} />);
    render(full({ renderFiles }));
    expect(screen.getByTestId(`files-${withFiles.id}`)).toBeTruthy();
  });

  it("reacts from a chip, as in the stream", () => {
    const onReact = rs.fn();
    render(full({ onReact }));
    const chip = screen.getByRole("button", { name: /Thumbs up|👍/ });
    expect(chip.getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(chip);
    expect(onReact).toHaveBeenCalledWith(withFiles, "👍", true);
  });

  it("without the right to react, the chips look and act disabled", () => {
    render(full());
    const chip = screen.getByRole("button", { name: /Thumbs up|👍/ });
    expect(chip.getAttribute("aria-disabled")).toBe("true");
    expect(screen.queryByRole("button", { name: "Add reaction" })).toBeNull();
  });

  it("Retry and Delete act on a reply that didn't go", () => {
    const onRetry = rs.fn();
    const onDiscard = rs.fn();
    render(full({ onRetry, onDiscard }));
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onRetry).toHaveBeenCalledWith(unsent);
    expect(onDiscard).toHaveBeenCalledWith(unsent);
  });
});

// Chat fixes A, item 4: the chain opens at its newest reply and keeps it in view.
describe("ChainItem · scrolled to the newest reply (item 4)", () => {
  const H = 2000;
  const VIEW = 300;
  const tops = new WeakMap<Element, number>();
  const saved = {
    scrollHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight"),
    clientHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight"),
    scrollTop: Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop"),
  };
  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      configurable: true,
      get: () => H,
    });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", {
      configurable: true,
      get: () => VIEW,
    });
    Object.defineProperty(Element.prototype, "scrollTop", {
      configurable: true,
      get(this: Element) {
        return tops.get(this) ?? 0;
      },
      set(this: Element, v: number) {
        tops.set(this, v);
      },
    });
  });
  afterAll(() => {
    for (const [key, d] of Object.entries(saved)) {
      const proto = key === "scrollTop" ? Element.prototype : HTMLElement.prototype;
      if (d) Object.defineProperty(proto, key, d);
      else delete (proto as unknown as Record<string, unknown>)[key];
    }
  });
  const list = () =>
    document.querySelector('[data-slot="chain-list"]')?.parentElement as HTMLElement;

  it("opens at the end", () => {
    render(full({}, [decided, plain]));
    expect(list().scrollTop).toBe(H);
  });

  it("a reply arriving while you're at the end keeps it in view; scrolled up, it doesn't pull", () => {
    const view = render(full({}, [decided]));
    expect(list().scrollTop).toBe(H);
    view.rerender(full({}, [decided, plain]));
    expect(list().scrollTop).toBe(H);
    // Read back up, then another arrives: the list stays where you are.
    list().scrollTop = 100;
    fireEvent.scroll(list());
    const later = message("00000000-0000-4000-8000-000000000006", C, "2026-10-16T10:06:00Z", {
      body: "later",
      parentId: ROOT,
    });
    view.rerender(full({}, [decided, plain, later]));
    expect(list().scrollTop).toBe(100);
  });

  it("sent here for one reply (a search hit), it opens at that reply, not the end", () => {
    // jsdom lays nothing out (offsetTop 0): at the reply means the top here.
    render(full({ focusId: decided.id }, [decided, plain]));
    expect(list().scrollTop).toBe(0);
  });

  it("your own reply going brings the end back, wherever you were", () => {
    const view = render(full({}, [decided, plain]));
    list().scrollTop = 100;
    fireEvent.scroll(list());
    view.rerender(full({}, [decided, plain, unsent]));
    expect(list().scrollTop).toBe(H);
  });
});

describe("the chain panel groups one person's replies (call 7)", () => {
  const at = (min: number) => `2026-10-16T11:${String(min).padStart(2, "0")}:00Z`;
  const reply = (n: number, min: number, extra: Parameters<typeof message>[3] = {}) =>
    message(`00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`, C, at(min), {
      parentId: ROOT,
      replyToId: ROOT,
      ...extra,
    });
  const r1 = reply(1, 0, { authorId: ME });
  const r2 = reply(2, 1, { authorId: ME });
  const r3 = reply(3, 2);
  const r4 = reply(4, 3);
  const r5 = reply(5, 9);
  const r6 = reply(6, 10, { replyToId: r5.id });

  it("one person's replies group; a new person, 5 minutes or a quote start a group", () => {
    expect(chainGroupStarts([r1, r2, r3, r4, r5, r6], root)).toEqual([
      true,
      false,
      true,
      false,
      true,
      true,
    ]);
  });

  it("the reply after the settled one starts a group", () => {
    const wrapped = { ...root, wrappedAt: at(20), settledId: r3.id };
    expect(chainGroupStarts([r3, r4], wrapped)).toEqual([true, true]);
  });
});

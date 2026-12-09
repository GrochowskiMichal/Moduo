// Link previews in the stream (CF-7, call 13): which link a message previews,
// how the answers are asked for and kept, the card's two shapes and its
// player, and the sender's remove.

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const toasts = rs.hoisted(() => [] as string[]);
rs.mock("sonner", () => ({ toast: (text: string) => toasts.push(text) }));
rs.mock("@/lib/runtime", () => ({ getRuntime: () => null }));

import { parseStored } from "../markup-v2";
import { message, YOU } from "../store/testing";
import { firstOutsideLink, isModuoUrl, messageOutsideLink } from "./first-link";
import { formatDuration, LinkPreviewCard } from "./link-preview-card";
import { canPreview, MessageLinkPreview } from "./message-link-preview";
import {
  type LinkPreview,
  previewShown,
  readPreview,
  resetLinkPreviews,
  setPreviewServer,
} from "./store";

const C = "00000000-0000-4000-8000-0000000000c1";
const OTHER = "00000000-0000-4000-8000-0000000000f1";
const at = "2026-12-08T10:00:00Z";
const BASE = "https://project.supabase.co";
const IMAGE = "/storage/v1/object/sign/chat-link-previews/abc?token=t";

const ACME: LinkPreview = {
  url: "https://acmecorp.com/brand",
  site: "acmecorp.com",
  title: "Acme Corp brand guidelines",
  description: "Logo, colour and type rules for partners and agencies.",
};
const LOOM: LinkPreview = {
  url: "https://www.loom.com/share/0123456789abcdef0123456789abcdef",
  site: "Loom",
  title: "New nav walkthrough",
  provider: "loom",
  embed: "https://www.loom.com/embed/0123456789abcdef0123456789abcdef?autoplay=1",
  duration: 161,
  image: `${BASE}${IMAGE}`,
};

type Calls = { batches: Array<Array<{ message_id: string; url: string }>>; removed: string[] };
let calls: Calls;
let answers: Record<string, unknown>;
let removeFails = false;

beforeEach(() => {
  calls = { batches: [], removed: [] };
  answers = {};
  removeFails = false;
  toasts.length = 0;
  setPreviewServer({
    base: BASE,
    previews: async (items) => {
      calls.batches.push(items);
      return {
        previews: Object.fromEntries(
          items.map((i) => [i.message_id, answers[i.message_id] ?? null]),
        ),
      };
    },
    remove: async (id) => {
      calls.removed.push(id);
      if (removeFails) throw new Error("nope");
    },
  });
});

afterEach(() => {
  cleanup();
  resetLinkPreviews();
  setPreviewServer(null);
});

/** Let the batch gather and the answer land. */
async function settle() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 80));
  });
}

describe("the first outside link", () => {
  const first = (body: string) => firstOutsideLink(parseStored(body), "https://app.example");

  it("takes the first http(s) link, bare or labelled, in any block but code", () => {
    expect(first("see https://a.example/x and https://b.example")).toEqual({
      url: "https://a.example/x",
    });
    expect(first("read [the docs](https://docs.example/start) then https://b.example")).toEqual({
      url: "https://docs.example/start",
    });
    expect(first("- one\n- two https://list.example")).toEqual({ url: "https://list.example" });
    expect(first("```\nhttps://code.example\n```\nhttps://after.example")).toEqual({
      url: "https://after.example",
    });
    expect(first("`https://inline-code.example` nothing")).toBeNull();
  });

  it("gives a bare www. link https://", () => {
    expect(first("go to www.acmecorp.com")).toEqual({ url: "https://www.acmecorp.com" });
  });

  it("skips Moduo's own links (RF-1 draws those) and this app's origin", () => {
    expect(first("https://app.moduo.app/tasks/1 then https://x.example")).toEqual({
      url: "https://x.example",
    });
    expect(first("https://moduo.app/docs")).toBeNull();
    expect(first("https://app.example/chat?c=1")).toBeNull();
    expect(isModuoUrl("https://staging.moduo.app/x")).toBe(true);
    expect(first(`a task moduo://task/${C}`)).toBeNull();
  });

  it("reads the message's cached tree", () => {
    expect(
      messageOutsideLink(message("m1", C, at, { body: "hi https://acmecorp.com/brand" })),
    ).toEqual({
      url: "https://acmecorp.com/brand",
    });
  });
});

describe("the server's answer", () => {
  it("is checked field by field; images are Moduo's signed paths only; players only for known hosts", () => {
    expect(readPreview({ ...LOOM, image: IMAGE }, BASE)).toEqual(LOOM);
    expect(readPreview({ ...ACME, image: "https://tracker.example/pixel.png" }, BASE)).toEqual(
      ACME,
    );
    expect(
      readPreview({ ...LOOM, image: IMAGE, embed: "https://evil.example/embed" }, BASE)?.embed,
    ).toBeUndefined();
    expect(readPreview({ ...ACME, url: "javascript:alert(1)" }, BASE)).toBeNull();
    expect(readPreview({ site: "x" }, BASE)).toBeNull();
    expect(readPreview(null, BASE)).toBeNull();
  });
});

describe("LinkPreviewCard", () => {
  it("compact: domain, title, one line of description, the whole card opens the link without a referrer", () => {
    render(<LinkPreviewCard preview={{ ...ACME, image: `${BASE}${IMAGE}` }} href={ACME.url} />);
    const link = screen.getByRole("link", { name: ACME.title });
    expect(link.getAttribute("href")).toBe(ACME.url);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.getByText("acmecorp.com")).toBeTruthy();
    expect(screen.getByText(ACME.description!)).toBeTruthy();
    const img = document.querySelector("img")!;
    expect(img.getAttribute("src")).toBe(`${BASE}${IMAGE}`);
    expect(img.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(document.querySelector("[data-slot=link-preview]")!.getAttribute("data-shape")).toBe(
      "compact",
    );
    expect(screen.queryByRole("button", { name: "Remove preview" })).toBeNull();
  });

  it("rich: a known site with a picture; video plays in place only after a click, sandboxed", () => {
    render(<LinkPreviewCard preview={LOOM} href={LOOM.url} />);
    expect(document.querySelector("[data-slot=link-preview]")!.getAttribute("data-shape")).toBe(
      "rich",
    );
    expect(screen.getByText("2:41")).toBeTruthy();
    expect(document.querySelector("iframe")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: `Play ${LOOM.title}` }));
    const frame = document.querySelector("iframe")!;
    expect(frame.getAttribute("src")).toBe(LOOM.embed);
    expect(frame.getAttribute("sandbox")).toContain("allow-scripts");
    expect(frame.getAttribute("sandbox")).not.toContain("allow-top-navigation");
  });

  it("a known site without a picture stays compact", () => {
    render(
      <LinkPreviewCard
        preview={{
          url: "https://docs.google.com/document/d/1/edit",
          site: "Google Docs",
          title: "Google Doc",
          provider: "google",
          kind: "Document",
        }}
        href="https://docs.google.com/document/d/1/edit"
      />,
    );
    expect(document.querySelector("[data-slot=link-preview]")!.getAttribute("data-shape")).toBe(
      "compact",
    );
    expect(screen.getByText("Document")).toBeTruthy();
  });

  it("the sender's × removes it", () => {
    const onRemove = rs.fn();
    render(<LinkPreviewCard preview={ACME} href={ACME.url} onRemove={onRemove} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove preview" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it("formats durations", () => {
    expect(formatDuration(161)).toBe("2:41");
    expect(formatDuration(3725)).toBe("1:02:05");
    expect(formatDuration(5)).toBe("0:05");
  });
});

describe("MessageLinkPreview", () => {
  it("asks once per message in one batch, then draws the card; nothing while it waits", async () => {
    answers = { m1: ACME };
    render(
      <>
        <MessageLinkPreview
          message={message("m1", C, at, { body: `see ${ACME.url}` })}
          selfId={YOU}
        />
        <MessageLinkPreview
          message={message("m2", C, at, { body: "https://nothing.example" })}
          selfId={YOU}
        />
        <MessageLinkPreview message={message("m3", C, at, { body: "no link here" })} selfId={YOU} />
      </>,
    );
    expect(document.querySelector("[data-slot=link-preview]")).toBeNull();
    await settle();
    expect(calls.batches).toEqual([
      [
        { message_id: "m1", url: ACME.url },
        { message_id: "m2", url: "https://nothing.example" },
      ],
    ]);
    expect(screen.getAllByRole("link", { name: ACME.title })).toHaveLength(1);
    expect(previewShown("m1")).toBe(true);
    expect(previewShown("m2")).toBe(false);
  });

  it("keeps the answer for the tab: a remount doesn't ask again", async () => {
    answers = { m1: ACME };
    const m = message("m1", C, at, { body: ACME.url });
    const first = render(<MessageLinkPreview message={m} selfId={YOU} />);
    await settle();
    first.unmount();
    render(<MessageLinkPreview message={m} selfId={YOU} />);
    await settle();
    expect(calls.batches).toHaveLength(1);
    expect(screen.getByRole("link", { name: ACME.title })).toBeTruthy();
  });

  it.each([
    ["an event", { kind: "event" as const }],
    ["a deleted message", { deletedAt: at }],
    ["an unsent message", { sendState: "sending" as const }],
    ["a removed preview", { linkPreviewHiddenAt: at }],
  ])("never asks for %s", async (_label, extra) => {
    const m = message("m1", C, at, { body: ACME.url, ...extra });
    expect(canPreview(m)).toBe(false);
    render(<MessageLinkPreview message={m} selfId={YOU} />);
    await settle();
    expect(calls.batches).toEqual([]);
  });

  it("only the sender gets the ×; removing hides it at once and stores it", async () => {
    answers = { mine: ACME, theirs: ACME };
    render(
      <>
        <MessageLinkPreview message={message("mine", C, at, { body: ACME.url })} selfId={YOU} />
        <MessageLinkPreview
          message={message("theirs", C, at, { body: ACME.url, authorId: OTHER })}
          selfId={YOU}
        />
      </>,
    );
    await settle();
    expect(screen.getAllByRole("link", { name: ACME.title })).toHaveLength(2);
    const remove = screen.getAllByRole("button", { name: "Remove preview" });
    expect(remove).toHaveLength(1);
    await act(async () => {
      fireEvent.click(remove[0]!);
    });
    expect(calls.removed).toEqual(["mine"]);
    expect(screen.getAllByRole("link", { name: ACME.title })).toHaveLength(1);
    expect(previewShown("mine")).toBe(false);
  });

  it("a failed remove brings the card back and says so", async () => {
    answers = { mine: ACME };
    removeFails = true;
    render(
      <MessageLinkPreview message={message("mine", C, at, { body: ACME.url })} selfId={YOU} />,
    );
    await settle();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Remove preview" }));
    });
    await settle();
    expect(screen.getByRole("link", { name: ACME.title })).toBeTruthy();
    expect(toasts).toEqual(["Couldn't remove the preview. Try again."]);
  });

  it("no preview from the server (removed elsewhere, or a direct message from someone with previews off): no card", async () => {
    render(
      <MessageLinkPreview
        message={message("dm", C, at, { body: ACME.url, authorId: OTHER })}
        selfId={YOU}
      />,
    );
    await settle();
    expect(calls.batches).toHaveLength(1);
    expect(document.querySelector("[data-slot=link-preview]")).toBeNull();
  });
});

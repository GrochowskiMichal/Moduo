// CF-7 review: a link longer than the function takes is never asked about;
// after a cap, only the messages the server says it skipped are asked again,
// and a reset (sign-out) drops that pending retry.

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, render } from "@testing-library/react";

import { message, YOU } from "../store/testing";
import { MessageLinkPreview } from "./message-link-preview";
import { MAX_PREVIEW_URL, resetLinkPreviews, setPreviewServer } from "./store";

const C = "00000000-0000-4000-8000-0000000000c1";
const at = "2026-12-08T10:00:00Z";

type Batch = Array<{ message_id: string; url: string }>;
let batches: Batch[];
let limitedOnce: string[];

beforeEach(() => {
  rs.useFakeTimers();
  batches = [];
  limitedOnce = [];
  setPreviewServer({
    previews: async (items) => {
      batches.push(items);
      const limited = limitedOnce;
      limitedOnce = [];
      return {
        previews: Object.fromEntries(items.map((i) => [i.message_id, null])),
        ...(limited.length ? { limited } : {}),
      };
    },
    remove: async () => {},
  });
});

afterEach(() => {
  cleanup();
  resetLinkPreviews();
  setPreviewServer(null);
  rs.useRealTimers();
});

async function advance(ms: number) {
  await act(async () => {
    await rs.advanceTimersByTimeAsync(ms);
  });
}

function show(id: string, url: string) {
  return <MessageLinkPreview key={id} message={message(id, C, at, { body: url })} selfId={YOU} />;
}

describe("asking for previews", () => {
  it("never asks about a link longer than the function takes", async () => {
    const long = `https://acmecorp.com/${"x".repeat(MAX_PREVIEW_URL)}`;
    render(<>{[show("m1", long), show("m2", "https://acmecorp.com/ok")]}</>);
    await advance(100);
    expect(batches).toEqual([[{ message_id: "m2", url: "https://acmecorp.com/ok" }]]);
  });

  it("after a cap, asks again for the skipped messages only", async () => {
    limitedOnce = ["m2"];
    render(<>{[show("m1", "https://a.example/1"), show("m2", "https://b.example/2")]}</>);
    await advance(100);
    expect(batches).toHaveLength(1);
    await advance(60_000);
    expect(batches[1]).toEqual([{ message_id: "m2", url: "https://b.example/2" }]);
  });

  it("a reset drops the pending retry", async () => {
    limitedOnce = ["m1"];
    render(show("m1", "https://a.example/1"));
    await advance(100);
    resetLinkPreviews();
    await advance(60_000);
    expect(batches).toHaveLength(1);
  });
});

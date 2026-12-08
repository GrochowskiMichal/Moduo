// The chat-link-preview function (CF-7): only a signed-in person, only for
// messages they can read, only for a link that is in the message, never for
// a removed preview or a sender who turned previews off in a direct message;
// a page is read once and cached for everyone (failures too, for less time);
// page reads are capped per person; images are stored and served through
// signed URLs.

import { describe, expect, it } from "@rstest/core";

import {
  type CacheRow,
  createPreviewHandler,
  type Deps,
  FAILURE_TTL_MS,
  type PreviewOut,
  SUCCESS_TTL_MS,
} from "./handler.ts";
import { type LinkPreview, readPreview } from "./preview.ts";
import { guardedReader } from "./reader.ts";
import { normalizeUrl, urlHash } from "./url.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const M1 = "aaaaaaaa-0000-4000-8000-000000000001";
const M2 = "aaaaaaaa-0000-4000-8000-000000000002";
const M3 = "aaaaaaaa-0000-4000-8000-000000000003";
const NOW = Date.parse("2026-12-08T12:00:00Z");
const LINK = "https://acmecorp.com/brand";
const WS = "bbbbbbbb-0000-4000-8000-000000000001";
const WS2 = "bbbbbbbb-0000-4000-8000-000000000002";

const PREVIEW: LinkPreview = { url: LINK, site: "acmecorp.com", title: "Acme Corp brand guidelines" };

type World = {
  messages: Record<string, { body: string; show: boolean; ws?: string }>;
  cache: Map<string, CacheRow>;
  stored: string[];
  reads: string[];
  rate: "ok" | "rate_limited" | "workspace_busy";
  charged: string[];
  rateCalls: number;
  read: (url: URL) => Promise<{ preview: LinkPreview | null; image: { bytes: Uint8Array; type: "image/png" } | null }>;
};

function world(over: Partial<World> = {}): World {
  return {
    messages: { [M1]: { body: `see ${LINK}`, show: true } },
    cache: new Map(),
    stored: [],
    reads: [],
    rate: "ok",
    rateCalls: 0,
    charged: [],
    read: async () => ({ preview: PREVIEW, image: { bytes: new Uint8Array([1]), type: "image/png" } }),
    ...over,
  };
}

function deps(w: World, who: "person" | "app" | "unauthorized" = "person"): Deps {
  return {
    verify: async () => (who === "person" ? { kind: "person", userId: USER } : { kind: who }),
    targets: async (_user, ids) =>
      ids
        .filter((id) => id in w.messages)
        .map((id) => ({ id, workspaceId: w.messages[id].ws ?? WS, body: w.messages[id].body, show: w.messages[id].show })),
    cacheGet: async (hashes) => hashes.map((h) => w.cache.get(h)).filter((r): r is CacheRow => !!r),
    cachePut: async (row) => {
      w.cache.set(row.url_hash, row);
    },
    rateCheck: async (_user, workspaceId) => {
      w.rateCalls += 1;
      w.charged.push(workspaceId);
      return w.rate;
    },
    storeImage: async (path) => {
      w.stored.push(path);
      return true;
    },
    signImages: async (paths) => new Map(paths.map((p) => [p, `/storage/v1/object/sign/chat-link-previews/${p}?token=t`])),
    readPreview: async (url) => {
      w.reads.push(url.href);
      return w.read(url);
    },
    now: () => NOW,
  };
}

const post = (body: unknown, method = "POST") =>
  new Request("https://fn.example/chat-link-preview", {
    method,
    headers: { authorization: "Bearer x", "content-type": "application/json" },
    body: method === "GET" ? undefined : JSON.stringify(body),
  });

async function call(w: World, body: unknown, who?: "person" | "app" | "unauthorized") {
  const res = await createPreviewHandler(deps(w, who))(post(body));
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

describe("who may ask", () => {
  it("refuses anything but POST", async () => {
    const res = await createPreviewHandler(deps(world()))(post(null, "GET"));
    expect(res.status).toBe(405);
  });
  it("refuses a signed-out caller and an app's token", async () => {
    expect((await call(world(), { items: [] }, "unauthorized")).status).toBe(401);
    expect((await call(world(), { items: [] }, "app")).status).toBe(403);
  });
  it.each([
    ["no items", {}],
    ["too many items", { items: Array.from({ length: 21 }, () => ({ message_id: M1, url: LINK })) }],
  ])("refuses %s", async (_label, body) => {
    expect((await call(world(), body)).status).toBe(400);
  });
  it.each([
    ["a bad id", { message_id: "nope", url: LINK }],
    ["a URL that isn't text", { message_id: M2, url: 7 }],
    ["a URL far too long", { message_id: M2, url: `https://a.com/${"x".repeat(3000)}` }],
  ])("drops %s and answers the rest of the batch", async (_label, bad) => {
    const { status, json } = await call(world(), { items: [bad, { message_id: M1, url: LINK }] });
    expect(status).toBe(200);
    expect(json.previews).toEqual({ [M1]: { ...PREVIEW, image: expect.any(String) } });
  });
});

describe("what it previews", () => {
  it("a message the person can't read: nothing, and nothing is fetched", async () => {
    const w = world();
    const { json } = await call(w, { items: [{ message_id: M2, url: LINK }] });
    expect(json.previews).toEqual({ [M2]: null });
    expect(w.reads).toEqual([]);
  });

  it("a removed preview, or a direct message from a sender with previews off: nothing", async () => {
    const w = world({ messages: { [M1]: { body: `see ${LINK}`, show: false } } });
    const { json } = await call(w, { items: [{ message_id: M1, url: LINK }] });
    expect(json.previews).toEqual({ [M1]: null });
    expect(w.reads).toEqual([]);
  });

  it("a link that isn't in the message: nothing (the function is no open proxy)", async () => {
    const w = world();
    const { json } = await call(w, { items: [{ message_id: M1, url: "https://elsewhere.example/" }] });
    expect(json.previews).toEqual({ [M1]: null });
    expect(w.reads).toEqual([]);
  });

  it("a piece of a longer link in the message doesn't count (the app's tokenizer, whole links)", async () => {
    const w = world({ messages: { [M1]: { body: "see https://acmecorp.com/brand-new-guide", show: true } } });
    const { json } = await call(w, { items: [{ message_id: M1, url: LINK }] });
    expect(json.previews).toEqual({ [M1]: null });
    expect(w.reads).toEqual([]);
  });

  it("a link written in Markdown, [label](url), matches; one inside code doesn't", async () => {
    const w = world({
      messages: {
        [M1]: { body: `the [brand guide](${LINK}) is up`, show: true },
        [M2]: { body: `run \`curl ${LINK}\``, show: true },
      },
    });
    const { json } = await call(w, {
      items: [
        { message_id: M1, url: LINK },
        { message_id: M2, url: LINK },
      ],
    });
    expect((json.previews as Record<string, unknown>)[M1]).not.toBeNull();
    expect((json.previews as Record<string, unknown>)[M2]).toBeNull();
  });

  it("a www. link written without a scheme, and one with Markdown escapes, still match", async () => {
    const w = world({
      messages: {
        [M1]: { body: "go to www.acmecorp.com/brand", show: true },
        [M2]: { body: "see https://acmecorp.com/snake\\_case", show: true },
      },
    });
    const { json } = await call(w, {
      items: [
        { message_id: M1, url: "https://www.acmecorp.com/brand" },
        { message_id: M2, url: "https://acmecorp.com/snake_case" },
      ],
    });
    expect(Object.values(json.previews as object).every((p) => p !== null)).toBe(true);
  });

  it("a one-time or secret link: nothing, and it is never opened", async () => {
    const magic = "https://app.example/auth/magic?token=abc123";
    const share = "https://files.example/s/kq3ZbN8xR2vT7mPw5LcY9dHf";
    const w = world({ messages: { [M1]: { body: magic, show: true }, [M2]: { body: share, show: true } } });
    const { json } = await call(w, {
      items: [
        { message_id: M1, url: magic },
        { message_id: M2, url: share },
      ],
    });
    expect(json.previews).toEqual({ [M1]: null, [M2]: null });
    expect(w.reads).toEqual([]);
    expect(w.rateCalls).toBe(0);
  });

  it("a Moduo link or a private address: nothing", async () => {
    const w = world({
      messages: {
        [M1]: { body: "https://app.moduo.app/tasks/1", show: true },
        [M2]: { body: "https://127.0.0.1/admin", show: true },
      },
    });
    const { json } = await call(w, {
      items: [
        { message_id: M1, url: "https://app.moduo.app/tasks/1" },
        { message_id: M2, url: "https://127.0.0.1/admin" },
      ],
    });
    expect(json.previews).toEqual({ [M1]: null, [M2]: null });
    expect(w.reads).toEqual([]);
  });
});

describe("reading, caching and capping", () => {
  it("a first read: counted, fetched, its image stored, cached for everyone, served with a signed image", async () => {
    const w = world();
    const { json } = await call(w, { items: [{ message_id: M1, url: LINK }] });
    const hash = await urlHash(normalizeUrl(new URL(LINK)));
    expect(w.rateCalls).toBe(1);
    expect(w.reads).toEqual([LINK]);
    expect(w.stored).toEqual([hash]);
    const { url: _url, ...stored } = PREVIEW;
    expect(w.cache.get(hash)).toMatchObject({ ok: true, image_path: hash, preview: stored });
    expect(JSON.stringify(w.cache.get(hash))).not.toContain("acmecorp.com/brand");
    expect(Date.parse(w.cache.get(hash)!.expires_at)).toBe(NOW + SUCCESS_TTL_MS);
    expect(json.previews).toEqual({
      [M1]: { ...PREVIEW, image: `/storage/v1/object/sign/chat-link-previews/${hash}?token=t` },
    });
  });

  it("a cached page: no read, no count", async () => {
    const w = world();
    await call(w, { items: [{ message_id: M1, url: LINK }] });
    w.reads = [];
    w.rateCalls = 0;
    const { json } = await call(w, { items: [{ message_id: M1, url: LINK }] });
    expect(w.reads).toEqual([]);
    expect(w.rateCalls).toBe(0);
    expect((json.previews as Record<string, LinkPreview>)[M1].title).toBe(PREVIEW.title);
  });

  it("an expired copy is read again", async () => {
    const w = world();
    const hash = await urlHash(normalizeUrl(new URL(LINK)));
    w.cache.set(hash, {
      url_hash: hash,
      ok: true,
      preview: { ...PREVIEW, title: "Old" },
      image_path: null,
      fetched_at: new Date(NOW - 8 * 86_400_000).toISOString(),
      expires_at: new Date(NOW - 1000).toISOString(),
    });
    const { json } = await call(w, { items: [{ message_id: M1, url: LINK }] });
    expect(w.reads).toEqual([LINK]);
    expect((json.previews as Record<string, LinkPreview>)[M1].title).toBe(PREVIEW.title);
  });

  it("one link in two messages is read once", async () => {
    const w = world({
      messages: { [M1]: { body: LINK, show: true }, [M2]: { body: `again ${LINK}#top`, show: true } },
    });
    await call(w, {
      items: [
        { message_id: M1, url: LINK },
        { message_id: M2, url: `${LINK}#top` },
      ],
    });
    expect(w.reads).toEqual([LINK]);
    expect(w.rateCalls).toBe(1);
  });

  it("a page with no preview is cached as a failure, for less time, and not read again meanwhile", async () => {
    const w = world({ read: async () => ({ preview: null, image: null }) });
    const first = await call(w, { items: [{ message_id: M1, url: LINK }] });
    expect(first.json.previews).toEqual({ [M1]: null });
    const hash = await urlHash(normalizeUrl(new URL(LINK)));
    expect(w.cache.get(hash)).toMatchObject({ ok: false, preview: null });
    expect(Date.parse(w.cache.get(hash)!.expires_at)).toBe(NOW + FAILURE_TTL_MS);
    await call(w, { items: [{ message_id: M1, url: LINK }] });
    expect(w.reads).toEqual([LINK]);
  });

  it("over the cap: nothing read, nothing cached, and the answer says to come back later", async () => {
    const w = world({ rate: "rate_limited" });
    const { json } = await call(w, { items: [{ message_id: M1, url: LINK }] });
    expect(json).toEqual({ previews: { [M1]: null }, limited: [M1] });
    expect(w.reads).toEqual([]);
    expect(w.cache.size).toBe(0);
  });

  it("the read is charged to the workspace the link was posted in", async () => {
    const w = world({ messages: { [M1]: { body: LINK, show: true, ws: WS2 } } });
    await call(w, { items: [{ message_id: M1, url: LINK }] });
    expect(w.charged).toEqual([WS2]);
  });

  it("over the workspace's cap: nothing read, and the answer says to come back later", async () => {
    const w = world({ rate: "workspace_busy" });
    const { json } = await call(w, { items: [{ message_id: M1, url: LINK }] });
    expect(json).toEqual({ previews: { [M1]: null }, limited: [M1] });
    expect(w.reads).toEqual([]);
  });

  it("names only the messages the cap skipped, not the ones it read", async () => {
    const other = "https://other.example/x";
    const w = world({
      messages: { [M1]: { body: LINK, show: true }, [M2]: { body: other, show: true } },
    });
    const d = deps(w);
    let n = 0;
    d.rateCheck = async () => (++n === 1 ? "ok" : "rate_limited");
    const res = await createPreviewHandler(d)(
      post({ items: [{ message_id: M1, url: LINK }, { message_id: M2, url: other }] }),
    );
    const json = (await res.json()) as { limited?: string[] };
    expect(json.limited).toEqual([M2]);
  });

  it("a failing cap check reads nothing (fails closed)", async () => {
    const w = world();
    const d = deps(w);
    d.rateCheck = async () => {
      throw new Error("db down");
    };
    const res = await createPreviewHandler(d)(post({ items: [{ message_id: M1, url: LINK }] }));
    expect(await res.json()).toEqual({ previews: { [M1]: null }, limited: [M1] });
    expect(w.reads).toEqual([]);
  });

  it("a preview without an image has no image field", async () => {
    const w = world({ read: async () => ({ preview: PREVIEW, image: null }) });
    const { json } = await call(w, { items: [{ message_id: M1, url: LINK }] });
    expect(json.previews).toEqual({ [M1]: PREVIEW });
    expect(w.stored).toEqual([]);
  });

  it("a read that throws is a failure for that link only", async () => {
    const other = "https://other.example/x";
    const w = world({
      messages: { [M1]: { body: LINK, show: true }, [M3]: { body: other, show: true } },
      read: async (url) => {
        if (url.href === other) throw new Error("boom");
        return { preview: PREVIEW, image: null };
      },
    });
    const { json } = await call(w, {
      items: [
        { message_id: M1, url: LINK },
        { message_id: M3, url: other },
      ],
    });
    expect(json.previews).toEqual({ [M1]: PREVIEW, [M3]: null });
  });
});

describe("every hop is checked for one-time links (the real reader, a fake network)", () => {
  const PUBLIC = ["93.184.216.34"];
  const resolve = async () => PUBLIC;

  /** A world whose reads go through guardedReader; `answer` plays the network and logs what was asked. */
  function networked(body: string, answer: (url: string) => Response) {
    const asked: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      asked.push(String(input));
      return answer(String(input));
    }) as typeof fetch;
    const w = world({ messages: { [M1]: { body, show: true } } });
    const d = deps(w);
    d.readPreview = (url) => readPreview(url, guardedReader(fetchImpl, resolve));
    return { w, d, asked };
  }

  it("a harmless-looking link that redirects to a one-time link: the one-time link is never opened", async () => {
    const short = "https://short.example/go";
    const { d, asked } = networked(`see ${short}`, (url) =>
      url === short
        ? new Response(null, { status: 302, headers: { location: "https://app.example/session/new?token=abc123" } })
        : new Response("<html><head><title>Signed in</title></head></html>", {
            headers: { "content-type": "text/html" },
          }),
    );
    const res = await createPreviewHandler(d)(post({ items: [{ message_id: M1, url: short }] }));
    expect(await res.json()).toEqual({ previews: { [M1]: null } });
    expect(asked).toEqual([short]);
  });

  it("a page naming an image with a token: the card shows, the image is never fetched", async () => {
    const page = "https://plain.example/post";
    const html = `<html><head><meta property="og:title" content="A post">
      <meta property="og:image" content="https://cdn.example/card.png?token=abc123"></head></html>`;
    const { d, w, asked } = networked(page, () => new Response(html, { headers: { "content-type": "text/html" } }));
    const res = await createPreviewHandler(d)(post({ items: [{ message_id: M1, url: page }] }));
    const { previews } = (await res.json()) as { previews: Record<string, PreviewOut | null> };
    expect(previews[M1]).toMatchObject({ title: "A post", site: "plain.example" });
    expect(previews[M1]?.image).toBeUndefined();
    expect(asked).toEqual([page]);
    expect(w.stored).toEqual([]);
  });

  it("a page naming its oEmbed with a signature: never fetched", async () => {
    const page = "https://plain.example/clip";
    const html = `<html><head><link rel="alternate" type="application/json+oembed"
      href="https://media.example/oembed?url=x&signature=abc"></head></html>`;
    const { d, asked } = networked(page, () => new Response(html, { headers: { "content-type": "text/html" } }));
    await createPreviewHandler(d)(post({ items: [{ message_id: M1, url: page }] }));
    expect(asked).toEqual([page]);
  });

  it("an ordinary redirect is still followed", async () => {
    const old = "https://old.example/a";
    const { d, asked } = networked(old, (url) =>
      url === old
        ? new Response(null, { status: 301, headers: { location: "https://new.example/a" } })
        : new Response("<html><head><title>Moved page</title></head></html>", {
            headers: { "content-type": "text/html" },
          }),
    );
    const res = await createPreviewHandler(d)(post({ items: [{ message_id: M1, url: old }] }));
    const { previews } = (await res.json()) as { previews: Record<string, PreviewOut | null> };
    expect(previews[M1]?.title).toBe("Moved page");
    expect(asked).toEqual([old, "https://new.example/a"]);
  });
});

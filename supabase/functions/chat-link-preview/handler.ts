/**
 * chat-link-preview's request handling (CF-7), with every outside effect
 * passed in (`Deps`) so the tests run it in Node; index.ts wires the real ones.
 *
 * Request: POST `{ items: [{ message_id, url }] }`, up to 20, from the app,
 * for the first outside link of each message on screen.
 * Answer: `{ previews: { [message_id]: Preview | null }, limited?: [message_id] }`:
 * `limited` names the messages whose page wasn't read because a cap said no
 * (the app asks again for those only, later). A malformed item is dropped,
 * never the whole batch.
 *
 * For each item, in order:
 *  1. the caller must be able to read the message (`targets`, the same rule
 *     as chat_messages' RLS), and the message must allow a preview: not
 *     deleted, not removed by its sender, not a direct message from a sender
 *     who turned previews off;
 *  2. the link must be in the message's text, so the function reads only
 *     links people actually posted, never one a caller made up;
 *  3. the link must pass url.ts's guard;
 *  4. a cached copy is served when fresh; otherwise the read counts against
 *     the caller's cap, the page is read once for every workspace, its image
 *     stored in Storage, and the result (a failure too) cached.
 * Images go back as short-lived signed Storage URLs: the viewer's browser
 * never asks the page's own server.
 */

import { APP_TOKEN_REFUSAL } from "../_shared/app-token.ts";
import { withAppCors } from "../_shared/cors.ts";
import type { LinkPreview, StoredImage } from "./preview.ts";
import { linksInStoredBody } from "../_shared/contracts/chat-urls.ts";
import { looksSecret } from "./secret.ts";
import { MAX_URL_LENGTH, normalizeUrl, previewTarget, urlHash } from "./url.ts";

export const MAX_ITEMS = 20;
/** How long a read page stays fresh. */
export const SUCCESS_TTL_MS = 7 * 86_400_000;
/** How long a page with no preview (or a failed read) waits before another try. */
export const FAILURE_TTL_MS = 6 * 3_600_000;
/** Pages read at once for one request. */
const CONCURRENCY = 4;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CORS = { methods: "POST, OPTIONS", headers: "authorization, content-type, apikey, x-client-info" };

export type CacheRow = {
  url_hash: string;
  ok: boolean;
  preview: LinkPreview | null;
  image_path: string | null;
  fetched_at: string;
  expires_at: string;
};

export type Caller = { kind: "person"; userId: string } | { kind: "app" } | { kind: "unauthorized" };

export interface Deps {
  verify(authorization: string | null): Promise<Caller>;
  /** The readable ones among `ids`, each with its body and whether it may show a preview. */
  targets(
    userId: string,
    ids: string[],
  ): Promise<Array<{ id: string; workspaceId: string; body: string; show: boolean }>>;
  cacheGet(hashes: string[]): Promise<CacheRow[]>;
  cachePut(row: CacheRow): Promise<void>;
  /** One more page read for this person, charged to the workspace the link was posted in. */
  rateCheck(userId: string, workspaceId: string): Promise<"ok" | "rate_limited" | "workspace_busy">;
  storeImage(path: string, bytes: Uint8Array, type: StoredImage["type"]): Promise<boolean>;
  signImages(paths: string[]): Promise<Map<string, string>>;
  readPreview(url: URL): Promise<{ preview: LinkPreview | null; image: StoredImage | null }>;
  now(): number;
  /** Clears expired rows and their images now and then (index.ts). */
  prune?(): Promise<void>;
}

export type PreviewOut = LinkPreview & { image?: string };

type Item = { messageId: string; url: string };

function readItems(body: unknown): Item[] | null {
  if (body === null || typeof body !== "object") return null;
  const items = (body as { items?: unknown }).items;
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_ITEMS) return null;
  const out: Item[] = [];
  for (const raw of items) {
    // A malformed item is dropped; the rest of the batch still gets its answers.
    if (raw === null || typeof raw !== "object") continue;
    const { message_id, url } = raw as { message_id?: unknown; url?: unknown };
    if (typeof message_id !== "string" || !UUID.test(message_id)) continue;
    if (typeof url !== "string" || url.length === 0 || url.length > MAX_URL_LENGTH) continue;
    out.push({ messageId: message_id.toLowerCase(), url });
  }
  return out;
}

/**
 * The link is one the message holds, found by the app's own tokenizer
 * (`_shared/contracts/chat-urls.ts`, which a message's first link is read
 * with): a whole link, never a piece of a longer one.
 */
export function linkInBody(url: string, body: string): boolean {
  return linksInStoredBody(body).has(url);
}

function fresh(row: CacheRow | undefined, now: number): row is CacheRow {
  return !!row && Date.parse(row.expires_at) > now;
}

async function inBatches<T>(items: T[], size: number, run: (item: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(run));
  }
}

/** By hash: the page to read, the messages that want it, the workspace charged for the read. */
type Wanted = Map<string, { url: URL; messages: string[]; workspaceId: string }>;

/** Steps 2–3: the links in the messages that we read, keyed by their normalized form's hash. */
async function wantedLinks(
  items: Item[],
  targets: Map<string, { workspaceId: string; body: string; show: boolean }>,
): Promise<Wanted> {
  const wanted: Wanted = new Map();
  for (const item of items) {
    const target = targets.get(item.messageId);
    if (!target?.show || !linkInBody(item.url, target.body)) continue;
    const url = previewTarget(item.url);
    if (!url) continue;
    const normalized = normalizeUrl(url);
    // A one-time or secret link is never opened (secret.ts).
    if (looksSecret(new URL(normalized))) continue;
    const hash = await urlHash(normalized);
    const entry = wanted.get(hash) ?? { url: new URL(normalized), messages: [], workspaceId: target.workspaceId };
    entry.messages.push(item.messageId);
    wanted.set(hash, entry);
  }
  return wanted;
}

/** The fresh cached rows among `hashes`; a failed read is an empty cache. */
async function cachedRows(deps: Deps, hashes: string[], now: number): Promise<Map<string, CacheRow>> {
  const rows = new Map<string, CacheRow>();
  if (hashes.length === 0) return rows;
  const cached = await deps.cacheGet(hashes).catch((error: unknown) => {
    console.error("[chat-link-preview] cache read failed", String(error));
    return [] as CacheRow[];
  });
  for (const row of cached) {
    if (fresh(row, now)) rows.set(row.url_hash, row);
  }
  return rows;
}

/**
 * The misses the caps allow (the person's and the workspace's), in order;
 * `limited` once one was refused. Fails closed: an error is a refusal.
 */
async function allowedReads(
  deps: Deps,
  userId: string,
  misses: string[],
  wanted: Wanted,
): Promise<{ allowed: string[]; limited: string[] }> {
  const allowed: string[] = [];
  for (const [i, hash] of misses.entries()) {
    const workspaceId = wanted.get(hash)!.workspaceId;
    const verdict = await deps.rateCheck(userId, workspaceId).catch(() => "rate_limited" as const);
    if (verdict !== "ok") {
      // This one and every miss after it: the messages to ask again for, later.
      return { allowed, limited: misses.slice(i).flatMap((h) => wanted.get(h)!.messages) };
    }
    allowed.push(hash);
  }
  return { allowed, limited: [] };
}

/** Step 4's read: the page, its image stored, the result (a failure too) cached. */
async function readAndCache(deps: Deps, hash: string, url: URL, now: number): Promise<CacheRow> {
  let preview: LinkPreview | null = null;
  let imagePath: string | null = null;
  try {
    const read = await deps.readPreview(url);
    // The cache holds the page's text, never the link itself.
    preview = read.preview ? withoutUrl(read.preview) : null;
    if (preview && read.image && (await deps.storeImage(hash, read.image.bytes, read.image.type))) {
      imagePath = hash;
    }
  } catch {
    preview = null;
  }
  const row: CacheRow = {
    url_hash: hash,
    ok: preview !== null,
    preview,
    image_path: imagePath,
    fetched_at: new Date(now).toISOString(),
    expires_at: new Date(now + (preview ? SUCCESS_TTL_MS : FAILURE_TTL_MS)).toISOString(),
  };
  await deps.cachePut(row).catch((error: unknown) => {
    console.error("[chat-link-preview] cache write failed", String(error));
  });
  return row;
}

/** Each message's card, with its image's signed path. */
async function answers(
  deps: Deps,
  wanted: Wanted,
  rows: Map<string, CacheRow>,
  previews: Record<string, PreviewOut | null>,
): Promise<void> {
  const paths = [...new Set([...rows.values()].filter((r) => r.ok && r.image_path).map((r) => r.image_path!))];
  const signed = paths.length > 0 ? await deps.signImages(paths).catch(() => new Map<string, string>()) : new Map();
  for (const [hash, { url, messages }] of wanted) {
    const row = rows.get(hash);
    if (!row?.ok || !row.preview) continue;
    const image = row.image_path ? signed.get(row.image_path) : undefined;
    const out: PreviewOut = { ...row.preview, url: url.href, ...(image ? { image } : {}) };
    for (const id of messages) previews[id] = out;
  }
}

function withoutUrl(preview: LinkPreview): LinkPreview {
  const { url: _url, ...rest } = preview;
  return rest as LinkPreview;
}

async function readBody(req: Request): Promise<Item[] | null> {
  try {
    return readItems(await req.json());
  } catch {
    return null;
  }
}

export function createPreviewHandler(deps: Deps) {
  return withAppCors(CORS, async (req: Request) => {
    if (req.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
    const caller = await deps.verify(req.headers.get("Authorization"));
    if (caller.kind === "app") return Response.json(APP_TOKEN_REFUSAL, { status: 403 });
    if (caller.kind !== "person") return Response.json({ error: "unauthorized" }, { status: 401 });
    const items = await readBody(req);
    if (!items) return Response.json({ error: "bad_request" }, { status: 400 });

    const previews: Record<string, PreviewOut | null> = Object.fromEntries(items.map((i) => [i.messageId, null]));

    // 1. Readable messages that may show a preview.
    let readable: Awaited<ReturnType<Deps["targets"]>>;
    try {
      readable = await deps.targets(caller.userId, [...new Set(items.map((i) => i.messageId))]);
    } catch (error) {
      console.error("[chat-link-preview] targets failed", String(error));
      return Response.json({ error: "unavailable" }, { status: 503 });
    }
    const wanted = await wantedLinks(items, new Map(readable.map((t) => [t.id.toLowerCase(), t])));

    // 4. Cached copies, then capped reads for the rest.
    const now = deps.now();
    const rows = await cachedRows(deps, [...wanted.keys()], now);
    const misses = [...wanted.keys()].filter((h) => !rows.has(h));
    const { allowed, limited } = await allowedReads(deps, caller.userId, misses, wanted);
    await inBatches(allowed, CONCURRENCY, async (hash) => {
      rows.set(hash, await readAndCache(deps, hash, wanted.get(hash)!.url, now));
    });
    await answers(deps, wanted, rows, previews);

    if (deps.prune && Math.random() < 0.02) {
      deps.prune().catch((error) => console.warn("[chat-link-preview] prune failed", String(error)));
    }
    return Response.json(limited.length > 0 ? { previews, limited } : { previews });
  });
}

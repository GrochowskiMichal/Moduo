// Link previews for the messages on screen (CF-7, call 13). Each message's
// first outside link is asked of the `chat-link-preview` function, batched
// (up to 20 a request, gathered for a moment) and kept for the tab, so a
// message scrolled away and back draws its card at once. The server decides
// whether a message may show one (its read rule, a removed preview, a direct
// message from someone who turned previews off) and serves images as signed
// Storage paths, put here after this app's Supabase URL.
//
// Removing a preview is the sender's: it hides the card here at once and
// stores the removal on the message (`chat_op_remove_link_preview`), which
// reaches everyone else as the message's `linkPreviewHiddenAt`.

import { useEffect, useSyncExternalStore } from "react";

import { getRuntime } from "@/lib/runtime";

export type LinkPreview = {
  url: string;
  site: string;
  title: string;
  description?: string;
  provider?: "youtube" | "loom" | "figma" | "github" | "google";
  kind?: string;
  embed?: string;
  duration?: number;
  /** An absolute URL on this app's Supabase project. */
  image?: string;
};

type Item = { message_id: string; url: string };
/** `limited`: the messages a cap skipped, asked for again later (only those). */
type Answer = { previews: Record<string, unknown>; limited?: readonly string[] };
export type PreviewTransport = (items: Item[]) => Promise<Answer>;

/** Loading, then the card or null (no preview). */
type Entry = { state: "loading" } | { state: "done"; preview: LinkPreview | null; at: number };

const BATCH = 20;
/** Signed picture paths last 6 h: an answer older than this is asked again when its card mounts. */
const KEEP_MS = 5 * 3_600_000;
const GATHER_MS = 40;
/** After the server says "too many reads", wait this long before asking again. */
const LIMITED_WAIT_MS = 60_000;
const IMAGE_PATH = "/storage/v1/object/sign/chat-link-previews/";
const PROVIDERS = new Set(["youtube", "loom", "figma", "github", "google"]);
const EMBED_HOSTS = new Set(["https://www.youtube-nocookie.com", "https://www.loom.com"]);

const entries = new Map<string, Entry>();
const removed = new Set<string>();
const listeners = new Set<() => void>();
let queue: Item[] = [];
/** What a cap skipped, waiting for the retry timer. */
let waiting: Item[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
/** The wait before asking again for what a cap skipped (cleared with the rest). */
let retryTimer: ReturnType<typeof setTimeout> | null = null;
/** A link longer than this is never asked about (the function's own limit). */
export const MAX_PREVIEW_URL = 2048;
let transport: PreviewTransport | null = null;
let remover: ((messageId: string) => Promise<void>) | null = null;
let supabaseUrl = "";

const keyOf = (messageId: string, url: string) => `${messageId} ${url}`;

function notify(): void {
  for (const fn of listeners) fn();
}

function str(v: unknown, max = 400): string | undefined {
  return typeof v === "string" && v.trim() !== "" ? v.slice(0, max) : undefined;
}

function providerOf(v: unknown): LinkPreview["provider"] {
  return typeof v === "string" && PROVIDERS.has(v) ? (v as LinkPreview["provider"]) : undefined;
}

/** A player only on the two hosts we embed. */
function embedOf(v: unknown): string | undefined {
  const embed = str(v, 300);
  if (!embed) return undefined;
  try {
    return EMBED_HOSTS.has(new URL(embed).origin) ? embed : undefined;
  } catch {
    return undefined;
  }
}

/** Only Moduo's own signed image paths, after this app's Supabase URL. */
function imageOf(v: unknown, base: string): string | undefined {
  const image = str(v, 2048);
  return image?.startsWith(IMAGE_PATH) && base ? `${base.replace(/\/+$/, "")}${image}` : undefined;
}

function durationOf(v: unknown): number | undefined {
  return typeof v === "number" && v > 0 && v < 86_400 ? Math.round(v) : undefined;
}

/** The server's answer for one message, checked field by field. */
export function readPreview(raw: unknown, base: string): LinkPreview | null {
  if (raw === null || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const url = str(r.url, 2048);
  const site = str(r.site, 80);
  const title = str(r.title, 200);
  if (!url || !site || !title || !/^https?:\/\//i.test(url)) return null;
  const out: LinkPreview = {
    url,
    site,
    title,
    description: str(r.description, 300),
    provider: providerOf(r.provider),
    kind: str(r.kind, 60),
    embed: embedOf(r.embed),
    duration: durationOf(r.duration),
    image: imageOf(r.image, base),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as LinkPreview;
}

async function defaultTransport(items: Item[]): Promise<Answer> {
  const chat = getRuntime()?.chat;
  if (!chat) throw new Error("no_runtime");
  const answer = await chat.linkPreviews(
    items.map((i) => ({ messageId: i.message_id, url: i.url })),
  );
  supabaseUrl = answer.base;
  return answer;
}

async function flush(): Promise<void> {
  timer = null;
  const batch = queue.splice(0, BATCH);
  if (queue.length > 0) schedule(0);
  if (batch.length === 0) return;
  let answer: Answer;
  try {
    answer = await (transport ?? defaultTransport)(batch);
  } catch {
    // Unreachable or refused: no card this time; the next visit asks again.
    for (const item of batch) entries.delete(keyOf(item.message_id, item.url));
    notify();
    return;
  }
  const previews = answer?.previews ?? {};
  const limited = new Set(answer?.limited ?? []);
  const retry: Item[] = [];
  for (const item of batch) {
    const raw = previews[item.message_id];
    if (!raw && limited.has(item.message_id)) {
      retry.push(item);
      continue;
    }
    entries.set(keyOf(item.message_id, item.url), {
      state: "done",
      preview: readPreview(raw, supabaseUrl),
      at: Date.now(),
    });
  }
  notify();
  if (retry.length > 0) {
    if (retryTimer !== null) clearTimeout(retryTimer);
    const later = [...waiting, ...retry];
    waiting = later;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      queue.push(...waiting);
      waiting = [];
      schedule(0);
    }, LIMITED_WAIT_MS);
  }
}

function schedule(delay = GATHER_MS): void {
  if (timer !== null) return;
  timer = setTimeout(() => void flush(), delay);
}

function request(messageId: string, url: string): void {
  // Longer than the function takes: no card, and nothing asked.
  if (url.length > MAX_PREVIEW_URL) return;
  const key = keyOf(messageId, url);
  const entry = entries.get(key);
  if (entry && (entry.state === "loading" || Date.now() - entry.at < KEEP_MS)) return;
  entries.set(key, { state: "loading" });
  queue.push({ message_id: messageId, url });
  schedule();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** The message's preview: undefined while loading (or not asked), null when it has none. */
export function previewOf(messageId: string, url: string | null): LinkPreview | null | undefined {
  if (!url || removed.has(messageId)) return null;
  const entry = entries.get(keyOf(messageId, url));
  return entry?.state === "done" ? entry.preview : undefined;
}

/** The card for `messageId`'s link (null: none; undefined: not known yet). Asks the server once. */
export function useLinkPreview(
  messageId: string,
  url: string | null,
): LinkPreview | null | undefined {
  useEffect(() => {
    if (url && !removed.has(messageId)) request(messageId, url);
  }, [messageId, url]);
  return useSyncExternalStore(
    subscribe,
    () => previewOf(messageId, url),
    () => undefined,
  );
}

/** True when the message shows a card now (the ⋯ menu offers "Remove preview" then). */
export function previewShown(messageId: string): boolean {
  if (removed.has(messageId)) return false;
  for (const [key, entry] of entries) {
    if (key.startsWith(`${messageId} `) && entry.state === "done" && entry.preview) return true;
  }
  return false;
}

/**
 * Hide the card here at once and store the removal on the message. On a
 * failure the card comes back and the error is thrown for the caller's toast.
 */
export async function removeLinkPreview(messageId: string): Promise<void> {
  removed.add(messageId);
  notify();
  try {
    await (remover ?? defaultRemove)(messageId);
  } catch (error) {
    removed.delete(messageId);
    notify();
    throw error;
  }
}

async function defaultRemove(messageId: string): Promise<void> {
  const chat = getRuntime()?.chat;
  if (!chat) throw new Error("no_runtime");
  await chat.removeLinkPreview(messageId);
}

/** Tests: a fake server (previews and the remove op), and a clean slate. */
export function setPreviewServer(
  next: {
    previews: PreviewTransport;
    remove: (messageId: string) => Promise<void>;
    base?: string;
  } | null,
): void {
  transport = next?.previews ?? null;
  remover = next?.remove ?? null;
  supabaseUrl = next ? (next.base ?? "https://project.supabase.co") : "";
}

export function resetLinkPreviews(): void {
  entries.clear();
  removed.clear();
  queue = [];
  waiting = [];
  if (timer !== null) clearTimeout(timer);
  timer = null;
  if (retryTimer !== null) clearTimeout(retryTimer);
  retryTimer = null;
  notify();
}

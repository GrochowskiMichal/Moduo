/**
 * Reading a page for its preview (CF-7): Open Graph, then Twitter, then the
 * page's own <title> and description; an oEmbed answer's text and thumbnail
 * (never its `html`: the app builds a player only for hosts it knows, from an
 * id it parsed itself, see providers.ts). Everything comes back as plain,
 * capped text; the app renders it as text, never as markup.
 */

export type PageMeta = {
  title?: string;
  description?: string;
  siteName?: string;
  image?: string;
  /** A JSON oEmbed endpoint the page names (read through the same guard). */
  oembed?: string;
};

export type OEmbed = { title?: string; author?: string; thumbnail?: string; duration?: number };

const TITLE_MAX = 200;
const DESCRIPTION_MAX = 300;
const SITE_MAX = 80;
/** The tags we want live in the head: never scan more than this. */
const SCAN_MAX = 512 * 1024;

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  middot: "·",
  bull: "•",
  copy: "©",
  reg: "®",
  trade: "™",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return whole;
      return String.fromCodePoint(code);
    }
    return NAMED[body.toLowerCase()] ?? whole;
  });
}

/** Decoded, whitespace collapsed, control characters dropped, capped with an ellipsis. */
function clean(raw: string | undefined, max: number): string | undefined {
  if (raw === undefined) return undefined;
  // deno-lint-ignore no-control-regex
  const text = decodeEntities(raw).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return undefined;
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** An absolute http(s) URL, or undefined. */
export function httpUrl(raw: string | undefined, base?: URL): string | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(decodeEntities(raw.trim()), base);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function attributes(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of text.matchAll(/([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    const name = m[1].toLowerCase();
    if (!(name in out)) out[name] = m[2] ?? m[3] ?? m[4] ?? "";
  }
  return out;
}

/** The page's text as its charset says (the header's), UTF-8 otherwise. */
export function decodePage(bytes: Uint8Array, contentType: string | null): string {
  const declared = /charset\s*=\s*"?([\w-]+)/i.exec(contentType ?? "")?.[1];
  if (declared) {
    try {
      return new TextDecoder(declared.toLowerCase()).decode(bytes);
    } catch {
      // an unknown label: fall through
    }
  }
  const head = new TextDecoder().decode(bytes.subarray(0, 2048));
  const meta = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1];
  if (meta) {
    try {
      return new TextDecoder(meta.toLowerCase()).decode(bytes);
    } catch {
      // fall through
    }
  }
  return new TextDecoder().decode(bytes);
}

/** The head's text: before </head>, without comments, scripts or styles. */
function headOf(text: string): string {
  const end = text.search(/<\/head\s*>/i);
  return (end >= 0 ? text.slice(0, end) : text)
    .replace(/<!--[\s\S]*?(-->|$)/g, " ")
    .replace(/<(script|style|noscript|template)\b[\s\S]*?(<\/\1\s*>|$)/gi, " ");
}

function isOEmbedLink(attrs: Record<string, string>): boolean {
  return (
    (attrs.rel ?? "").toLowerCase().split(/\s+/).includes("alternate") &&
    (attrs.type ?? "").toLowerCase() === "application/json+oembed"
  );
}

/**
 * The `<meta …>` and `<link …>` tags, in one pass: a tag ends at the first `>`
 * outside quotes, and the scan goes on after it. A tag that never closes ends
 * the scan, so a page of unclosed tags costs one read, not one per tag.
 */
function tagNameAt(lower: string, open: number): "meta" | "link" | null {
  const name = lower.startsWith("<meta", open) ? "meta" : lower.startsWith("<link", open) ? "link" : null;
  return name && /[\s/>]/.test(lower[open + 5] ?? "") ? name : null;
}

/** The index of the `>` that closes a tag, outside quotes; -1 when it never closes. */
function tagEnd(head: string, from: number): number {
  let quote = "";
  for (let i = from; i < head.length; i++) {
    const c = head[i];
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === ">") {
      return i;
    }
  }
  return -1;
}

function* tagsOf(head: string): Generator<{ name: "meta" | "link"; body: string }> {
  const lower = head.toLowerCase();
  let open = lower.indexOf("<");
  while (open >= 0) {
    const name = tagNameAt(lower, open);
    if (!name) {
      open = lower.indexOf("<", open + 1);
      continue;
    }
    const end = tagEnd(head, open + 5);
    if (end < 0) return;
    yield { name, body: head.slice(open + 5, end) };
    open = lower.indexOf("<", end + 1);
  }
}

/** Every <meta> by its property or name (the first of each), and the oEmbed link. */
function headTags(head: string, base: URL): { meta: Map<string, string>; oembed?: string } {
  const meta = new Map<string, string>();
  let oembed: string | undefined;
  for (const tag of tagsOf(head)) {
    const attrs = attributes(tag.body);
    if (tag.name === "link") {
      if (!oembed && isOEmbedLink(attrs)) oembed = httpUrl(attrs.href, base);
      continue;
    }
    const key = (attrs.property || attrs.name || "").toLowerCase();
    if (key && attrs.content !== undefined && !meta.has(key)) meta.set(key, attrs.content);
  }
  return { meta, oembed };
}

/** The first <title>'s text, found with plain searches (no backtracking). */
function titleOf(text: string): string | undefined {
  const lower = text.toLowerCase();
  const open = lower.indexOf("<title");
  if (open < 0) return undefined;
  const start = lower.indexOf(">", open);
  if (start < 0) return undefined;
  const end = lower.indexOf("</title", start);
  return end < 0 ? undefined : text.slice(start + 1, end);
}

/** The object without its undefined fields. */
function defined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

export function parsePage(html: string, base: URL): PageMeta {
  const text = html.slice(0, SCAN_MAX);
  const { meta, oembed } = headTags(headOf(text), base);
  const pageTitle = titleOf(headOf(text) || text);
  const first = (...keys: string[]) => keys.map((k) => meta.get(k)).find((v) => v !== undefined && v.trim() !== "");
  return defined<PageMeta>({
    title: clean(first("og:title", "twitter:title") ?? pageTitle, TITLE_MAX),
    description: clean(first("og:description", "twitter:description", "description"), DESCRIPTION_MAX),
    siteName: clean(first("og:site_name", "application-name"), SITE_MAX),
    image: httpUrl(first("og:image:secure_url", "og:image:url", "og:image", "twitter:image", "twitter:image:src"), base),
    oembed,
  });
}

export function parseOEmbed(raw: unknown): OEmbed {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  const seconds = typeof r.duration === "number" && Number.isFinite(r.duration) ? r.duration : 0;
  return defined<OEmbed>({
    title: clean(str(r.title), TITLE_MAX),
    author: clean(str(r.author_name), SITE_MAX),
    thumbnail: httpUrl(str(r.thumbnail_url)),
    duration: seconds > 0 && seconds < 86_400 ? Math.round(seconds) : undefined,
  });
}

const SIGN_IN_TITLE = /^(sign[\s-]?in|log[\s-]?in|login|sign[\s-]?up)\b|\b(sign in|log in) to\b|google accounts/i;
const SIGN_IN_HOST = /^(accounts|login|signin|auth|sso)\./i;
const SIGN_IN_PATH = /\/(login|signin|sign_in|sign-in|session|sessions|auth)(\/|$)/i;

/** A page that only asks to sign in: the link is private, so the title isn't the item's. */
export function looksLikeSignIn(meta: PageMeta, finalUrl: URL): boolean {
  if (meta.title && SIGN_IN_TITLE.test(meta.title)) return true;
  return SIGN_IN_HOST.test(finalUrl.hostname) || SIGN_IN_PATH.test(finalUrl.pathname);
}

export type ImageType = "image/png" | "image/jpeg" | "image/gif" | "image/webp";

/** The image's type by its first bytes; null for anything else (SVG included). */
export function sniffImage(bytes: Uint8Array): ImageType | null {
  const b = (i: number) => bytes[i] ?? -1;
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return "image/png";
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return "image/jpeg";
  if (b(0) === 0x47 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x38) return "image/gif";
  if (
    b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 &&
    b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

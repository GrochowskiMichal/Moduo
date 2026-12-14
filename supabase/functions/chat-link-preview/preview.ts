/**
 * One link's preview (CF-7): the fields the card shows, and its image's bytes
 * for the function to store. The reader (`Reader`) does every network read
 * through the guarded fetch; this file only decides what to read and what to
 * keep.
 *
 * - A plain site shows its domain (what the page calls itself can claim to be
 *   anyone), its title, description and image; nothing when the page fails,
 *   isn't HTML, has no title or only asks to sign in.
 * - Figma, Loom, YouTube, GitHub and Google Docs read their own oEmbed
 *   endpoint first (YouTube and Loom never read the page: its title is in
 *   oEmbed), and keep a card from the link alone (site, kind, a name) when the
 *   file is private.
 */

import { decodePage, httpUrl, type ImageType, looksLikeSignIn, type OEmbed, type PageMeta, parseOEmbed, parsePage } from "./parse.ts";
import { matchProvider, type Provider, type ProviderMatch } from "./providers.ts";

export type LinkPreview = {
  /** The link the card opens. */
  url: string;
  site: string;
  title: string;
  description?: string;
  provider?: Provider;
  kind?: string;
  /** The player to load on click (YouTube, Loom). */
  embed?: string;
  /** Seconds, for video. */
  duration?: number;
};

export type PageAnswer = { status: number; url: URL; contentType: string | null; bytes: Uint8Array };
export type StoredImage = { bytes: Uint8Array; type: ImageType };

export interface Reader {
  page(url: URL): Promise<PageAnswer>;
  json(url: URL): Promise<unknown>;
  image(url: URL): Promise<StoredImage | null>;
}

const HTML_TYPE = /^(text\/html|application\/xhtml\+xml)\b/i;

async function oembedOf(reader: Reader, endpoint: string | undefined): Promise<OEmbed> {
  if (!endpoint) return {};
  try {
    return parseOEmbed(await reader.json(new URL(endpoint)));
  } catch {
    return {};
  }
}

/** The page's tags, or null when it failed, isn't HTML or only asks to sign in. */
async function pageOf(reader: Reader, url: URL): Promise<PageMeta | null> {
  let answer: PageAnswer;
  try {
    answer = await reader.page(url);
  } catch {
    return null;
  }
  if (answer.status < 200 || answer.status >= 300) return null;
  if (!HTML_TYPE.test(answer.contentType ?? "")) return null;
  const meta = parsePage(decodePage(answer.bytes, answer.contentType), answer.url);
  return looksLikeSignIn(meta, answer.url) ? null : meta;
}

function domainOf(url: URL): string {
  return url.hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
}

/** What the page itself says: read unless video's oEmbed already named it. */
async function pageMeta(
  target: URL,
  reader: Reader,
  match: ProviderMatch | null,
  oembed: OEmbed,
): Promise<PageMeta | null> {
  if (isVideo(match) && oembed.title) return null;
  const meta = await pageOf(reader, target);
  // A plain page that names its own oEmbed and gives no title itself.
  if (!meta || meta.title || match || !meta.oembed) return meta;
  const found = await oembedOf(reader, meta.oembed);
  return { ...meta, title: found.title, image: meta.image ?? found.thumbnail };
}

function isVideo(match: ProviderMatch | null): boolean {
  return match?.provider === "youtube" || match?.provider === "loom";
}

/** The card's fields; null when there is nothing worth showing. */
function compose(target: URL, match: ProviderMatch | null, oembed: OEmbed, meta: PageMeta | null): LinkPreview | null {
  const title = oembed.title ?? meta?.title ?? match?.fallbackTitle;
  if (!title || (!match && !meta)) return null;
  const description = isVideo(match) ? oembed.author : meta?.description;
  const preview: LinkPreview = {
    url: target.href,
    site: match?.site ?? domainOf(target),
    title,
    description,
    provider: match?.provider,
    kind: match?.kind,
    embed: match?.embed,
    duration: oembed.duration,
  };
  return Object.fromEntries(Object.entries(preview).filter(([, v]) => v !== undefined)) as LinkPreview;
}

async function imageOf(reader: Reader, raw: string | undefined): Promise<StoredImage | null> {
  const url = httpUrl(raw);
  if (!url) return null;
  return await reader.image(new URL(url)).catch(() => null);
}

export async function readPreview(
  target: URL,
  reader: Reader,
): Promise<{ preview: LinkPreview | null; image: StoredImage | null }> {
  const match = matchProvider(target);
  const oembed = await oembedOf(reader, match?.oembed);
  const meta = await pageMeta(target, reader, match, oembed);
  const preview = compose(target, match, oembed, meta);
  if (!preview) return { preview: null, image: null };
  return { preview, image: await imageOf(reader, oembed.thumbnail ?? meta?.image) };
}

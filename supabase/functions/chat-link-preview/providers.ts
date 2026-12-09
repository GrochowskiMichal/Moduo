/**
 * The sites that get a richer card (CF-7, call 13): Figma, Loom, YouTube,
 * GitHub and Google Docs. Each is known by its host and path alone, so a
 * private file still gets its site, its kind and a name from the link when the
 * page itself only asks to sign in.
 *
 * Video plays in place only for YouTube (the no-cookie host) and Loom: the
 * player URL is built here from an id this file parsed and checked, never
 * taken from a page or an oEmbed answer. oEmbed endpoints are fixed per site.
 */

export type Provider = "youtube" | "loom" | "figma" | "github" | "google";

export type ProviderMatch = {
  provider: Provider;
  /** The site's name on the card. */
  site: string;
  /** "Pull request #42", "Document", "Design". */
  kind?: string;
  /** A name for the card when the page can't be read. */
  fallbackTitle?: string;
  /** The player, for video. */
  embed?: string;
  /** The site's own oEmbed endpoint for this link. */
  oembed?: string;
};

const YOUTUBE_ID = /^[\w-]{11}$/;
const LOOM_ID = /^[0-9a-f]{32}$/;
const FIGMA_KINDS: Record<string, string> = {
  file: "Design",
  design: "Design",
  proto: "Prototype",
  board: "FigJam board",
  slides: "Slides",
  deck: "Slides",
};
const GOOGLE_KINDS: Record<string, { site: string; kind: string; title: string }> = {
  document: { site: "Google Docs", kind: "Document", title: "Google Doc" },
  spreadsheets: { site: "Google Sheets", kind: "Spreadsheet", title: "Google Sheet" },
  presentation: { site: "Google Slides", kind: "Presentation", title: "Google Slides" },
  forms: { site: "Google Forms", kind: "Form", title: "Google Form" },
};

function hostIs(host: string, ...names: string[]): boolean {
  return names.some((n) => host === n || host === `www.${n}`);
}

/** "Northwind-hero-v3" → "Northwind hero v3". */
function titleFromSlug(slug: string | undefined): string | undefined {
  if (!slug) return undefined;
  let text: string;
  try {
    text = decodeURIComponent(slug);
  } catch {
    text = slug;
  }
  text = text.replace(/[-_+]+/g, " ").replace(/\s+/g, " ").trim();
  return text ? text.slice(0, 120) : undefined;
}

function youtube(url: URL, host: string): ProviderMatch | null {
  let id: string | null = null;
  if (host === "youtu.be") {
    id = url.pathname.split("/")[1] ?? null;
  } else if (hostIs(host, "youtube.com") || host === "m.youtube.com" || host === "music.youtube.com") {
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "watch") id = url.searchParams.get("v");
    else if (["shorts", "live", "embed", "v"].includes(parts[0] ?? "")) id = parts[1] ?? null;
    else return null;
  } else {
    return null;
  }
  const match: ProviderMatch = { provider: "youtube", site: "YouTube" };
  if (id && YOUTUBE_ID.test(id)) {
    match.embed = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`;
    match.oembed = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${id}`,
    )}`;
  }
  return match;
}

function loom(url: URL, host: string): ProviderMatch | null {
  if (!hostIs(host, "loom.com")) return null;
  const [kind, id] = url.pathname.split("/").filter(Boolean);
  if ((kind !== "share" && kind !== "embed") || !id) return null;
  const match: ProviderMatch = { provider: "loom", site: "Loom" };
  if (LOOM_ID.test(id)) {
    match.embed = `https://www.loom.com/embed/${id}?autoplay=1`;
    match.oembed = `https://www.loom.com/v1/oembed?url=${encodeURIComponent(`https://www.loom.com/share/${id}`)}`;
  }
  return match;
}

function figma(url: URL, host: string): ProviderMatch | null {
  if (!hostIs(host, "figma.com")) return null;
  const [kind, key, slug] = url.pathname.split("/").filter(Boolean);
  if (!kind || !(kind in FIGMA_KINDS) || !key || !/^[\w-]{6,64}$/.test(key)) return null;
  // The file's link without its node or query: what Figma's oEmbed knows.
  const clean = `https://www.figma.com/${kind}/${key}${slug ? `/${encodeURIComponent(decodeSafe(slug))}` : ""}`;
  const title = titleFromSlug(slug);
  return {
    provider: "figma",
    site: "Figma",
    kind: FIGMA_KINDS[kind],
    ...(title ? { fallbackTitle: title } : {}),
    oembed: `https://www.figma.com/api/oembed?url=${encodeURIComponent(clean)}`,
  };
}

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** GitHub's own pages that aren't a repository. */
const GITHUB_RESERVED = new Set([
  "settings", "notifications", "explore", "marketplace", "pulls", "issues", "orgs", "login", "logout",
  "sponsors", "topics", "trending", "features", "pricing", "about", "search", "new", "organizations",
]);

/** A numbered GitHub page's kind ("Issue #7"); the rest by section. */
const GITHUB_NUMBERED: Record<string, string> = { issues: "Issue", pull: "Pull request", discussions: "Discussion" };
const GITHUB_SECTIONS: Record<string, string> = { commit: "Commit", releases: "Release" };

function githubKind(section: string | undefined, number: string | undefined): string {
  const numbered = section ? GITHUB_NUMBERED[section] : undefined;
  if (numbered && number && /^\d+$/.test(number)) return `${numbered} #${number}`;
  return (section && GITHUB_SECTIONS[section]) || "Repository";
}

function github(url: URL, host: string): ProviderMatch | null {
  if (!hostIs(host, "github.com")) return null;
  const [owner, repo, section, number] = url.pathname.split("/").filter(Boolean);
  if (!owner || !repo || GITHUB_RESERVED.has(owner.toLowerCase())) return null;
  if (!/^[\w.-]{1,100}$/.test(owner) || !/^[\w.-]{1,100}$/.test(repo)) return null;
  return { provider: "github", site: "GitHub", kind: githubKind(section, number), fallbackTitle: `${owner}/${repo}` };
}

function google(url: URL, host: string): ProviderMatch | null {
  if (host === "docs.google.com") {
    const [kind, d] = url.pathname.split("/").filter(Boolean);
    const known = kind ? GOOGLE_KINDS[kind] : undefined;
    if (!known || d !== "d") return null;
    return { provider: "google", site: known.site, kind: known.kind, fallbackTitle: known.title };
  }
  if (host === "drive.google.com") {
    const [file, d] = url.pathname.split("/").filter(Boolean);
    if (file !== "file" || d !== "d") return null;
    return { provider: "google", site: "Google Drive", kind: "File", fallbackTitle: "Google Drive file" };
  }
  return null;
}

/** The richer card's site, or null for a plain one. */
export function matchProvider(url: URL): ProviderMatch | null {
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  return youtube(url, host) ?? loom(url, host) ?? figma(url, host) ?? github(url, host) ?? google(url, host);
}

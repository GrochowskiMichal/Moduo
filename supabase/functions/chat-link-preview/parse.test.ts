// The link-preview parsers (CF-7), on fixture pages: Open Graph first, then
// Twitter, then the page's own <title> and description; entity escapes
// decoded, text capped, images resolved and http(s) only; oEmbed answers read
// for their text and thumbnail and never their html; sign-in walls spotted;
// images sniffed by their bytes; the providers that get richer cards.

import { describe, expect, it } from "@rstest/core";

import {
  FIGMA_OEMBED,
  GITHUB_PR_PAGE,
  HOSTILE_PAGE,
  LATIN1_PAGE_BYTES,
  LOOM_OEMBED,
  OEMBED_DISCOVERY_PAGE,
  OG_PAGE,
  PNG_BYTES,
  SIGN_IN_PAGE,
  SVG_BYTES,
  TITLE_ONLY_PAGE,
  TWITTER_PAGE,
  YOUTUBE_OEMBED,
} from "./fixtures.ts";
import { decodeEntities, decodePage, looksLikeSignIn, parseOEmbed, parsePage, sniffImage } from "./parse.ts";
import { matchProvider } from "./providers.ts";

const BASE = new URL("https://acmecorp.com/brand");

describe("parsePage", () => {
  it("reads Open Graph tags in any attribute order, skipping comments and scripts", () => {
    expect(parsePage(OG_PAGE, BASE)).toEqual({
      title: "Acme Corp brand guidelines",
      description: "Logo, colour & type rules for partners – and agencies.",
      siteName: "Acme Corp",
      image: "https://acmecorp.com/img/brand-card.png",
    });
  });

  it("falls back to Twitter tags and the plain description", () => {
    expect(parsePage(TWITTER_PAGE, BASE)).toEqual({
      title: "Release notes — v2.4",
      description: "What changed in 2.4.",
      image: "https://cdn.example.net/card.jpg",
    });
  });

  it("falls back to <title>, with its whitespace collapsed", () => {
    expect(parsePage(TITLE_ONLY_PAGE, BASE)).toEqual({ title: "Plain page" });
  });

  it("finds a page's oEmbed endpoint", () => {
    expect(parsePage(OEMBED_DISCOVERY_PAGE, BASE).oembed).toBe(
      "https://media.example/oembed?url=https%3A%2F%2Fmedia.example%2Fv%2F1",
    );
  });

  it("reads a page of unclosed tags in linear time", () => {
    const started = performance.now();
    parsePage("<meta ".repeat(87_000), BASE);
    parsePage("<title>".repeat(70_000), BASE);
    parsePage(`<meta content="${"x".repeat(400_000)}`, BASE);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("caps long text, drops a non-http image and keeps markup as plain text", () => {
    const meta = parsePage(HOSTILE_PAGE, BASE);
    expect(meta.title?.length).toBeLessThanOrEqual(200);
    expect(meta.title?.endsWith("…")).toBe(true);
    expect(meta.image).toBeUndefined();
    expect(meta.description).toBe("<b>bold</b> <script>");
  });

  it("reads a GitHub pull request's head", () => {
    expect(parsePage(GITHUB_PR_PAGE, new URL("https://github.com/acme/site/pull/42"))).toMatchObject({
      title: "Fix the hero spacing by sofia · Pull Request #42 · acme/site",
      description: "Tightens the hero's top padding on wide screens.",
      image: "https://opengraph.githubassets.com/abc/acme/site/pull/42",
    });
  });
});

describe("decodePage", () => {
  it("uses the charset the header names", () => {
    expect(parsePage(decodePage(LATIN1_PAGE_BYTES, "text/html; charset=ISO-8859-1"), BASE).title).toBe(
      "Café Zürich",
    );
  });
  it("falls back to UTF-8 for an unknown charset", () => {
    expect(decodePage(new TextEncoder().encode("ok"), "text/html; charset=nonsense")).toBe("ok");
  });
});

describe("decodeEntities", () => {
  it("decodes named, decimal and hex escapes and leaves unknown ones", () => {
    expect(decodeEntities("a &amp; b &#39;c&#x27; &hellip; &nope;")).toBe("a & b 'c' … &nope;");
  });
  it("ignores code points out of range", () => {
    expect(decodeEntities("&#x110000;&#0;")).toBe("&#x110000;&#0;");
  });
});

describe("parseOEmbed", () => {
  it("reads the title, author, thumbnail and duration, never the html", () => {
    expect(parseOEmbed(YOUTUBE_OEMBED)).toEqual({
      title: "How we plan a launch",
      author: "Acme Studio",
      thumbnail: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
    });
    expect(parseOEmbed(LOOM_OEMBED)).toMatchObject({ title: "New nav walkthrough", duration: 161 });
    expect(JSON.stringify(parseOEmbed(LOOM_OEMBED))).not.toContain("iframe");
  });
  it("answers nothing for a non-object or a bad thumbnail", () => {
    expect(parseOEmbed("nope")).toEqual({});
    expect(parseOEmbed({ title: 7, thumbnail_url: "javascript:x" })).toEqual({});
  });
});

describe("looksLikeSignIn", () => {
  it("spots a sign-in wall by its title or by landing on an accounts host", () => {
    expect(looksLikeSignIn(parsePage(SIGN_IN_PAGE, BASE), new URL("https://docs.google.com/x"))).toBe(true);
    expect(looksLikeSignIn({ title: "Doc" }, new URL("https://accounts.google.com/v3/signin/identifier"))).toBe(
      true,
    );
    expect(looksLikeSignIn({ title: "Log in to Figma" }, new URL("https://www.figma.com/login"))).toBe(true);
    expect(looksLikeSignIn(parsePage(OG_PAGE, BASE), BASE)).toBe(false);
  });
});

describe("sniffImage", () => {
  it("knows PNG, JPEG, GIF and WebP by their bytes", () => {
    expect(sniffImage(PNG_BYTES)).toBe("image/png");
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe("image/jpeg");
    expect(sniffImage(new TextEncoder().encode("GIF89a......"))).toBe("image/gif");
    expect(sniffImage(new TextEncoder().encode("RIFF\x00\x00\x00\x00WEBPVP8 "))).toBe("image/webp");
  });
  it("refuses SVG and anything else", () => {
    expect(sniffImage(SVG_BYTES)).toBeNull();
    expect(sniffImage(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe("matchProvider", () => {
  it("YouTube: watch, short and shorts links play in place, without cookies", () => {
    for (const raw of [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5",
      "https://youtu.be/dQw4w9WgXcQ",
      "https://m.youtube.com/shorts/dQw4w9WgXcQ",
    ]) {
      expect(matchProvider(new URL(raw))).toMatchObject({
        provider: "youtube",
        site: "YouTube",
        embed: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1",
        oembed:
          "https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ",
      });
    }
    expect(matchProvider(new URL("https://www.youtube.com/watch?v=bad"))).toMatchObject({ provider: "youtube" });
    expect(matchProvider(new URL("https://www.youtube.com/watch?v=bad"))?.embed).toBeUndefined();
  });

  it("Loom: a share link plays in place", () => {
    expect(matchProvider(new URL("https://www.loom.com/share/0123456789abcdef0123456789abcdef?sid=1"))).toEqual({
      provider: "loom",
      site: "Loom",
      embed: "https://www.loom.com/embed/0123456789abcdef0123456789abcdef?autoplay=1",
      oembed:
        "https://www.loom.com/v1/oembed?url=https%3A%2F%2Fwww.loom.com%2Fshare%2F0123456789abcdef0123456789abcdef",
    });
  });

  it("Figma: a design names itself from the link when the file is private", () => {
    expect(matchProvider(new URL("https://www.figma.com/design/AbC123xyz/Northwind-hero-v3?node-id=1-2"))).toEqual({
      provider: "figma",
      site: "Figma",
      kind: "Design",
      fallbackTitle: "Northwind hero v3",
      oembed:
        "https://www.figma.com/api/oembed?url=https%3A%2F%2Fwww.figma.com%2Fdesign%2FAbC123xyz%2FNorthwind-hero-v3",
    });
    expect(matchProvider(new URL("https://www.figma.com/board/AbC123xyz/Retro"))).toMatchObject({ kind: "FigJam board" });
  });

  it("GitHub: a repository, an issue and a pull request", () => {
    expect(matchProvider(new URL("https://github.com/acme/site"))).toMatchObject({
      provider: "github",
      kind: "Repository",
      fallbackTitle: "acme/site",
    });
    expect(matchProvider(new URL("https://github.com/acme/site/issues/7"))).toMatchObject({
      kind: "Issue #7",
      fallbackTitle: "acme/site",
    });
    expect(matchProvider(new URL("https://github.com/acme/site/pull/42/files"))).toMatchObject({
      kind: "Pull request #42",
    });
    expect(matchProvider(new URL("https://github.com/settings"))).toBeNull();
  });

  it("Google: Docs, Sheets, Slides, Forms and Drive files", () => {
    expect(matchProvider(new URL("https://docs.google.com/document/d/1AbC/edit"))).toEqual({
      provider: "google",
      site: "Google Docs",
      kind: "Document",
      fallbackTitle: "Google Doc",
    });
    expect(matchProvider(new URL("https://docs.google.com/spreadsheets/d/1AbC/edit#gid=0"))).toMatchObject({
      site: "Google Sheets",
    });
    expect(matchProvider(new URL("https://docs.google.com/presentation/d/1AbC"))).toMatchObject({
      site: "Google Slides",
    });
    expect(matchProvider(new URL("https://drive.google.com/file/d/1AbC/view"))).toMatchObject({
      site: "Google Drive",
    });
  });

  it("anything else is a plain site", () => {
    expect(matchProvider(new URL("https://acmecorp.com/brand"))).toBeNull();
    expect(matchProvider(new URL("https://notyoutube.com/watch?v=dQw4w9WgXcQ"))).toBeNull();
  });
});

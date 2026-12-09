// Building one preview from a page (CF-7): a plain site shows its domain,
// title, description and image; the five richer sites use their own oEmbed
// endpoint first and keep a card (site, kind, a name from the link) when the
// page only asks to sign in; a failed or empty page shows nothing.

import { describe, expect, it } from "@rstest/core";

import {
  FIGMA_OEMBED,
  GITHUB_PR_PAGE,
  LOOM_OEMBED,
  OEMBED_DISCOVERY_PAGE,
  OG_PAGE,
  PNG_BYTES,
  SIGN_IN_PAGE,
  YOUTUBE_OEMBED,
} from "./fixtures.ts";
import { type Reader, readPreview } from "./preview.ts";

type Page = { status?: number; html?: string; type?: string; finalUrl?: string };

function reader(pages: Record<string, Page>, json: Record<string, unknown> = {}, images: string[] = []) {
  const asked: string[] = [];
  const r: Reader = {
    async page(url) {
      asked.push(`page ${url.href}`);
      const p = pages[url.href];
      if (!p) throw new Error("fetch_failed");
      return {
        status: p.status ?? 200,
        url: new URL(p.finalUrl ?? url.href),
        contentType: p.type ?? "text/html; charset=utf-8",
        bytes: new TextEncoder().encode(p.html ?? ""),
      };
    },
    async json(url) {
      asked.push(`json ${url.href}`);
      if (!(url.href in json)) throw new Error("fetch_failed");
      return json[url.href];
    },
    async image(url) {
      asked.push(`image ${url.href}`);
      return images.includes(url.href) ? { bytes: PNG_BYTES, type: "image/png" } : null;
    },
  };
  return { r, asked };
}

describe("readPreview", () => {
  it("a plain site: its domain (not the name it gives itself), title, description and image", async () => {
    const { r } = reader({ "https://acmecorp.com/brand": { html: OG_PAGE } }, {}, [
      "https://acmecorp.com/img/brand-card.png",
    ]);
    const out = await readPreview(new URL("https://acmecorp.com/brand"), r);
    expect(out.preview).toEqual({
      url: "https://acmecorp.com/brand",
      site: "acmecorp.com",
      title: "Acme Corp brand guidelines",
      description: "Logo, colour & type rules for partners – and agencies.",
    });
    expect(out.image?.type).toBe("image/png");
  });

  it("drops www. from the domain and keeps the card when the image fails", async () => {
    const { r } = reader({ "https://www.acmecorp.com/": { html: OG_PAGE } });
    const out = await readPreview(new URL("https://www.acmecorp.com/"), r);
    expect(out.preview?.site).toBe("acmecorp.com");
    expect(out.image).toBeNull();
  });

  it("reads a page's own oEmbed when it has no title", async () => {
    const { r } = reader(
      { "https://media.example/v/1": { html: OEMBED_DISCOVERY_PAGE } },
      { "https://media.example/oembed?url=https%3A%2F%2Fmedia.example%2Fv%2F1": { title: "Clip one" } },
    );
    expect((await readPreview(new URL("https://media.example/v/1"), r)).preview?.title).toBe("Clip one");
  });

  it.each([
    ["an error answer", { status: 500, html: OG_PAGE }],
    ["not HTML", { type: "application/pdf", html: "%PDF" }],
    ["no title at all", { html: "<html><head></head></html>" }],
    ["a sign-in wall", { html: SIGN_IN_PAGE }],
  ])("a plain site with %s shows nothing", async (_label, page) => {
    const { r } = reader({ "https://acmecorp.com/x": page });
    expect((await readPreview(new URL("https://acmecorp.com/x"), r)).preview).toBeNull();
  });

  it("a plain site that can't be reached shows nothing", async () => {
    const { r } = reader({});
    expect((await readPreview(new URL("https://down.example/"), r)).preview).toBeNull();
  });

  it("YouTube: oEmbed only (no page read), the no-cookie player, the thumbnail", async () => {
    const watch = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
    const { r, asked } = reader(
      {},
      { [`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`]: YOUTUBE_OEMBED },
      ["https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"],
    );
    const out = await readPreview(new URL(`${watch}&t=4`), r);
    expect(out.preview).toEqual({
      url: `${watch}&t=4`,
      site: "YouTube",
      title: "How we plan a launch",
      description: "Acme Studio",
      provider: "youtube",
      embed: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1",
    });
    expect(asked.some((a) => a.startsWith("page"))).toBe(false);
    expect(out.image).not.toBeNull();
  });

  it("Loom: title, duration and the player", async () => {
    const id = "0123456789abcdef0123456789abcdef";
    const { r } = reader(
      {},
      {
        [`https://www.loom.com/v1/oembed?url=${encodeURIComponent(`https://www.loom.com/share/${id}`)}`]:
          LOOM_OEMBED,
      },
    );
    const out = await readPreview(new URL(`https://www.loom.com/share/${id}`), r);
    expect(out.preview).toMatchObject({
      site: "Loom",
      provider: "loom",
      title: "New nav walkthrough",
      duration: 161,
      embed: `https://www.loom.com/embed/${id}?autoplay=1`,
    });
  });

  it("Figma: the oEmbed title and thumbnail for a public file", async () => {
    const link = "https://www.figma.com/design/AbC123xyz/Northwind-hero-v3";
    const { r } = reader(
      {},
      { [`https://www.figma.com/api/oembed?url=${encodeURIComponent(link)}`]: FIGMA_OEMBED },
      ["https://s3-alpha.figma.com/thumbnails/abc.png"],
    );
    const out = await readPreview(new URL(`${link}?node-id=1-2`), r);
    expect(out.preview).toMatchObject({ site: "Figma", kind: "Design", title: "Northwind hero v3", provider: "figma" });
    expect(out.image).not.toBeNull();
  });

  it("Figma, private: still a card, named from the link, with no image", async () => {
    const link = "https://www.figma.com/design/AbC123xyz/Q4-Roadmap";
    const { r } = reader({ [link]: { html: SIGN_IN_PAGE, finalUrl: "https://www.figma.com/login" } });
    const out = await readPreview(new URL(link), r);
    expect(out.preview).toEqual({ url: link, site: "Figma", kind: "Design", title: "Q4 Roadmap", provider: "figma" });
    expect(out.image).toBeNull();
  });

  it("Google Docs, private (it redirects to sign in): a card with the kind, not the sign-in page", async () => {
    const link = "https://docs.google.com/document/d/1AbC/edit";
    const { r } = reader({
      [link]: { html: SIGN_IN_PAGE, finalUrl: "https://accounts.google.com/v3/signin/identifier" },
    });
    expect((await readPreview(new URL(link), r)).preview).toEqual({
      url: link,
      site: "Google Docs",
      kind: "Document",
      title: "Google Doc",
      provider: "google",
    });
  });

  it("GitHub: the page's title, description and card image, with the kind", async () => {
    const link = "https://github.com/acme/site/pull/42";
    const { r } = reader({ [link]: { html: GITHUB_PR_PAGE } }, {}, [
      "https://opengraph.githubassets.com/abc/acme/site/pull/42",
    ]);
    const out = await readPreview(new URL(link), r);
    expect(out.preview).toMatchObject({
      site: "GitHub",
      kind: "Pull request #42",
      provider: "github",
      title: "Fix the hero spacing by sofia · Pull Request #42 · acme/site",
    });
    expect(out.image).not.toBeNull();
  });

  it("GitHub, private (404): the repository's name from the link", async () => {
    const link = "https://github.com/acme/secret/issues/3";
    const { r } = reader({ [link]: { status: 404, html: "Not Found" } });
    expect((await readPreview(new URL(link), r)).preview).toMatchObject({
      site: "GitHub",
      kind: "Issue #3",
      title: "acme/secret",
    });
  });
});

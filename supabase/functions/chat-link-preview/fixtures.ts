// Pages and oEmbed answers for the link-preview tests: shaped like what the
// sites send (head tags, entity escapes, odd attribute order), with made-up
// content.

/** A generic page with Open Graph tags. */
export const OG_PAGE = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<title>Ignored when og:title exists</title>
<!-- <meta property="og:title" content="A comment, not a tag"> -->
<meta property="og:site_name" content="Acme Corp">
<meta content="Acme Corp brand guidelines" property="og:title" />
<meta property="og:description" content="Logo, colour &amp; type rules for partners &#8211; and agencies.">
<meta property='og:image' content='/img/brand-card.png'>
<script>var s = '<meta property="og:title" content="From a script">';</script>
</head><body><h1>Brand</h1></body></html>`;

/** Twitter tags only, a relative image and a plain description. */
export const TWITTER_PAGE = `<html><head>
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="Release notes &mdash; v2.4">
<meta name="twitter:image:src" content="https://cdn.example.net/card.jpg">
<meta name="description" content="What changed in 2.4.">
</head></html>`;

/** Only a <title>. */
export const TITLE_ONLY_PAGE = `<html><head><title>
  Plain   page
</title></head><body>Hello</body></html>`;

/** A page that points at its oEmbed endpoint and has no title of its own. */
export const OEMBED_DISCOVERY_PAGE = `<html><head>
<link rel="alternate" type="application/json+oembed" href="https://media.example/oembed?url=https%3A%2F%2Fmedia.example%2Fv%2F1" title="x">
</head></html>`;

/** A sign-in wall (a private Google Doc or GitHub repo answers like this). */
export const SIGN_IN_PAGE = `<html><head>
<meta property="og:title" content="Sign in - Google Accounts">
<meta property="og:image" content="https://ssl.gstatic.com/accounts/logo.png">
</head></html>`;

/** A GitHub pull request's head. */
export const GITHUB_PR_PAGE = `<!DOCTYPE html><html><head>
<meta property="og:image" content="https://opengraph.githubassets.com/abc/acme/site/pull/42" />
<meta property="og:site_name" content="GitHub" />
<meta property="og:type" content="object" />
<meta property="og:title" content="Fix the hero spacing by sofia · Pull Request #42 · acme/site" />
<meta property="og:url" content="https://github.com/acme/site/pull/42" />
<meta property="og:description" content="Tightens the hero&#39;s top padding on wide screens." />
</head></html>`;

/** An image with a javascript: URL and a title far too long. */
export const HOSTILE_PAGE = `<html><head>
<meta property="og:title" content="${"Very long title ".repeat(40)}">
<meta property="og:image" content="javascript:alert(1)">
<meta property="og:description" content="<b>bold</b> &lt;script&gt;">
</head></html>`;

/** Latin-1 bytes for "Café Zürich" in a <title>, declared in the header. */
export const LATIN1_PAGE_BYTES = new Uint8Array([
  ...new TextEncoder().encode("<html><head><title>Caf"),
  0xe9,
  ...new TextEncoder().encode(" Z"),
  0xfc,
  ...new TextEncoder().encode("rich</title></head></html>"),
]);

export const YOUTUBE_OEMBED = {
  type: "video",
  title: "How we plan a launch",
  author_name: "Acme Studio",
  provider_name: "YouTube",
  thumbnail_url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
  thumbnail_width: 480,
  thumbnail_height: 360,
  html: '<iframe src="https://evil.example/embed"></iframe>',
};

export const LOOM_OEMBED = {
  type: "video",
  title: "New nav walkthrough",
  provider_name: "Loom",
  thumbnail_url: "https://cdn.loom.com/sessions/thumbnails/0123456789abcdef0123456789abcdef-with-play.gif",
  duration: 161.4,
  html: "<iframe></iframe>",
};

export const FIGMA_OEMBED = {
  type: "rich",
  title: "Northwind hero v3",
  provider_name: "Figma",
  thumbnail_url: "https://s3-alpha.figma.com/thumbnails/abc.png",
};

/** 1×1 PNG. */
export const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00,
  0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00,
  0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

/** An SVG: never stored or shown (it can carry script). */
export const SVG_BYTES = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>');

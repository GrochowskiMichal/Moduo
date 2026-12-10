// Mail v4 audit W2: the original under a reply and a forward.

import { describe, expect, it } from "@rstest/core";

import type { MailMessage } from "@/lib/runtime.types.mail-engine";

import { bodyFragment, FORWARD_LINE, forwardQuote, replyQuote, splitQuote } from "./quote";

const msg = (p: Partial<MailMessage> = {}): MailMessage =>
  ({
    id: "m1",
    messageId: "<m1@x>",
    from: { name: "Ana Ruiz", email: "ana@fjordline.example" },
    to: [{ name: "Maciej", email: "maciej@northwind.studio" }],
    cc: [{ name: "", email: "tomasz@fjordline.example" }],
    dateMs: new Date(2026, 11, 1, 9, 0).getTime(),
    subject: "Spring campaign",
    snippet: "Hero photos",
    unread: false,
    bodyState: "loaded",
    html: "<html><head><style>p{color:red}</style></head><body><p>Hero photos <b>attached</b></p><script>alert(1)</script></body></html>",
    text: "Hero photos attached\nSee you",
    quoteOffset: null,
    trackerCount: 0,
    attachments: [],
    listUnsubscribe: null,
    hasInvite: false,
    ...p,
  }) as MailMessage;

describe("the quoted original (W2)", () => {
  it("a reply quotes the original under On … wrote:", () => {
    const q = replyQuote(msg());
    expect(q.kind).toBe("reply");
    expect(q.html).toContain("wrote:</div><blockquote><p>Hero photos <b>attached</b></p>");
    expect(q.html).toContain("Ana Ruiz &lt;ana@fjordline.example&gt; wrote:");
    // The original's scripts and styles stay out.
    expect(q.html).not.toContain("<script");
    expect(q.html).not.toContain("color:red");
    expect(q.text).toMatch(
      /^On .+, Ana Ruiz <ana@fjordline\.example> wrote:\n> Hero photos attached\n> See you$/,
    );
  });

  it("a forward carries the standard block with From, Date, Subject and To, then the original", () => {
    const q = forwardQuote(msg(), "Spring campaign");
    expect(q.kind).toBe("forward");
    expect(
      q.text.startsWith(`${FORWARD_LINE}\nFrom: Ana Ruiz <ana@fjordline.example>\nDate: `),
    ).toBe(true);
    expect(q.text).toContain("Subject: Spring campaign\nTo: Maciej <maciej@northwind.studio>");
    expect(q.text).toContain("Cc: tomasz@fjordline.example");
    expect(q.text.endsWith("Hero photos attached\nSee you")).toBe(true);
    expect(q.html).toContain("<p>Hero photos <b>attached</b></p>");
  });

  it("a body not downloaded yet quotes its preview, escaped", () => {
    const q = replyQuote(msg({ html: null, text: null, snippet: "1 < 2" }));
    expect(q.html).toContain("<blockquote>1 &lt; 2</blockquote>");
    expect(q.text.endsWith("> 1 < 2")).toBe(true);
  });

  it("a saved draft's HTML splits back into the body and the quote", () => {
    const q = replyQuote(msg());
    const saved = `<p>Thanks</p><div data-moduo-signature=""><p>Me</p></div><!--/sig-->${q.html}`;
    const { body, quote } = splitQuote(saved);
    expect(body).toBe('<p>Thanks</p><div data-moduo-signature=""><p>Me</p></div><!--/sig-->');
    expect(quote?.kind).toBe("reply");
    expect(quote?.html).toBe(q.html);
    expect(quote?.text).toContain("Hero photos attached");
    expect(splitQuote("<p>Hi</p>")).toEqual({ body: "<p>Hi</p>", quote: null });
  });

  it("the body fragment drops what acts on the page", () => {
    expect(bodyFragment('<p>a</p><iframe src="x"></iframe><form><input></form>')).toBe("<p>a</p>");
  });
});

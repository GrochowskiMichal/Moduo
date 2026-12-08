// Mail v4 audit fixes in what r / a / f open with: who a reply goes to (W5), one Re: or
// Fwd: (W19), and the original riding along as a quote or the forwarded block (W2).

import { describe, expect, it } from "@rstest/core";

import type { MailAccount, MailMessage, MailThread } from "@/lib/runtime.types.mail-engine";

import { FILES_LEFT_OUT } from "../compose/quote";
import { composeSpec } from "./compose-spec";

const ME = "maciej@northwind.studio";
const ALIAS = "hello@northwind.studio";
const account = { id: "acc", address: ME, displayName: "Maciej" } as MailAccount;

const m = (id: string, from: string, to: string[], cc: string[] = [], p = {}): MailMessage =>
  ({
    id,
    messageId: `<${id}@x>`,
    from: { name: from.split("@")[0]!, email: from },
    to: to.map((email) => ({ name: "", email })),
    cc: cc.map((email) => ({ name: "", email })),
    dateMs: 1,
    subject: "Re: Spring",
    snippet: "",
    html: null,
    text: `body of ${id}`,
    attachments: [],
    ...p,
  }) as unknown as MailMessage;

const thread = (messages: MailMessage[], subject = "Re: Spring"): MailThread =>
  ({ row: { threadId: "t1", accountId: "acc", subject }, messages }) as unknown as MailThread;

describe("who a reply goes to (W5)", () => {
  const t = thread([
    m("1", "ana@x.test", [ME], ["tomasz@x.test", ALIAS]),
    m("2", ME, ["ana@x.test"], ["tomasz@x.test"]),
  ]);

  it("r replies to the newest message that isn't yours", () => {
    expect(composeSpec("reply", t, account, undefined, { self: [ALIAS] }).to).toBe(
      "ana <ana@x.test>",
    );
  });

  it("reply all leaves out every address you own, aliases too", () => {
    const s = composeSpec("reply-all", t, account, undefined, { self: [ME, ALIAS] });
    expect(s.to).toBe("ana <ana@x.test>");
    expect(s.cc).toBe("tomasz@x.test");
  });

  it("with only your own messages, it goes to the people you wrote to", () => {
    const mine = thread([m("1", ME, ["ana@x.test"], ["bo@x.test"])]);
    expect(composeSpec("reply", mine, account).to).toBe("ana@x.test");
    expect(composeSpec("reply-all", mine, account).cc).toBe("bo@x.test");
  });

  it("threads on the newest message", () => {
    const s = composeSpec("reply", t, account, undefined, { self: [ALIAS] });
    expect(s.inReplyTo).toBe("<2@x>");
    expect(s.references).toEqual(["<2@x>"]);
  });
});

describe("one Re: or Fwd: (W19)", () => {
  it("strips the layer already there", () => {
    const t = thread([m("1", "ana@x.test", [ME])], "Fwd: Re: Spring");
    expect(composeSpec("reply", t, account).subject).toBe("Re: Spring");
    expect(composeSpec("forward", t, account).subject).toBe("Fwd: Spring");
  });
});

describe("the original rides along in v4 (W2)", () => {
  it("a reply quotes the message it answers; a forward carries the forwarded block", () => {
    const files = [
      { id: "a", filename: "a.pdf", mime: "application/pdf", size: 1, isInline: false },
    ];
    const t = thread([m("1", "ana@x.test", [ME], [], { attachments: files })]);
    const reply = composeSpec("reply", t, account, undefined, { quote: true });
    expect(reply.quote?.kind).toBe("reply");
    expect(reply.quote?.text).toContain("> body of 1");
    expect(reply.notice).toBeUndefined();
    const fwd = composeSpec("forward", t, account, undefined, { quote: true });
    expect(fwd.quote?.kind).toBe("forward");
    expect(fwd.quote?.text).toContain("---------- Forwarded message ----------");
    expect(fwd.quote?.text).toContain("body of 1");
    // Its files can't come along yet: the composer says so.
    expect(fwd.notice).toBe(FILES_LEFT_OUT);
    // Today's composer is unchanged.
    expect(composeSpec("reply", t, account).quote).toBeUndefined();
  });
});

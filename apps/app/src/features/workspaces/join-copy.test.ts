import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "@rstest/core";

import { article, JOIN_COPY } from "./join-copy";

/** Every string the invite path can show, with sample names in the slots. */
function everyString(): string[] {
  const out: string[] = [];
  for (const value of Object.values(JOIN_COPY)) {
    if (typeof value === "string") out.push(value);
    else out.push(value("Jamie Ross" as never), value(null as never));
  }
  return out;
}

describe("invite path copy (AO-7, AC23)", () => {
  it("has none of the banned words and no middle dot", () => {
    for (const text of everyString()) {
      expect([
        text,
        /\b(please|just|simply|successfully)\b/i.test(text) || text.includes("·"),
      ]).toEqual([text, false]);
    }
  });

  it("matches round-4's copy table for I1–I6", () => {
    const html = readFileSync(
      resolve(__dirname, "../../../../../.design/auth-onboarding/prototypes/round-4.html"),
      "utf8",
    );
    const table = html
      .slice(html.indexOf('id="copy"'))
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ");
    const fromTable = [
      `[workspace] / ${JOIN_COPY.invitedBy("[inviter]")}`,
      JOIN_COPY.signInTitle("[workspace]"),
      JOIN_COPY.signInDescription,
      JOIN_COPY.sentToNote,
      JOIN_COPY.joinTitle("[workspace]"),
      `You'll join as a [role], signed in as [address]${JOIN_COPY.joinAsTail}`,
      JOIN_COPY.join,
      JOIN_COPY.notNow,
      JOIN_COPY.otherAddressTitle,
      `${JOIN_COPY.otherAddressLead("[Inviter]")}[address]${JOIN_COPY.otherAddressMiddle}[address]${JOIN_COPY.otherAddressTail}`,
      JOIN_COPY.signInAs("[address]"),
      JOIN_COPY.toMyWorkspaces,
      JOIN_COPY.expiredTitle,
      JOIN_COPY.expiredDescription("[inviter]"),
      JOIN_COPY.usedTitle,
      JOIN_COPY.usedDescription("[workspace]"),
    ];
    for (const text of fromTable) {
      expect([text, table.includes(text)]).toEqual([text, true]);
    }
    // The table writes the role's article as "a"; the code picks it per role.
    expect(JOIN_COPY.joinAsLead("member")).toBe("You'll join as a member, signed in as ");
    // I5's and I6's button, and Join Moduo when the invite can't be read, come from the spec.
    expect(JOIN_COPY.signIn).toBe("Sign in to Moduo");
    expect(JOIN_COPY.signInTitle(JOIN_COPY.unknownWorkspace)).toBe("Join Moduo");
  });

  it("picks a or an by the role's first letter", () => {
    expect(article("member")).toBe("a");
    expect(article("admin")).toBe("an");
    expect(article("viewer")).toBe("a");
    expect(article("Editor")).toBe("an");
  });
});

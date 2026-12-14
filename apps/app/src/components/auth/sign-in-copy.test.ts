import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "@rstest/core";

import { OTP_SEND_FAILED_MESSAGE, OTP_TOO_MANY_MESSAGE, OTP_VALID_MINUTES } from "./otp-send-error";
import { type AuthNotice, noticeCopy, SIGN_IN_COPY } from "./sign-in-copy";

const NOTICES: AuthNotice[] = ["confirmed", "connecting", "link_expired", "signed_out", "deleted"];

function everyString(): string[] {
  const out: string[] = [];
  for (const value of Object.values(SIGN_IN_COPY)) {
    out.push(typeof value === "function" ? value("4:12") : value);
  }
  for (const notice of NOTICES) {
    const { title, description } = noticeCopy(notice);
    out.push(title, ...(description ? [description] : []));
  }
  return out;
}

describe("sign-in copy (AO-2 AC23)", () => {
  it("has none of the banned words and no middle dot", () => {
    for (const text of everyString()) {
      expect([
        text,
        /\b(please|just|simply|successfully)\b/i.test(text) || text.includes("·"),
      ]).toEqual([text, false]);
    }
  });

  it("matches round-4's copy table", () => {
    // The copy table lives in the prototype; every string here appears in it word for word.
    const html = readFileSync(
      resolve(__dirname, "../../../../../.design/auth-onboarding/prototypes/round-4.html"),
      "utf8",
    );
    const table = html
      .slice(html.indexOf('id="copy"'))
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ");
    const fromTable = [
      SIGN_IN_COPY.title,
      SIGN_IN_COPY.description,
      SIGN_IN_COPY.continue,
      SIGN_IN_COPY.emailMissing,
      SIGN_IN_COPY.emailInvalid,
      SIGN_IN_COPY.tooMany,
      SIGN_IN_COPY.sendFailed,
      SIGN_IN_COPY.tryAgain,
      SIGN_IN_COPY.notListedTitle,
      SIGN_IN_COPY.joinWaitlist,
      SIGN_IN_COPY.useAnotherEmail,
      SIGN_IN_COPY.invitedNote,
      SIGN_IN_COPY.onListTitle,
      SIGN_IN_COPY.dogLink,
      `${SIGN_IN_COPY.tobiTitle} / ${SIGN_IN_COPY.tobiDescription} / ${SIGN_IN_COPY.goodBoy}, ${SIGN_IN_COPY.goodBoy} / ${SIGN_IN_COPY.tobiMoved} / ${SIGN_IN_COPY.tobiAlready}`,
      `${SIGN_IN_COPY.notListedLead}[address]${SIGN_IN_COPY.notListedTail}`,
      `${SIGN_IN_COPY.onListLead}[address]${SIGN_IN_COPY.onListTail}`,
      "Try again in [m:ss]",
      ...["confirmed", "signed_out", "deleted"].flatMap((n) => {
        const { title, description } = noticeCopy(n as AuthNotice);
        return description ? [title, description] : [title];
      }),
      `${noticeCopy("connecting", "[App]").title} / ${noticeCopy("connecting").description}`,
      `${noticeCopy("link_expired").title} ${noticeCopy("link_expired").description}`,
      // C1–C6 (AO-3)
      SIGN_IN_COPY.codeTitle,
      `${SIGN_IN_COPY.codeSentLead}[address]${SIGN_IN_COPY.codeSentTail} ${SIGN_IN_COPY.change}`,
      SIGN_IN_COPY.codeHelp,
      "Send a new code in [m:ss]",
      SIGN_IN_COPY.resend,
      SIGN_IN_COPY.codeChecking,
      SIGN_IN_COPY.codeWrong,
      SIGN_IN_COPY.codeExpired,
      `${SIGN_IN_COPY.newCodeSentLead}[address]${SIGN_IN_COPY.newCodeSentTail}`,
      "Open Gmail, Open Outlook, Open iCloud Mail, Open Proton Mail, Open Yahoo Mail",
    ];
    for (const text of fromTable) {
      expect([text, table.includes(text)]).toEqual([text, true]);
    }
    expect(SIGN_IN_COPY.tryAgainIn("4:12")).toBe("Try again in 4:12");
    expect(SIGN_IN_COPY.resendIn("0:42")).toBe("Send a new code in 0:42");
    // The help line names the code's real lifetime.
    expect(SIGN_IN_COPY.codeHelp).toContain(`${OTP_VALID_MINUTES} minutes`);
    // The S2 and S5 lines that aren't in the table come from the frames and the spec.
    expect(html).toContain(SIGN_IN_COPY.sending);
    expect(html).toContain(`aria-label="${SIGN_IN_COPY.tobiAlt}"`);
    expect(OTP_TOO_MANY_MESSAGE).toBe(SIGN_IN_COPY.tooMany);
    expect(OTP_SEND_FAILED_MESSAGE).toBe(SIGN_IN_COPY.sendFailed);
  });
});

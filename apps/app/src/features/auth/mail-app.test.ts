import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterEach, describe, expect, it, rs } from "@rstest/core";

import { CODE_SENDER_ADDRESS, loadMailButton, webMailLink } from "./mail-app";

afterEach(() => {
  rs.restoreAllMocks();
});

describe("mail button: provider buttons (AO-3 AC7)", () => {
  it("gmail.com opens Gmail on a search for Moduo's email, in that address's account", () => {
    const link = webMailLink("Tom@Gmail.com");
    expect(link?.label).toBe("Open Gmail");
    expect(link?.href).toBe(
      "https://mail.google.com/mail/?authuser=tom%40gmail.com#search/from%3Ahello%40moduo.app",
    );
  });

  it("names each of the five providers, and only them", () => {
    const cases: [string, string][] = [
      ["a@googlemail.com", "Open Gmail"],
      ["a@outlook.com", "Open Outlook"],
      ["a@hotmail.co.uk", "Open Outlook"],
      ["a@live.com", "Open Outlook"],
      ["a@msn.com", "Open Outlook"],
      ["a@icloud.com", "Open iCloud Mail"],
      ["a@me.com", "Open iCloud Mail"],
      ["a@proton.me", "Open Proton Mail"],
      ["a@pm.me", "Open Proton Mail"],
      ["a@yahoo.com", "Open Yahoo Mail"],
      ["a@yahoo.co.uk", "Open Yahoo Mail"],
      ["a@ymail.com", "Open Yahoo Mail"],
    ];
    for (const [address, label] of cases) {
      expect([address, webMailLink(address)?.label]).toEqual([address, label]);
    }
  });

  it("a custom domain gets no button on the web", async () => {
    expect(webMailLink("tom@becker.studio")).toBeNull();
    expect(webMailLink("tom@notgmail.com")).toBeNull();
    expect(webMailLink("no-at-sign")).toBeNull();
    expect(await loadMailButton("tom@becker.studio", { desktop: false })).toBeNull();
  });

  it("the web button opens the provider in a new tab", async () => {
    const open = rs.spyOn(window, "open").mockImplementation(() => null);
    const button = await loadMailButton("tom@icloud.com", { desktop: false });
    button?.open();
    expect(open).toHaveBeenCalledWith(
      "https://www.icloud.com/mail/",
      "_blank",
      "noopener,noreferrer",
    );
  });

  it("the desktop path asks the native command, for every address", async () => {
    const calls: string[] = [];
    const invoke = async <T>(command: string): Promise<T> => {
      calls.push(command);
      return (command === "default_mail_app" ? "Spark" : undefined) as T;
    };
    const button = await loadMailButton("tom@becker.studio", { desktop: true, invoke });
    expect(button?.label).toBe("Open Spark");
    button?.open();
    await Promise.resolve();
    expect(calls).toEqual(["default_mail_app", "open_default_mail_app"]);
  });

  it("no button in the Mac app when the shell can't name the mail app", async () => {
    const none = async <T>(): Promise<T> => null as T;
    const broken = async <T>(): Promise<T> => {
      throw new Error("unknown command");
    };
    expect(await loadMailButton("tom@gmail.com", { desktop: true, invoke: none })).toBeNull();
    expect(await loadMailButton("tom@gmail.com", { desktop: true, invoke: broken })).toBeNull();
  });

  it("searches for the address the code email comes from", () => {
    const send = readFileSync(
      resolve(__dirname, "../../../../../supabase/functions/_shared/email/send.ts"),
      "utf8",
    );
    expect(send).toContain(`ACCOUNT_SENDER_ADDRESS = "${CODE_SENDER_ADDRESS}"`);
  });
});

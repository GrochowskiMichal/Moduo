// macro-oauth-client-name · the name an OAuth app may call itself, the twin of
// public.workspace_api_keys__oauth_client_name
// (supabase/migrations/20261201105000_oauth_client_name.sql).
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@rstest/core";

import {
  OAUTH_CLIENT_NAME_MAX,
  OAUTH_CLIENT_NAME_PUNCTUATION,
  OAUTH_CLIENT_NAME_WHITESPACE,
  oauthClientName,
  oauthNameKey,
  RESERVED_OAUTH_CLIENT_NAMES,
} from "./oauth-client-name.ts";

const MIGRATION = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../migrations/20261201105000_oauth_client_name.sql",
);

describe("oauthClientName", () => {
  it("keeps a plain name, and one that only mentions Moduo", () => {
    expect(oauthClientName("Claude")).toBe("Claude");
    expect(oauthClientName("Claude Code (moduo)")).toBe("Claude Code (moduo)");
  });

  it("drops control, bidi, zero-width and markup characters", () => {
    expect(oauthClientName("Cla\u{200B}ude\u{202E} Code\u{2066}")).toBe("Claude Code");
    expect(oauthClientName("Evil\nApp\t\u{7}")).toBe("Evil App");
    expect(oauthClientName("<b>@alex</b> #general [x]")).toBe("balex/b general x");
    expect(oauthClientName("\u{FF2D}\u{FF4F}\u{FF44}\u{FF55}\u{FF4F}")).toBeNull();
    expect(oauthClientName("\u{200B}\u{200B} ")).toBeNull();
    expect(oauthClientName("---")).toBeNull();
    expect(oauthClientName("- ...")).toBeNull();
  });

  it("collapses unicode whitespace and cuts to 64 characters", () => {
    expect(oauthClientName("Claude\u{A0}\u{2003}Code")).toBe("Claude Code");
    expect(oauthClientName(`${"a".repeat(63)} bcdef`)).toBe("a".repeat(63));
    expect(oauthClientName("b".repeat(100))).toHaveLength(OAUTH_CLIENT_NAME_MAX);
  });

  it("refuses names that read as Moduo, ignoring case, spaces and punctuation", () => {
    for (const name of ["Moduo", "  moduo   SUPPORT! ", "M.o.d.u.o A.I.", "Moduo-Team", "Mo\u{200B}duo"]) {
      expect(oauthClientName(name)).toBeNull();
    }
  });

  it("refuses extra reserved names (the person's teammates) the same way", () => {
    expect(oauthClientName("alex  SMITH", ["Alex Smith"])).toBeNull();
    expect(oauthClientName("Alex", ["Alex Smith"])).toBe("Alex");
    expect(oauthNameKey("D.I. Alex")).toBe("dialex");
  });

  it("matches the SQL twin's rules and reserved list", () => {
    const sql = readFileSync(MIGRATION, "utf8");
    const list = sql.match(/-- reserved:start([\s\S]*?)-- reserved:end/)?.[1] ?? "";
    const sqlNames = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(sqlNames).toEqual([...RESERVED_OAUTH_CLIENT_NAMES]);
    expect(sql).toContain(`left(v_kept, ${OAUTH_CLIENT_NAME_MAX})`);
    expect(sql).toContain(`-- punctuation: ${OAUTH_CLIENT_NAME_PUNCTUATION}`);
    expect(sql).toContain(`-- whitespace: ${OAUTH_CLIENT_NAME_WHITESPACE}`);
  });
});

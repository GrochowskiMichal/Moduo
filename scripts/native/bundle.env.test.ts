import { describe, expect, it } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { parseArgs, posthogEnv, shellEnv } from "./bundle";

// ND-1 (AC2): values Bun loaded from an env file never reach a release build, in every format
// Bun reads (quotes, comments, export).
describe("native bundle env", () => {
  it("drops values that came from an env file and keeps the shell's", () => {
    const dir = mkdtempSync(join(tmpdir(), "native-env-"));
    writeFileSync(
      join(dir, ".env.local"),
      'PUBLIC_SUPABASE_URL="http://127.0.0.1:54321" # local stack\nexport PUBLIC_SUPABASE_PUBLISHABLE_KEY=abc # c\n',
    );
    const env = shellEnv(
      {
        PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
        PUBLIC_SUPABASE_PUBLISHABLE_KEY: "abc",
        MODUO_VERSION: "2026.1211.0",
      },
      dir,
    );
    expect(env.PUBLIC_SUPABASE_URL).toBeUndefined();
    expect(env.PUBLIC_SUPABASE_PUBLISHABLE_KEY).toBeUndefined();
    expect(env.MODUO_VERSION).toBe("2026.1211.0");
  });

  // ND-2: the PostHog key and host are baked in when the shell has them; no key, no health.
  it("passes the PostHog key and host through only when they are set", () => {
    expect(posthogEnv({})).toEqual({});
    expect(
      posthogEnv({
        PUBLIC_POSTHOG_KEY: "  ",
        PUBLIC_POSTHOG_HOST: "https://eu.i.posthog.com",
      }),
    ).toEqual({});
    expect(posthogEnv({ PUBLIC_POSTHOG_KEY: " phc_x " })).toEqual({
      PUBLIC_POSTHOG_KEY: "phc_x",
    });
    expect(
      posthogEnv({
        PUBLIC_POSTHOG_KEY: "phc_x",
        PUBLIC_POSTHOG_HOST: "https://eu.i.posthog.com",
      }),
    ).toEqual({
      PUBLIC_POSTHOG_KEY: "phc_x",
      PUBLIC_POSTHOG_HOST: "https://eu.i.posthog.com",
    });
  });

  it("accepts only the known channels", () => {
    expect(parseArgs(["--channel", "staging"]).channel).toBe("staging");
    expect(() => parseArgs(["--channel", "beta"])).toThrow(/--channel/);
  });
});

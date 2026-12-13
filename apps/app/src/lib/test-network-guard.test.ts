import { describe, expect, it } from "@rstest/core";
// Unit tests never reach a hosted Supabase project. On 2026-12-13 about a
// quarter of prod's REST traffic (14k requests a day, user agent "node") came
// from test runs: mail screens mounted in jsdom read `email_settings_items`
// through the real client, whose URL falls back to prod's. The guard in
// rstest.setup.ts refuses those requests before they leave the machine.

import { SUPABASE_URL } from "./runtime.web.client";

describe("test network guard", () => {
  it("refuses a request to the app's own Supabase project", async () => {
    await expect(fetch(`${SUPABASE_URL}/rest/v1/email_settings_items?select=id`)).rejects.toThrow(
      /Tests must not reach a hosted Supabase project/,
    );
  });

  it("refuses any hosted Supabase project, through a Request or a URL too", async () => {
    await expect(
      fetch(new URL("https://example-project.supabase.co/auth/v1/user")),
    ).rejects.toThrow(/Tests must not reach a hosted Supabase project/);
    await expect(
      fetch(new Request("https://example-project.supabase.co/rest/v1/tasks")),
    ).rejects.toThrow(/Tests must not reach a hosted Supabase project/);
  });
});

import { fileURLToPath } from "node:url";

import { defineConfig } from "@rstest/core";

// @moduo/backend: the Edge Function and contract tests. Some import app code
// (`@/types/supabase`, booking and notes helpers), so the app aliases resolve here too.
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("../apps/app/src", import.meta.url)),
      "@contracts": fileURLToPath(new URL("./functions/_shared/contracts", import.meta.url)),
      "@email": fileURLToPath(new URL("./functions/_shared/email", import.meta.url)),
    },
  },
  // Edge Functions import from esm.sh, which only Deno can load. Leave those
  // imports to run time, where a test that reaches one mocks it (rs.mock).
  output: {
    externals: [
      ({ request }, callback) =>
        request?.startsWith("https://esm.sh/")
          ? callback(undefined, `commonjs ${request}`)
          : callback(),
    ],
  },
  testEnvironment: "node",
  include: [
    "functions/_shared/contracts/**/*.test.ts",
    "functions/_shared/*.test.ts",
    // The MCP connector's own tests mock its esm.sh imports (Deno-only). For the
    // database, copy key-scopes.test.ts's in-memory `fakeDb`. moduo-mcp isn't in
    // tsconfig.json, so `bun check` doesn't type-check these tests.
    "functions/moduo-mcp/**/*.test.ts",
    "functions/_shared/email/**/*.test.ts",
    "functions/auth-email-hook/*.test.ts",
    "functions/email-worker/*.test.ts",
    "functions/anw-wake/*.test.ts",
    "functions/feature-flags/*.test.ts",
    "functions/booking-public/*.test.ts",
    "functions/calendar-google-web/*.test.ts",
    "functions/calendar-live-web/*.test.ts",
    "functions/chat-link-preview/*.test.ts",
    "functions/manage-integration/*.test.ts",
    "functions/notes-public/*.test.ts",
    "functions/push-send/*.test.ts",
    "functions/waitlist-bump/*.test.ts",
  ],
  globals: true,
  pool: { maxWorkers: "50%" },
  performance: { buildCache: true },
});

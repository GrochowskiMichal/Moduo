import { describe, expect, it } from "@rstest/core";

import { isWaitlistOrigin } from "./waitlist-origin.ts";

describe("isWaitlistOrigin (waitlist-join, AO-2)", () => {
  it("lets in the landing page, as before", () => {
    for (const origin of [
      "https://moduo.app",
      "https://www.moduo.app",
      "http://127.0.0.1:8765",
      "http://localhost:8765",
      "https://moduo-landing-git-main.vercel.app",
    ]) {
      expect([origin, isWaitlistOrigin(origin)]).toEqual([origin, true]);
    }
  });

  it("lets in the app's sign-in screen: hosted, desktop, previews and local dev", () => {
    for (const origin of [
      "https://app.moduo.app",
      "https://app.staging.moduo.app",
      "tauri://localhost",
      "http://tauri.localhost",
      "https://tauri.localhost",
      "https://pr-12-moduo-app-staging.moduo.workers.dev",
      "http://localhost:8081",
      "http://127.0.0.1:5173",
    ]) {
      expect([origin, isWaitlistOrigin(origin)]).toEqual([origin, true]);
    }
  });

  it("refuses everything else, and a request with no origin", () => {
    for (const origin of [
      null,
      undefined,
      "",
      "https://evil.example",
      "https://moduo.app.evil.example",
      "https://app.moduo.app.evil.example",
      "http://moduo.app",
      "https://evil.vercel.app",
      "http://localhost.evil.example",
    ]) {
      expect([origin, isWaitlistOrigin(origin)]).toEqual([origin, false]);
    }
  });
});

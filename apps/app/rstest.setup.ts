// Global test setup. Adds jest-dom matchers (toBeInTheDocument, toHaveClass, …)
// so future component-render tests get them without a per-file import.

import { beforeEach, expect } from "@rstest/core";
import * as jestDomMatchers from "@testing-library/jest-dom/matchers";

import { clearCalendarSnapshots } from "./src/features/calendar/module-cache";

expect.extend(jestDomMatchers);

// The calendar keeps its last read for the session (module-cache.ts); a test
// must start from an empty one, as a fresh app does.
beforeEach(() => {
  clearCalendarSnapshots();
});

// Unit tests never reach a hosted Supabase project. Code that calls the real
// client in a test (a mail screen mounted in jsdom, say) used to hit prod: the
// client's URL falls back to prod's, and on 2026-12-13 those test runs were about
// a quarter of prod's REST traffic. Refuse them here as a network failure, which
// the code under test already handles; a test that needs data stubs the client
// or routes the call through the runtime it fakes (.claude/rules/tests-dom.md).
const HOSTED_SUPABASE = /^https?:\/\/[^/]*\.supabase\.(co|in)(?::\d+)?(\/|$)/i;
const passFetch = globalThis.fetch;
globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (HOSTED_SUPABASE.test(url)) {
    return Promise.reject(
      new TypeError(
        `Tests must not reach a hosted Supabase project (${new URL(url).host}): stub the client or the runtime.`,
      ),
    );
  }
  return passFetch(input, init);
};

// jsdom has no object URLs, and since jsdom 30 Node's own `URL.createObjectURL`
// shows through instead, which rejects jsdom's File and Blob. Stand in a
// browser-like one for every jsdom test: any blob gets a fresh `blob:` URL. Don't
// stub it per file (a `URL.createObjectURL ??= …` guard no longer fires).
if (typeof window !== "undefined") {
  let next = 0;
  URL.createObjectURL = () => `blob:test/${++next}`;
  URL.revokeObjectURL = () => {};
}

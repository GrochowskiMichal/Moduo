// AO-11 · AC23 for the consent screen: none of its UI copy says please, just,
// simply or successfully, or uses "·". Scans the screen's source files with
// comments stripped (the same rule as scripts/ci/flags.ts), so any string or
// JSX text left in the code counts.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "@rstest/core";

const ROOT = path.resolve(__dirname, "../../..");
const FILES = [
  "features/settings/consent-workspaces.ts",
  "features/settings/consent/consent-workspace-list.tsx",
  "features/settings/oauth-consent.ts",
  "routes/pages/oauth-consent-page.tsx",
];
const BANNED = /\b(please|just|simply|successfully)\b|·/gi;

/**
 * `connectedAppLine` lives in oauth-consent.ts but is Settings → Connected
 * apps' row line (AO-12's to reword), never shown on this screen.
 */
const NOT_THIS_SCREEN = /export function connectedAppLine\([\s\S]*?\n\}\n/;

function code(file: string): string {
  return readFileSync(path.join(ROOT, file), "utf8")
    .replace(NOT_THIS_SCREEN, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
}

describe("consent copy (AC23)", () => {
  it("reads the screen's own words, so the scan sees something", () => {
    expect(code("features/settings/consent-workspaces.ts")).toContain(
      "The owner has turned agents off",
    );
    expect(code("routes/pages/oauth-consent-page.tsx")).not.toContain("Supabase Auth approves");
  });

  it("has no banned words and no middle dot", () => {
    for (const file of FILES) {
      expect({ file, bad: code(file).match(BANNED) ?? [] }).toEqual({ file, bad: [] });
    }
  });
});

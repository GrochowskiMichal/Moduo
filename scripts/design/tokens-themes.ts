#!/usr/bin/env bun
// Writes the theme region of apps/app/src/styles/tokens.css from the theme model
// (apps/app/src/lib/theme-model.ts, specs/themes.md TH-1): the surface ladders, the
// tint presets, contrast and the composed surface tokens.
//
//   bun run tokens:themes            rewrite the region
//   bun run tokens:themes --check    exit 1 when the region is stale (tokens.test.ts checks it too)
//
// tokens.css feeds the native token export, so after a rewrite run `bun run native:tokens`
// (and `bun scripts/native/tokens-golden.ts` when the values changed).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  readGeneratedRegion,
  spliceGeneratedRegion,
  themeTokensCss,
} from "../../apps/app/src/lib/theme-tokens";

export const TOKENS_CSS = join(import.meta.dir, "../../apps/app/src/styles/tokens.css");

if (import.meta.main) {
  const source = readFileSync(TOKENS_CSS, "utf8");
  const region = themeTokensCss();
  if (process.argv.includes("--check")) {
    if (readGeneratedRegion(source) !== region) {
      console.error("tokens.css: the theme region is stale. Run `bun run tokens:themes`.");
      process.exit(1);
    }
    console.log("tokens.css: the theme region matches the model.");
  } else {
    const next = spliceGeneratedRegion(source, region);
    if (next === source) {
      console.log("tokens.css: the theme region is already current.");
    } else {
      writeFileSync(TOKENS_CSS, next);
      console.log(
        "tokens.css: theme region rewritten. Next: bun run native:tokens (and the golden script if values changed).",
      );
    }
  }
}

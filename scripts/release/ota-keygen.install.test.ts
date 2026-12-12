import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { addNativeKey } from "./ota-keygen";

const RS = readFileSync(
  join(import.meta.dir, "../../apps/native/crates/updater/src/keys.rs"),
  "utf8",
);

// --install adds each new key to its channel's set in the updater's keys.rs (ND-3).
describe("ota-keygen --install", () => {
  it("adds a key to an empty list and a second one beside it", () => {
    const empty = RS.replace(
      /const STAGING: &\[TrustedKey\] = &\[[\s\S]*?\];/,
      "const STAGING: &[TrustedKey] = &[];",
    );
    const one = addNativeKey(empty, "STAGING", '("aaaaaaaa", [1, 2]),');
    expect(one).toContain('const STAGING: &[TrustedKey] = &[\n    ("aaaaaaaa", [1, 2]),\n];');
    const two = addNativeKey(one, "STAGING", '("bbbbbbbb", [3, 4]),');
    expect(two).toContain('    ("aaaaaaaa", [1, 2]),\n    ("bbbbbbbb", [3, 4]),\n];');
    expect(two.match(/const PRODUCTION[^;]*;/)?.[0]).toBe(RS.match(/const PRODUCTION[^;]*;/)?.[0]);
  });
});

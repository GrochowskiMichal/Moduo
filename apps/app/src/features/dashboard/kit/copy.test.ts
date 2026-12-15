// HW-2 · "no dot, no full stop" (AC14): Home's words carry no middle dot and
// no emoji, and an empty state's words end without a full stop. The kit's own
// strings and source are checked here; each widget block runs `copyProblems`
// over its own strings and adds its body to `KIT_COPY_FILES` below.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "@rstest/core";

import { copyProblems, KIT_COPY } from "./copy";

const KIT_DIR = path.resolve(__dirname);

/** Every kit source file (stories included; tests are exempt, they quote the rules). */
const KIT_COPY_FILES = readdirSync(KIT_DIR)
  .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f))
  .map((f) => path.join(KIT_DIR, f));

describe("no dot, no full stop", () => {
  it("finds a middle dot, an emoji and an empty state's full stop", () => {
    expect(copyProblems("3 tasks · today")).toEqual(["middle dot"]);
    expect(copyProblems("All done 🎉")).toEqual(["emoji"]);
    expect(copyProblems("Your queue is empty.", { emptyState: true })).toEqual(["full stop"]);
    expect(copyProblems("Your queue is empty", { emptyState: true })).toEqual([]);
    // A full stop is fine in a sentence that isn't an empty state's words.
    expect(copyProblems("Mail lives on your Mac. Open Moduo for Mac to see it.")).toEqual([]);
  });

  it("the kit's own words pass", () => {
    for (const [key, text] of Object.entries(KIT_COPY)) {
      expect({ key, problems: copyProblems(text, { emptyState: true }) }).toEqual({
        key,
        problems: [],
      });
    }
  });

  it("no kit file has a middle dot or an emoji anywhere", () => {
    expect(KIT_COPY_FILES.length).toBeGreaterThan(5);
    for (const file of KIT_COPY_FILES) {
      const text = readFileSync(file, "utf8");
      const problems = copyProblems(text).filter((p) => p !== "full stop");
      expect({ file: path.basename(file), problems }).toEqual({
        file: path.basename(file),
        problems: [],
      });
    }
  });
});

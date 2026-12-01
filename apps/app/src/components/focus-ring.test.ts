// TH-2 (specs/themes.md, AC6): the focus ring is drawn at full strength.
// Maciej's call (2026-11-29): at 50% (`ring-ring/50`) the ring measured
// 2.1–3.3:1 against its panel, under AC6's 3:1; the theme model's sweep
// measures the ring at full strength, so that is how it must be drawn.
// This guard keeps a faded ring from coming back anywhere in the app.
import { promises as fs } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "@rstest/core";

const ROOT = process.cwd();

async function sourceFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await fs.readdir(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await sourceFiles(rel)));
    else if (/\.(tsx?|css)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(rel);
  }
  return out;
}

describe("focus ring (TH-2)", () => {
  it("draws the ring at full strength: no ring-ring/<opacity> anywhere, in any form", async () => {
    const hits: string[] = [];
    for (const file of await sourceFiles("src")) {
      const lines = (await fs.readFile(path.join(ROOT, file), "utf8")).split("\n");
      lines.forEach((line, i) => {
        if (/\bring-ring\//.test(line)) hits.push(`${file}:${i + 1}`);
      });
    }
    expect(hits).toEqual([]);
  });
});

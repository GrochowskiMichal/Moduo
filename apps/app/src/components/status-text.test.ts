// Themes call 18: a status word set on that status's own wash reads at 4.5:1
// only in the text step. `--warning` and `--danger` (`--destructive`) are fills
// first; on a 5–15% wash of themselves they measured 3.99–4.31:1 (red on Dark,
// every status on Light). Such a word uses `text-warning-text` or
// `text-danger-text` (tokens.css §3, §4; tokens.test.ts measures them). This
// guard catches the pattern inside one class string: a wash and the plain
// status text together, including their hover:/focus:/data-[…]: forms.
import { promises as fs } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "@rstest/core";

const ROOT = process.cwd();

async function sourceFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await fs.readdir(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await sourceFiles(rel)));
    else if (/\.tsx?$/.test(entry.name) && !/\.(test|stories)\.tsx?$/.test(entry.name)) {
      out.push(rel);
    }
  }
  return out;
}

const WASH = /\bbg-(warning|danger|destructive)\/\d+/;
const PLAIN_TEXT = /\btext-(warning|danger|destructive)(?![-\w])/;

describe("status text on a status wash (themes call 18)", () => {
  it("uses the text step, never the fill colour, in a class string that also sets the wash", async () => {
    const hits: string[] = [];
    for (const file of await sourceFiles("src")) {
      const source = await fs.readFile(path.join(ROOT, file), "utf8");
      for (const match of source.matchAll(/"[^"\n]*"|`[^`]*`/g)) {
        const text = match[0];
        if (WASH.test(text) && PLAIN_TEXT.test(text)) {
          const line = source.slice(0, match.index).split("\n").length;
          hits.push(`${file}:${line}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });
});

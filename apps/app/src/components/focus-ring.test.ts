// TH-2 (specs/themes.md, AC6): the focus ring is drawn at full strength.
// Maciej's call (2026-11-29): at 50% (`ring-ring/50`) the ring measured
// 2.1–3.3:1 against its panel, under AC6's 3:1; the theme model's sweep
// measures the ring at full strength, so that is how it must be drawn.
// This guard keeps a faded ring from coming back anywhere in the app.
import { promises as fs } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "@rstest/core";
import { compile } from "tailwindcss";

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
  it("draws the ring and the field edge at full strength: no ring-ring/ or border-ring/ anywhere", async () => {
    const hits: string[] = [];
    for (const file of await sourceFiles("src")) {
      const lines = (await fs.readFile(path.join(ROOT, file), "utf8")).split("\n");
      lines.forEach((line, i) => {
        // Themes call 21: a field's 1 px focus edge is full strength too.
        if (/\b(ring|border)-ring\//.test(line)) hits.push(`${file}:${i + 1}`);
      });
    }
    expect(hits).toEqual([]);
  });

  it("gives every filled control an inner gap, so the full ring shows against its own fill", async () => {
    // Option A (Maciej's call via the themes session, 2026-12-01): the full
    // outer ring plus a 2px gap in the panel colour inside a filled control.
    const filled: Record<string, number> = {
      "src/components/ui/button.tsx": 2, // default, destructive
      "src/components/ui/badge.tsx": 2, // default, destructive
      "src/components/ui/checkbox.tsx": 1, // checked
      "src/components/ui/switch.tsx": 1, // checked
      "src/components/ui/complete-toggle.tsx": 1, // done
      "src/components/ui/calendar.tsx": 1, // selected day
      // Every accent swatch (themes call 24): Mono's fill is the text colour.
      "src/features/settings/appearance/accent-picker.tsx": 1,
    };
    for (const [file, count] of Object.entries(filled)) {
      const source = await fs.readFile(path.join(ROOT, file), "utf8");
      const gaps = source.match(
        /focus-visible:inset-ring-2 [\w:[\]=&>-]*focus-visible:inset-ring-card/g,
      );
      expect({ file, gaps: gaps?.length ?? 0 }).toEqual({ file, gaps: count });
    }
    // The utility exists and paints the panel colour.
    const tokens = await fs.readFile(path.join(ROOT, "src/styles/tokens.css"), "utf8");
    const css = (await compile(`@tailwind utilities;\n${tokens}`, { base: ROOT })).build([
      "inset-ring-card",
    ]);
    expect(css).toMatch(/\.inset-ring-card \{\s*--tw-inset-ring-color: var\(--card\);/);
  });

  it("never puts the keyboard's 2 px ring on a text field (MOD-160, themes call 22)", async () => {
    // A text field matches :focus-visible on every click, so a ring there shows
    // the keyboard's mark to every mouse user. An edged field turns its border
    // `border-ring`; a frameless one shows only its caret. The check finds the
    // JSX tag a `focus-visible:ring-2` belongs to (the nearest opening tag
    // above it) and fails when that tag is a text field.
    const FIELD_TAG = /<(input|textarea|Input|Textarea)\b/;
    const ANY_TAG = /<[A-Za-z]/;
    const hits: string[] = [];
    for (const file of await sourceFiles("src")) {
      if (!file.endsWith(".tsx") || file.endsWith(".stories.tsx")) continue;
      const lines = (await fs.readFile(path.join(ROOT, file), "utf8")).split("\n");
      lines.forEach((line, i) => {
        // A read-only field draws no caret, so it keeps the ring (`read-only:`).
        if (!/(?<!read-only:)focus(-visible)?:ring-2/.test(line)) return;
        for (let j = i; j >= Math.max(0, i - 30); j--) {
          if (FIELD_TAG.test(lines[j] ?? "")) {
            hits.push(`${file}:${i + 1}`);
            break;
          }
          if (ANY_TAG.test(lines[j] ?? "")) break;
        }
      });
    }
    expect(hits).toEqual([]);
  });
});

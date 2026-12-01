// Writes the native app's fonts from the very files the web app draws with (specs/native-visual-parity.md,
// NV-5): the @fontsource Geist and Geist Mono woff2 files `apps/app/src/global.css` imports, at the
// version the app pins, unpacked to plain TrueType/OpenType so GPUI can load them. Same glyphs, same
// advances, same kerning: text measures the same in both apps. `moduo-ui` bundles the folder
// (`crates/ui/src/fonts.rs`).
//
//   bun run native:fonts            rewrite apps/native/assets/fonts
//   bun run native:fonts --check    exit 1 when they are stale (verify runs the test instead)
//
// Only the latin subsets: the web app loads Geist's latin file alone (it covers Polish) and adds
// Geist Mono's latin-ext as a second file by unicode-range. GPUI takes one file per face, so native
// Geist Mono stops at latin and Polish letters in code fall back to the system font.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { woff2ToSfnt } from "./woff2";

export const FONTS_DIR = "apps/native/assets/fonts";
/** Records the package versions the files came from; the staleness test reads it. */
export const SOURCE_PATH = `${FONTS_DIR}/SOURCE`;

const root = join(import.meta.dir, "../..");

/** Native file name → the @fontsource file the web app loads for it. */
export const FACES: Record<string, { pkg: string; file: string }> = {
  "Geist-Regular": { pkg: "geist-sans", file: "geist-sans-latin-400-normal.woff2" },
  "Geist-Medium": { pkg: "geist-sans", file: "geist-sans-latin-500-normal.woff2" },
  "Geist-SemiBold": { pkg: "geist-sans", file: "geist-sans-latin-600-normal.woff2" },
  "Geist-Bold": { pkg: "geist-sans", file: "geist-sans-latin-700-normal.woff2" },
  "GeistMono-Regular": { pkg: "geist-mono", file: "geist-mono-latin-400-normal.woff2" },
  "GeistMono-Medium": { pkg: "geist-mono", file: "geist-mono-latin-500-normal.woff2" },
};

export function packageVersion(pkg: string): string {
  const json = JSON.parse(
    readFileSync(join(root, `node_modules/@fontsource/${pkg}/package.json`), "utf8"),
  );
  return json.version as string;
}

/** The SOURCE file: which package versions the TTFs were made from. */
export function sourceRecord(): string {
  const pkgs = [...new Set(Object.values(FACES).map((f) => f.pkg))].sort();
  const lines = pkgs.map((p) => `@fontsource/${p} ${packageVersion(p)}`);
  return `# Written by scripts/native/export-fonts.ts (bun run native:fonts). Do not edit.\n${lines.join("\n")}\n`;
}

// ─── Export ──────────────────────────────────────────────────────────────────────────────────────

/** The files to write, by path relative to the repo root. */
export function exportFonts(): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  for (const [name, { pkg, file }] of Object.entries(FACES)) {
    const woff2 = readFileSync(join(root, `node_modules/@fontsource/${pkg}/files/${file}`));
    files.set(`${FONTS_DIR}/${name}.ttf`, woff2ToSfnt(new Uint8Array(woff2)));
  }
  files.set(SOURCE_PATH, new TextEncoder().encode(sourceRecord()));
  return files;
}

/** Whether every exported file matches what is committed. */
export function staleFiles(): string[] {
  const stale: string[] = [];
  for (const [path, bytes] of exportFonts()) {
    let have: Uint8Array;
    try {
      have = new Uint8Array(readFileSync(join(root, path)));
    } catch {
      stale.push(path);
      continue;
    }
    if (have.length !== bytes.length || have.some((b, i) => b !== bytes[i])) stale.push(path);
  }
  return stale;
}

if (import.meta.main) {
  if (process.argv.includes("--check")) {
    const stale = staleFiles();
    if (stale.length) {
      console.error(`${FONTS_DIR} is stale (${stale.join(", ")}): run bun run native:fonts`);
      process.exit(1);
    }
  } else {
    const files = exportFonts();
    for (const [path, bytes] of files) writeFileSync(join(root, path), bytes);
    console.log(`wrote ${files.size} files`);
  }
}

import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  exportFonts,
  FACES,
  FONTS_DIR,
  packageVersion,
  SOURCE_PATH,
  staleFiles,
} from "./export-fonts";

const root = join(import.meta.dir, "../..");

// NV-5 (specs/native-visual-parity.md): the native app draws text with the web app's own Geist
// files, unpacked from the @fontsource woff2 at the version the app installs. A version bump
// without `bun run native:fonts` fails here.
describe("native fonts", () => {
  it("the committed fonts are the web app's @fontsource files, unpacked", () => {
    expect(staleFiles()).toEqual([]);
  });

  it("records the @fontsource versions they came from", () => {
    const source = readFileSync(join(root, SOURCE_PATH), "utf8");
    for (const pkg of ["geist-sans", "geist-mono"]) {
      expect(source).toContain(`@fontsource/${pkg} ${packageVersion(pkg)}`);
    }
  });

  it("exports every Geist file global.css loads at the weights native bundles", () => {
    const css = readFileSync(join(root, "apps/app/src/global.css"), "utf8");
    const imported = [
      ...css.matchAll(/@import "@fontsource\/(geist-(?:sans|mono))\/latin-(\d+)\.css";/g),
    ].map((m) => `${m[1]}-latin-${m[2]}-normal.woff2`);
    const exported = Object.values(FACES).map((f) => f.file);
    expect(exported.sort()).toEqual(imported.sort());
  });

  it("writes valid sfnt files", () => {
    for (const [path, bytes] of exportFonts()) {
      if (!path.endsWith(".ttf")) continue;
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      expect([0x00010000, 0x4f54544f]).toContain(view.getUint32(0));
      const n = view.getUint16(4);
      const tags = Array.from({ length: n }, (_, i) =>
        String.fromCharCode(...bytes.subarray(12 + i * 16, 16 + i * 16)),
      );
      expect(tags).toEqual([...tags].sort());
      const head = tags.indexOf("head");
      const at = view.getUint32(12 + head * 16 + 8);
      expect(view.getUint32(at + 12)).toBe(0x5f0f3cf5);
      expect(path.startsWith(FONTS_DIR)).toBe(true);
    }
  });
});

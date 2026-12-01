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
import { brotliDecompressSync } from "node:zlib";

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

// ─── WOFF2 → sfnt (https://www.w3.org/TR/WOFF2/) ────────────────────────────────────────────────

const KNOWN_TAGS = [
  "cmap",
  "head",
  "hhea",
  "hmtx",
  "maxp",
  "name",
  "OS/2",
  "post",
  "cvt ",
  "fpgm",
  "glyf",
  "loca",
  "prep",
  "CFF ",
  "VORG",
  "EBDT",
  "EBLC",
  "gasp",
  "hdmx",
  "kern",
  "LTSH",
  "PCLT",
  "VDMX",
  "vhea",
  "vmtx",
  "BASE",
  "GDEF",
  "GPOS",
  "GSUB",
  "EBSC",
  "JSTF",
  "MATH",
  "CBDT",
  "CBLC",
  "COLR",
  "CPAL",
  "SVG ",
  "sbix",
  "acnt",
  "avar",
  "bdat",
  "bloc",
  "bsln",
  "cvar",
  "fdsc",
  "feat",
  "fmtx",
  "fvar",
  "gvar",
  "hsty",
  "just",
  "lcar",
  "mort",
  "morx",
  "opbd",
  "prop",
  "trak",
  "Zapf",
  "Silf",
  "Glat",
  "Gloc",
  "Feat",
  "Sill",
];

class Reader {
  pos = 0;
  constructor(readonly b: Uint8Array) {}
  private need(n: number) {
    if (this.pos + n > this.b.length) throw new Error("woff2: truncated");
  }
  u8() {
    this.need(1);
    return this.b[this.pos++]!;
  }
  u16() {
    this.need(2);
    const v = (this.b[this.pos]! << 8) | this.b[this.pos + 1]!;
    this.pos += 2;
    return v;
  }
  i16() {
    const v = this.u16();
    return v & 0x8000 ? v - 0x10000 : v;
  }
  u32() {
    this.need(4);
    const v =
      this.b[this.pos]! * 0x1000000 +
      ((this.b[this.pos + 1]! << 16) | (this.b[this.pos + 2]! << 8) | this.b[this.pos + 3]!);
    this.pos += 4;
    return v;
  }
  bytes(n: number) {
    this.need(n);
    const out = this.b.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }
  base128() {
    let v = 0;
    for (let i = 0; i < 5; i++) {
      const b = this.u8();
      if (i === 0 && b === 0x80) throw new Error("woff2: bad UIntBase128");
      v = v * 128 + (b & 0x7f);
      if (!(b & 0x80)) return v;
    }
    throw new Error("woff2: UIntBase128 too long");
  }
  u255() {
    const code = this.u8();
    if (code === 253) return this.u16();
    if (code === 255) return this.u8() + 253;
    if (code === 254) return this.u8() + 506;
    return code;
  }
}

class Writer {
  private chunks: number[] = [];
  get length() {
    return this.chunks.length;
  }
  u8(v: number) {
    this.chunks.push(v & 0xff);
  }
  u16(v: number) {
    this.chunks.push((v >> 8) & 0xff, v & 0xff);
  }
  u32(v: number) {
    this.chunks.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  }
  bytes(b: Uint8Array) {
    for (const x of b) this.chunks.push(x);
  }
  pad4() {
    while (this.chunks.length % 4) this.chunks.push(0);
  }
  done() {
    return Uint8Array.from(this.chunks);
  }
}

interface Glyphs {
  glyf: Uint8Array;
  loca: Uint8Array;
  xMins: number[];
}

/** Undoes the glyf/loca transform (WOFF2 §5.1–5.3). */
function reconstructGlyf(data: Uint8Array, indexFormat: number): Glyphs {
  const h = new Reader(data);
  h.u16(); // reserved
  const optionFlags = h.u16();
  const numGlyphs = h.u16();
  h.u16(); // indexFormat, also in head
  const sizes = Array.from({ length: 7 }, () => h.u32());
  let at = h.pos;
  const stream = (n: number) => {
    const r = new Reader(data.subarray(at, at + n));
    at += n;
    return r;
  };
  const nContour = stream(sizes[0]!);
  const nPoints = stream(sizes[1]!);
  const flags = stream(sizes[2]!);
  const glyphs = stream(sizes[3]!);
  const composite = stream(sizes[4]!);
  const bboxBitmapLen = 4 * Math.floor((numGlyphs + 31) / 32);
  const bboxAll = stream(sizes[5]!);
  const bboxBitmap = bboxAll.bytes(bboxBitmapLen);
  const instructions = stream(sizes[6]!);
  const overlap = optionFlags & 1 ? data.subarray(at, at + ((numGlyphs + 7) >> 3)) : undefined;
  const bit = (bm: Uint8Array, i: number) => (bm[i >> 3]! & (0x80 >> (i & 7))) !== 0;

  const out = new Writer();
  const offsets: number[] = [];
  const xMins: number[] = [];
  for (let g = 0; g < numGlyphs; g++) {
    offsets.push(out.length);
    const contours = nContour.i16();
    const hasBbox = bit(bboxBitmap, g);
    if (contours === 0) {
      if (hasBbox) throw new Error(`woff2: empty glyph ${g} has a bbox`);
      xMins.push(0);
      continue;
    }
    if (contours < 0) {
      if (!hasBbox) throw new Error(`woff2: composite glyph ${g} has no bbox`);
      const start = composite.pos;
      let more = true;
      let haveInstructions = false;
      while (more) {
        const f = composite.u16();
        composite.u16(); // glyph index
        let skip = f & 0x0001 ? 4 : 2;
        if (f & 0x0008) skip += 2;
        else if (f & 0x0040) skip += 4;
        else if (f & 0x0080) skip += 8;
        composite.bytes(skip);
        if (f & 0x0100) haveInstructions = true;
        more = (f & 0x0020) !== 0;
      }
      const record = composite.b.subarray(start, composite.pos);
      const box = [bboxAll.i16(), bboxAll.i16(), bboxAll.i16(), bboxAll.i16()];
      xMins.push(box[0]!);
      out.u16(0xffff);
      for (const v of box) out.u16(v & 0xffff);
      out.bytes(record);
      if (haveInstructions) {
        const n = glyphs.u255();
        out.u16(n);
        out.bytes(instructions.bytes(n));
      }
      out.pad4();
      continue;
    }
    const ends: number[] = [];
    let total = 0;
    for (let c = 0; c < contours; c++) {
      total += nPoints.u255();
      ends.push(total - 1);
    }
    const pts: { x: number; y: number; on: boolean }[] = [];
    let x = 0;
    let y = 0;
    for (let p = 0; p < total; p++) {
      let flag = flags.u8();
      const on = !(flag >> 7);
      flag &= 0x7f;
      const sign = (f: number, v: number) => (f & 1 ? v : -v);
      let dx: number;
      let dy: number;
      if (flag < 10) {
        dx = 0;
        dy = sign(flag, ((flag & 14) << 7) + glyphs.u8());
      } else if (flag < 20) {
        dx = sign(flag, (((flag - 10) & 14) << 7) + glyphs.u8());
        dy = 0;
      } else if (flag < 84) {
        const b0 = flag - 20;
        const b1 = glyphs.u8();
        dx = sign(flag, 1 + (b0 & 0x30) + (b1 >> 4));
        dy = sign(flag >> 1, 1 + ((b0 & 0x0c) << 2) + (b1 & 0x0f));
      } else if (flag < 120) {
        const b0 = flag - 84;
        dx = sign(flag, 1 + (Math.floor(b0 / 12) << 8) + glyphs.u8());
        dy = sign(flag >> 1, 1 + (((b0 % 12) >> 2) << 8) + glyphs.u8());
      } else if (flag < 124) {
        const b0 = glyphs.u8();
        const b1 = glyphs.u8();
        const b2 = glyphs.u8();
        dx = sign(flag, (b0 << 4) + (b1 >> 4));
        dy = sign(flag >> 1, ((b1 & 0x0f) << 8) + b2);
      } else {
        const b0 = glyphs.u8();
        const b1 = glyphs.u8();
        const b2 = glyphs.u8();
        const b3 = glyphs.u8();
        dx = sign(flag, (b0 << 8) + b1);
        dy = sign(flag >> 1, (b2 << 8) + b3);
      }
      x += dx;
      y += dy;
      pts.push({ x, y, on });
    }
    const instrLen = glyphs.u255();
    const instr = instructions.bytes(instrLen);
    let box: number[];
    if (hasBbox) box = [bboxAll.i16(), bboxAll.i16(), bboxAll.i16(), bboxAll.i16()];
    else {
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    }
    xMins.push(box[0]!);
    out.u16(contours);
    for (const v of box) out.u16(v & 0xffff);
    for (const e of ends) out.u16(e);
    out.u16(instrLen);
    out.bytes(instr);
    // Points, packed the way the reference decoder packs them (woff2 StorePoints).
    const flagBytes: number[] = [];
    const xb = new Writer();
    const yb = new Writer();
    let lastX = 0;
    let lastY = 0;
    let lastFlag = -1;
    let flagAt = 0;
    let repeat = 0;
    pts.forEach((p, i) => {
      let f = p.on ? 1 : 0;
      if (i === 0 && overlap && bit(overlap, g)) f |= 0x40;
      const ddx = p.x - lastX;
      const ddy = p.y - lastY;
      if (ddx === 0) f |= 0x10;
      else if (ddx > -256 && ddx < 256) {
        f |= 0x02 | (ddx > 0 ? 0x10 : 0);
        xb.u8(Math.abs(ddx));
      } else xb.u16(ddx & 0xffff);
      if (ddy === 0) f |= 0x20;
      else if (ddy > -256 && ddy < 256) {
        f |= 0x04 | (ddy > 0 ? 0x20 : 0);
        yb.u8(Math.abs(ddy));
      } else yb.u16(ddy & 0xffff);
      if (f === lastFlag && repeat !== 255) {
        // The same flag again: set its repeat bit and count in the byte after it.
        if (repeat === 0) {
          flagBytes[flagAt]! |= 0x08;
          flagBytes.push(1);
        } else flagBytes[flagBytes.length - 1] = repeat + 1;
        repeat++;
      } else {
        flagAt = flagBytes.length;
        flagBytes.push(f);
        repeat = 0;
      }
      lastFlag = f;
      lastX = p.x;
      lastY = p.y;
    });
    out.bytes(Uint8Array.from(flagBytes));
    out.bytes(xb.done());
    out.bytes(yb.done());
    out.pad4();
  }
  offsets.push(out.length);
  const loca = new Writer();
  for (const o of offsets) {
    if (indexFormat === 0) loca.u16(o / 2);
    else loca.u32(o);
  }
  return { glyf: out.done(), loca: loca.done(), xMins };
}

/** Undoes the hmtx transform (WOFF2 §5.4): left side bearings come back from the glyphs' xMin. */
function reconstructHmtx(data: Uint8Array, numHMetrics: number, xMins: number[]): Uint8Array {
  const r = new Reader(data);
  const flags = r.u8();
  const advances = Array.from({ length: numHMetrics }, () => r.u16());
  const lsbs = Array.from({ length: numHMetrics }, (_, i) => (flags & 1 ? xMins[i]! : r.i16()));
  const rest = Array.from({ length: xMins.length - numHMetrics }, (_, i) =>
    flags & 2 ? xMins[numHMetrics + i]! : r.i16(),
  );
  const w = new Writer();
  advances.forEach((a, i) => {
    w.u16(a);
    w.u16(lsbs[i]! & 0xffff);
  });
  for (const l of rest) w.u16(l & 0xffff);
  return w.done();
}

function checksum(b: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < b.length; i += 4) {
    sum =
      (sum +
        ((b[i]! << 24) | ((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0))) >>>
      0;
  }
  return sum;
}

/** A WOFF2 file as the sfnt (TrueType or CFF OpenType) it packs. Deterministic. */
export function woff2ToSfnt(file: Uint8Array): Uint8Array {
  const r = new Reader(file);
  if (r.u32() !== 0x774f4632) throw new Error("not a WOFF2 file");
  const flavor = r.u32();
  if (flavor === 0x74746366) throw new Error("woff2: font collections are not supported");
  r.u32(); // length
  const numTables = r.u16();
  r.u16(); // reserved
  r.u32(); // totalSfntSize
  const compressedSize = r.u32();
  r.bytes(24); // versions, metadata, private data
  const dir = Array.from({ length: numTables }, () => {
    const flags = r.u8();
    const tag =
      (flags & 0x3f) === 0x3f ? new TextDecoder().decode(r.bytes(4)) : KNOWN_TAGS[flags & 0x3f]!;
    const version = flags >> 6;
    const origLength = r.base128();
    const transformed = tag === "glyf" || tag === "loca" ? version !== 3 : version !== 0;
    const length = transformed ? r.base128() : origLength;
    return { tag, transformed, length };
  });
  const stream = new Uint8Array(brotliDecompressSync(file.subarray(r.pos, r.pos + compressedSize)));
  const raw = new Map<string, Uint8Array>();
  const transformed = new Set<string>();
  let at = 0;
  for (const t of dir) {
    raw.set(t.tag, stream.subarray(at, at + t.length));
    if (t.transformed) transformed.add(t.tag);
    at += t.length;
  }
  const tables = new Map<string, Uint8Array>();
  for (const [tag, data] of raw) if (!transformed.has(tag)) tables.set(tag, data);
  let xMins: number[] | undefined;
  if (transformed.has("glyf")) {
    const head = tables.get("head")!;
    const indexFormat = (head[50]! << 8) | head[51]!;
    const g = reconstructGlyf(raw.get("glyf")!, indexFormat);
    tables.set("glyf", g.glyf);
    tables.set("loca", g.loca);
    xMins = g.xMins;
  }
  if (transformed.has("hmtx")) {
    if (!xMins) throw new Error("woff2: transformed hmtx without glyf");
    const hhea = tables.get("hhea")!;
    tables.set("hmtx", reconstructHmtx(raw.get("hmtx")!, (hhea[34]! << 8) | hhea[35]!, xMins));
  }
  for (const tag of transformed) {
    if (!["glyf", "loca", "hmtx"].includes(tag))
      throw new Error(`woff2: unknown transform on ${tag}`);
  }

  // Assemble: tables sorted by tag, 4-byte aligned, checksums and head.checkSumAdjustment fixed up.
  const tags = [...tables.keys()].sort();
  const head = new Uint8Array(tables.get("head")!);
  head.fill(0, 8, 12);
  tables.set("head", head);
  const n = tags.length;
  const pow = 2 ** Math.floor(Math.log2(n));
  const w = new Writer();
  w.u32(flavor);
  w.u16(n);
  w.u16(pow * 16);
  w.u16(Math.log2(pow));
  w.u16(n * 16 - pow * 16);
  let offset = 12 + 16 * n;
  const placed: { offset: number; data: Uint8Array }[] = [];
  for (const tag of tags) {
    const data = tables.get(tag)!;
    for (let i = 0; i < 4; i++) w.u8(tag.charCodeAt(i));
    w.u32(checksum(data));
    w.u32(offset);
    w.u32(data.length);
    placed.push({ offset, data });
    offset += (data.length + 3) & ~3;
  }
  for (const p of placed) {
    w.bytes(p.data);
    w.pad4();
  }
  const font = w.done();
  const adjust = (0xb1b0afba - checksum(font)) >>> 0;
  const headAt = placed[tags.indexOf("head")]!.offset;
  new DataView(font.buffer).setUint32(headAt + 8, adjust);
  return font;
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

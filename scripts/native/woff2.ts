// A WOFF2 decoder (https://www.w3.org/TR/WOFF2/), enough for the @fontsource files: brotli, the
// table directory, and the glyf/loca and hmtx transforms undone. Output is deterministic: tables
// sorted by tag, 4-byte aligned, checksums and head.checkSumAdjustment recomputed. Checked
// against fontTools' decoder table for table when written (NV-5).
import { brotliDecompressSync } from "node:zlib";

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
    const hi = this.u16();
    return hi * 0x10000 + this.u16();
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
  private out: number[] = [];
  get length() {
    return this.out.length;
  }
  u8(v: number) {
    this.out.push(v & 0xff);
  }
  u16(v: number) {
    this.out.push((v >> 8) & 0xff, v & 0xff);
  }
  u32(v: number) {
    this.out.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  }
  bytes(b: Uint8Array | number[]) {
    for (const x of b) this.out.push(x);
  }
  pad4() {
    while (this.out.length % 4) this.out.push(0);
  }
  done() {
    return Uint8Array.from(this.out);
  }
}

type Point = { x: number; y: number; on: boolean };

const signed = (flag: number, v: number) => (flag & 1 ? v : -v);

/** One point's move from the glyph stream (the reference decoder's TripletDecode). */
function triplet(flag: number, g: Reader): [number, number] {
  if (flag < 10) return [0, signed(flag, ((flag & 14) << 7) + g.u8())];
  if (flag < 20) return [signed(flag, (((flag - 10) & 14) << 7) + g.u8()), 0];
  if (flag < 84) {
    const b0 = flag - 20;
    const b1 = g.u8();
    return [
      signed(flag, 1 + (b0 & 0x30) + (b1 >> 4)),
      signed(flag >> 1, 1 + ((b0 & 0x0c) << 2) + (b1 & 0x0f)),
    ];
  }
  if (flag < 120) {
    const b0 = flag - 84;
    const dx = signed(flag, 1 + (Math.floor(b0 / 12) << 8) + g.u8());
    return [dx, signed(flag >> 1, 1 + (((b0 % 12) >> 2) << 8) + g.u8())];
  }
  if (flag < 124) {
    const [b0, b1, b2] = [g.u8(), g.u8(), g.u8()];
    return [signed(flag, (b0 << 4) + (b1 >> 4)), signed(flag >> 1, ((b1 & 0x0f) << 8) + b2)];
  }
  const [b0, b1, b2, b3] = [g.u8(), g.u8(), g.u8(), g.u8()];
  return [signed(flag, (b0 << 8) + b1), signed(flag >> 1, (b2 << 8) + b3)];
}

/** A coordinate delta: its flag bits and bytes (`short` is the 1-byte bit, `same` the sign/same bit). */
function delta(d: number, short: number, same: number, w: Writer): number {
  if (d === 0) return same;
  if (d > -256 && d < 256) {
    w.u8(Math.abs(d));
    return short | (d > 0 ? same : 0);
  }
  w.u16(d & 0xffff);
  return 0;
}

/** Packs points as glyf does, the way the reference decoder packs them (StorePoints). */
function storePoints(pts: Point[], overlap: boolean, out: Writer) {
  const flags: number[] = [];
  const xs = new Writer();
  const ys = new Writer();
  let last = { x: 0, y: 0, flag: -1 };
  let flagAt = 0;
  let repeat = 0;
  pts.forEach((p, i) => {
    let f = (p.on ? 1 : 0) | (i === 0 && overlap ? 0x40 : 0);
    f |= delta(p.x - last.x, 0x02, 0x10, xs) | delta(p.y - last.y, 0x04, 0x20, ys);
    if (f === last.flag && repeat !== 255) {
      // The same flag again: its repeat bit, and the count in the byte after it.
      if (repeat === 0) {
        flags[flagAt]! |= 0x08;
        flags.push(1);
      } else flags[flags.length - 1] = repeat + 1;
      repeat++;
    } else {
      flagAt = flags.length;
      flags.push(f);
      repeat = 0;
    }
    last = { x: p.x, y: p.y, flag: f };
  });
  out.bytes(flags);
  out.bytes(xs.done());
  out.bytes(ys.done());
}

type Streams = {
  nContour: Reader;
  nPoints: Reader;
  flags: Reader;
  glyphs: Reader;
  composite: Reader;
  bbox: Reader;
  bboxBitmap: Uint8Array;
  instructions: Reader;
  overlap?: Uint8Array;
};

const bit = (bm: Uint8Array, i: number) => (bm[i >> 3]! & (0x80 >> (i & 7))) !== 0;

function readBox(s: Streams): number[] {
  return [s.bbox.i16(), s.bbox.i16(), s.bbox.i16(), s.bbox.i16()];
}

function writeHeader(out: Writer, contours: number, box: number[]) {
  out.u16(contours & 0xffff);
  for (const v of box) out.u16(v & 0xffff);
}

/** A composite glyph: its component records copied, then its instructions. Returns its xMin. */
function compositeGlyph(s: Streams, out: Writer): number {
  const start = s.composite.pos;
  let more = true;
  let instructions = false;
  while (more) {
    const f = s.composite.u16();
    s.composite.u16(); // glyph index
    const scale = f & 0x0008 ? 2 : f & 0x0040 ? 4 : f & 0x0080 ? 8 : 0;
    s.composite.bytes((f & 0x0001 ? 4 : 2) + scale);
    instructions ||= (f & 0x0100) !== 0;
    more = (f & 0x0020) !== 0;
  }
  const box = readBox(s);
  writeHeader(out, -1, box);
  out.bytes(s.composite.b.subarray(start, s.composite.pos));
  if (instructions) {
    const n = s.glyphs.u255();
    out.u16(n);
    out.bytes(s.instructions.bytes(n));
  }
  return box[0]!;
}

/** A simple glyph: contours, points, instructions. Returns its xMin. */
function simpleGlyph(
  g: number,
  contours: number,
  hasBox: boolean,
  s: Streams,
  out: Writer,
): number {
  const ends: number[] = [];
  let total = 0;
  for (let c = 0; c < contours; c++) {
    total += s.nPoints.u255();
    ends.push(total - 1);
  }
  const pts: Point[] = [];
  let x = 0;
  let y = 0;
  for (let p = 0; p < total; p++) {
    const flag = s.flags.u8();
    const [dx, dy] = triplet(flag & 0x7f, s.glyphs);
    x += dx;
    y += dy;
    pts.push({ x, y, on: !(flag >> 7) });
  }
  const instrLen = s.glyphs.u255();
  const instr = s.instructions.bytes(instrLen);
  const box = hasBox ? readBox(s) : boundsOf(pts);
  writeHeader(out, contours, box);
  for (const e of ends) out.u16(e);
  out.u16(instrLen);
  out.bytes(instr);
  storePoints(pts, !!s.overlap && bit(s.overlap, g), out);
  return box[0]!;
}

function boundsOf(pts: Point[]): number[] {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function streamsOf(data: Uint8Array): { s: Streams; numGlyphs: number } {
  const h = new Reader(data);
  h.u16(); // reserved
  const optionFlags = h.u16();
  const numGlyphs = h.u16();
  h.u16(); // indexFormat, also in head
  const sizes = Array.from({ length: 7 }, () => h.u32());
  let at = h.pos;
  const next = (n: number) => {
    const r = new Reader(data.subarray(at, at + n));
    at += n;
    return r;
  };
  const [nContour, nPoints, flags, glyphs, composite, bbox, instructions] = sizes.map(next) as [
    Reader,
    Reader,
    Reader,
    Reader,
    Reader,
    Reader,
    Reader,
  ];
  const bboxBitmap = bbox.bytes(4 * Math.floor((numGlyphs + 31) / 32));
  const overlap = optionFlags & 1 ? data.subarray(at, at + ((numGlyphs + 7) >> 3)) : undefined;
  return {
    s: { nContour, nPoints, flags, glyphs, composite, bbox, bboxBitmap, instructions, overlap },
    numGlyphs,
  };
}

/** Undoes the glyf/loca transform (WOFF2 §5.1–5.3). */
function reconstructGlyf(data: Uint8Array, indexFormat: number) {
  const { s, numGlyphs } = streamsOf(data);
  const out = new Writer();
  const offsets: number[] = [];
  const xMins: number[] = [];
  for (let g = 0; g < numGlyphs; g++) {
    offsets.push(out.length);
    const contours = s.nContour.i16();
    const hasBox = bit(s.bboxBitmap, g);
    if (contours === 0) {
      if (hasBox) throw new Error(`woff2: empty glyph ${g} has a bbox`);
      xMins.push(0);
      continue;
    }
    if (contours < 0 && !hasBox) throw new Error(`woff2: composite glyph ${g} has no bbox`);
    xMins.push(contours < 0 ? compositeGlyph(s, out) : simpleGlyph(g, contours, hasBox, s, out));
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
    const word =
      ((b[i]! << 24) | ((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0)) >>> 0;
    sum = (sum + word) >>> 0;
  }
  return sum;
}

type Entry = { tag: string; transformed: boolean; length: number };

function directory(r: Reader, numTables: number): Entry[] {
  return Array.from({ length: numTables }, () => {
    const flags = r.u8();
    const tag =
      (flags & 0x3f) === 0x3f ? new TextDecoder().decode(r.bytes(4)) : KNOWN_TAGS[flags & 0x3f]!;
    const version = flags >> 6;
    const origLength = r.base128();
    const transformed = tag === "glyf" || tag === "loca" ? version !== 3 : version !== 0;
    return { tag, transformed, length: transformed ? r.base128() : origLength };
  });
}

/** The tables as the sfnt holds them, transforms undone. */
function untransform(
  raw: Map<string, Uint8Array>,
  transformed: Set<string>,
): Map<string, Uint8Array> {
  for (const tag of transformed) {
    if (!["glyf", "loca", "hmtx"].includes(tag))
      throw new Error(`woff2: unknown transform on ${tag}`);
  }
  const tables = new Map([...raw].filter(([tag]) => !transformed.has(tag)));
  if (!transformed.has("glyf")) {
    if (transformed.has("hmtx")) throw new Error("woff2: transformed hmtx without glyf");
    return tables;
  }
  const head = tables.get("head")!;
  const g = reconstructGlyf(raw.get("glyf")!, (head[50]! << 8) | head[51]!);
  tables.set("glyf", g.glyf);
  tables.set("loca", g.loca);
  if (transformed.has("hmtx")) {
    const hhea = tables.get("hhea")!;
    tables.set("hmtx", reconstructHmtx(raw.get("hmtx")!, (hhea[34]! << 8) | hhea[35]!, g.xMins));
  }
  return tables;
}

/** Tables sorted by tag, 4-byte aligned, checksums and head.checkSumAdjustment fixed up. */
function assemble(flavor: number, tables: Map<string, Uint8Array>): Uint8Array {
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
  const offsets: number[] = [];
  for (const tag of tags) {
    const data = tables.get(tag)!;
    for (let i = 0; i < 4; i++) w.u8(tag.charCodeAt(i));
    w.u32(checksum(data));
    w.u32(offset);
    w.u32(data.length);
    offsets.push(offset);
    offset += (data.length + 3) & ~3;
  }
  for (const tag of tags) {
    w.bytes(tables.get(tag)!);
    w.pad4();
  }
  const font = w.done();
  const adjust = (0xb1b0afba - checksum(font)) >>> 0;
  new DataView(font.buffer).setUint32(offsets[tags.indexOf("head")]! + 8, adjust);
  return font;
}

/** A WOFF2 file as the sfnt (TrueType or CFF OpenType) it packs. */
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
  const dir = directory(r, numTables);
  const stream = new Uint8Array(brotliDecompressSync(file.subarray(r.pos, r.pos + compressedSize)));
  const raw = new Map<string, Uint8Array>();
  let at = 0;
  for (const t of dir) {
    raw.set(t.tag, stream.subarray(at, at + t.length));
    at += t.length;
  }
  const transformed = new Set(dir.filter((t) => t.transformed).map((t) => t.tag));
  return assemble(flavor, untransform(raw, transformed));
}

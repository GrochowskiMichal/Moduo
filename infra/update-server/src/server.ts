// Desktop update server on a Cloudflare Worker: the Tauri updater endpoint and the installer
// downloads, and Moduo Native's (ND-4), all read from the R2 bucket `moduo-releases`. The entry
// is ./index.ts.
//
// R2 layout (written by .github/workflows/_desktop-release.yml):
//   desktop/<channel>/<version>/<file>   installers, updater bundles, .sig files and that
//                                        version's latest.json; written once, never overwritten
//   desktop/<channel>/latest.json        the channel's current manifest; written last, after
//                                        every file it points at is in place
//
//   desktop/<channel>/bundles/<build>/  an OTA UI bundle (specs/ship-fast.md, SF-4): bundle.zip,
//                                        manifest.json and manifest.sig; written once
//                                        (.github/workflows/_publish-bundle.yml)
//   desktop/<channel>/bundle.json        the channel's current bundle, {"build": N}; written last,
//                                        and only ever forward
//
//   native/<channel>/builds/<build>/     a Moduo Native build (specs/native-distribution.md):
//                                        manifest-<arch>.json and .sig, Moduo-Native_<arch>.zip,
//                                        Moduo-Native.dmg; written once
//   native/<channel>/latest.json         the channel's current native build, {"build": N}; written last
//
// Rollout and kill switch live in Workers KV under `channel:<channel>`, as JSON
// {"rollout": 0-100, "paused": false}, so they change without a rebuild (desktop-rollout.yml).
// No key means everyone gets the update. A value that doesn't parse counts as paused: a typo
// in the kill switch must not ship an update. Bundles have their own, `bundle:<channel>`, in the
// same shape, and `bundle-revoked:<channel>`, a JSON array of revoked bundle builds. Moduo Native
// has its own pair, `native:<channel>` and `native-revoked:<channel>`, apart from the Tauri app's.
//
// Routes:
//   GET /health
//   GET /desktop/<channel>/latest.json                               the native manifest
//   GET /desktop/<channel>/bundle/<target>/<arch>?build=&native_api=&install=
//                                                                    the bundle check (SF-4)
//   GET /desktop/<channel>/<target>/<arch>/<current_version>         the native updater check
//   GET /download/desktop/<channel>/<version>/<file>                 native files
//   GET /download/desktop/<channel>/latest/<file>                    302 to the newest installer
//   GET /download/desktop/<channel>/bundles/<build>/<file>           a bundle's three files
//   GET /native/<channel>/<target>/<arch>?build=&install=             Moduo Native's update check
//   GET /download/native/<channel>/builds/<build>/<file>              a native build's files
//   GET /download/native/<channel>/latest/Moduo-Native.dmg            302 to the current build's .dmg

/** The slice of the R2 binding this Worker uses (keeps the package free of Cloudflare types). */
export interface Bucket {
  get(key: string): Promise<StoredObject | null>;
  head(key: string): Promise<Omit<StoredObject, "body" | "text"> | null>;
  list(options: { prefix: string; delimiter: string; cursor?: string }): Promise<Listing>;
}

export interface Listing {
  delimitedPrefixes: string[];
  truncated: boolean;
  cursor?: string;
}

export interface StoredObject {
  size: number;
  httpEtag: string;
  body: ReadableStream;
  text(): Promise<string>;
}

export interface Store {
  get(key: string): Promise<string | null>;
}

export interface Env {
  RELEASES: Bucket;
  UPDATE_CONFIG: Store;
}

export const CHANNELS = ["staging", "production"] as const;
export type Channel = (typeof CHANNELS)[number];

/** The anonymous, per-install id the desktop app sends (apps/desktop/src-tauri/src/install_id.rs). */
export const INSTALL_ID_HEADER = "moduo-install-id";

export interface ChannelConfig {
  rollout: number;
  paused: boolean;
}

interface Platform {
  signature: string;
  url: string;
}

interface Manifest {
  version: string;
  notes?: string;
  pub_date?: string;
  platforms: Record<string, Platform>;
}

const TARGET = /^(darwin|windows|linux)$/;
const ARCH = /^(aarch64|x86_64|i686|armv7)$/;
const INSTALL_ID = /^[A-Za-z0-9-]{8,64}$/;
const FILE = /^[A-Za-z0-9._-]{1,128}$/;
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;

const DEFAULT_CONFIG: ChannelConfig = { rollout: 100, paused: false };
const PAUSED: ChannelConfig = { rollout: 0, paused: true };

const isChannel = (value: string): value is Channel =>
  (CHANNELS as readonly string[]).includes(value);

const noUpdate = () =>
  new Response(null, { status: 204, headers: { "cache-control": "no-store" } });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const notFound = () => json({ error: "not_found" }, 404);

/** Semver precedence: -1, 0 or 1. Build metadata is ignored; null when either side isn't semver. */
export function compareVersions(a: string, b: string): number | null {
  const x = SEMVER.exec(a);
  const y = SEMVER.exec(b);
  if (!x || !y) return null;
  for (let i = 1; i <= 3; i++) {
    const d = Number(x[i]) - Number(y[i]);
    if (d !== 0) return Math.sign(d);
  }
  const pa = x[4]?.split(".");
  const pb = y[4]?.split(".");
  if (!pa && !pb) return 0;
  if (!pa) return 1; // a release outranks its pre-releases
  if (!pb) return -1;
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const ia = pa[i];
    const ib = pb[i];
    if (ia === undefined) return -1;
    if (ib === undefined) return 1;
    const na = /^\d+$/.test(ia);
    const nb = /^\d+$/.test(ib);
    if (na && nb) {
      const d = Number(ia) - Number(ib);
      if (d !== 0) return Math.sign(d);
    } else if (na !== nb) {
      return na ? -1 : 1; // numeric identifiers sort before alphanumeric ones
    } else if (ia !== ib) {
      return ia < ib ? -1 : 1;
    }
  }
  return 0;
}

/** Reads a channel's rollout settings. Missing → everyone; unparseable → paused. */
export function parseConfig(raw: string | null): ChannelConfig {
  if (raw === null) return DEFAULT_CONFIG;
  try {
    const value = JSON.parse(raw) as Partial<ChannelConfig>;
    if (typeof value !== "object" || value === null) return PAUSED;
    const rollout = value.rollout ?? 100;
    const paused = value.paused ?? false;
    if (typeof rollout !== "number" || !Number.isFinite(rollout) || typeof paused !== "boolean") {
      return PAUSED;
    }
    return { rollout: Math.min(100, Math.max(0, rollout)), paused };
  } catch {
    return PAUSED;
  }
}

/**
 * The install's rollout bucket for a version, 0–99. Salted with the version, so each release
 * samples a different first cohort, while one install keeps its answer for a given release.
 */
export async function rolloutBucket(seed: string, version: string): Promise<number> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${version}:${seed}`),
  );
  return new DataView(digest).getUint32(0) % 100;
}

/**
 * Who this request is, for bucketing. Builds with PLAT-6's Rust change send an install id; a build
 * without it (a production build that predates the change) falls back to the connecting
 * IP, hashed with the version and never stored.
 */
function rolloutSeed(request: Request, installParam?: string | null): string {
  // The bundle check (SF-5) may send the id as `install=`; the native updater sends the header.
  for (const id of [installParam ?? "", request.headers.get(INSTALL_ID_HEADER) ?? ""]) {
    if (INSTALL_ID.test(id)) return `install:${id}`;
  }
  return `ip:${request.headers.get("cf-connecting-ip") ?? ""}`;
}

const usable = (platform: Platform | undefined): platform is Platform =>
  Boolean(platform?.url && platform.signature);

function isManifest(value: unknown): value is Manifest {
  if (typeof value !== "object" || value === null) return false;
  const m = value as Manifest;
  return typeof m.version === "string" && typeof m.platforms === "object" && m.platforms !== null;
}

async function checkForUpdate(
  request: Request,
  env: Env,
  channel: Channel,
  target: string,
  arch: string,
  currentVersion: string,
): Promise<Response> {
  if (!TARGET.test(target) || !ARCH.test(arch)) return notFound();
  if (!SEMVER.test(currentVersion)) return json({ error: "bad_version" }, 400);

  const config = parseConfig(await env.UPDATE_CONFIG.get(`channel:${channel}`));
  if (config.paused || config.rollout <= 0) return noUpdate();

  const object = await env.RELEASES.get(`desktop/${channel}/latest.json`);
  if (!object) return noUpdate();
  let manifest: unknown;
  try {
    manifest = JSON.parse(await object.text());
  } catch {
    return noUpdate();
  }
  if (!isManifest(manifest)) return noUpdate();

  // Macs get their arch's own bundle (REL-5); a release without the asked key offers nothing.
  const platform = manifest.platforms[`${target}-${arch}`];
  if (!usable(platform)) return noUpdate();
  if (compareVersions(manifest.version, currentVersion) !== 1) return noUpdate();

  if (config.rollout < 100) {
    const bucket = await rolloutBucket(rolloutSeed(request), manifest.version);
    if (bucket >= config.rollout) return noUpdate();
  }

  return json({
    version: manifest.version,
    notes: manifest.notes ?? "",
    pub_date: manifest.pub_date,
    url: platform.url,
    signature: platform.signature,
  });
}

const CONTENT_TYPES: Record<string, string> = {
  ".dmg": "application/x-apple-diskimage",
  ".exe": "application/vnd.microsoft.portable-executable",
  ".gz": "application/gzip",
  ".json": "application/json",
  ".sig": "text/plain; charset=utf-8",
};

/** A plain file name: one path segment, no leading dot. */
const plainFile = (file: string) => FILE.test(file) && !file.startsWith(".");

/**
 * Streams `<prefix>/<file>` from R2 with immutable caching (every such folder is written once).
 * An installer (.dmg, .exe) downloads as an attachment and logs `log` with the file name.
 */
async function serveFile(
  request: Request,
  env: Env,
  prefix: string,
  file: string,
  types: Record<string, string>,
  log: Record<string, unknown>,
): Promise<Response> {
  if (!plainFile(file)) return notFound();
  const key = `${prefix}/${file}`;
  const ext = file.slice(file.lastIndexOf("."));
  const head = request.method === "HEAD";
  const object = head ? await env.RELEASES.head(key) : await env.RELEASES.get(key);
  if (!object) return notFound();
  const headers = new Headers({
    "content-type": types[ext] ?? "application/octet-stream",
    "content-length": String(object.size),
    etag: object.httpEtag,
    // Versioned paths are written once and never change.
    "cache-control": "public, max-age=31536000, immutable",
  });
  if (ext === ".dmg" || ext === ".exe") {
    headers.set("content-disposition", `attachment; filename="${file}"`);
    console.log(JSON.stringify({ event: "download", ...log, file }));
  }
  return new Response(head ? null : (object as StoredObject).body, { headers });
}

/** A no-store 302 to a path on this server. */
const redirectTo = (request: Request, path: string) =>
  new Response(null, {
    status: 302,
    headers: { location: new URL(path, request.url).toString(), "cache-control": "no-store" },
  });

async function download(
  request: Request,
  env: Env,
  channel: Channel,
  version: string,
  file: string,
): Promise<Response> {
  if (!SEMVER.test(version)) return notFound();
  return serveFile(request, env, `desktop/${channel}/${version}`, file, CONTENT_TYPES, {
    channel,
    version,
  });
}

/**
 * The newest version folder in a channel, older than `ceiling`, that holds `file`. Release
 * folders are never deleted, so this finds the last build that had it (Windows is optional per
 * release: a run whose Windows build failed still publishes the Mac files).
 */
const LATEST_FILES = new Set(["Moduo_universal.dmg", "Moduo_x64-setup.exe"]);
/** How many older version folders the fallback tries (one HEAD each) before giving up. */
const FALLBACK_TRIES = 10;

async function newestWith(
  env: Env,
  channel: Channel,
  ceiling: string,
  file: string,
): Promise<string | null> {
  const prefix = `desktop/${channel}/`;
  const versions: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.RELEASES.list({ prefix, delimiter: "/", cursor });
    for (const folder of page.delimitedPrefixes) {
      const version = folder.slice(prefix.length, -1);
      const order = compareVersions(version, ceiling);
      if (order !== null && order < 0) versions.push(version);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  versions.sort((a, b) => compareVersions(b, a) ?? 0);
  for (const version of versions.slice(0, FALLBACK_TRIES)) {
    if (await env.RELEASES.head(`${prefix}${version}/${file}`)) return version;
  }
  return null;
}

/**
 * /download/desktop/<channel>/latest/<file>: a 302 to the file in the channel's current
 * version, for the in-app "Download" buttons. It follows latest.json as published and ignores
 * the rollout and the kill switch: those pace updates of installed copies, while a new download
 * should get the newest build. To stop handing out a bad build, point latest.json back
 * (docs/release.md §5). When the current version lacks the file, it falls back to the newest
 * older version that has it (of the last few); with none, a 404. Only the installers are
 * served this way, so a made-up name can't make it scan the bucket.
 */
async function downloadLatest(
  request: Request,
  env: Env,
  channel: Channel,
  file: string,
): Promise<Response> {
  if (!LATEST_FILES.has(file)) return notFound();
  const object = await env.RELEASES.get(`desktop/${channel}/latest.json`);
  if (!object) return notFound();
  let manifest: unknown;
  try {
    manifest = JSON.parse(await object.text());
  } catch {
    return notFound();
  }
  if (!isManifest(manifest) || !SEMVER.test(manifest.version)) return notFound();
  const version = (await env.RELEASES.head(`desktop/${channel}/${manifest.version}/${file}`))
    ? manifest.version
    : await newestWith(env, channel, manifest.version, file);
  if (!version) return notFound();
  return redirectTo(request, `/download/desktop/${channel}/${version}/${file}`);
}

// ── OTA UI bundles (SF-4) ──────────────────────────────────────────────────────────────────────

const BUILD = /^(0|[1-9]\d{0,15})$/;
const BUNDLE_FILES: Record<string, string> = {
  "bundle.zip": "application/zip",
  "manifest.json": "application/json",
  "manifest.sig": "text/plain; charset=utf-8",
};

/** A non-negative integer query value, or null. */
function wholeNumber(value: string | null): number | null {
  if (value === null || !BUILD.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : null;
}

/** The revoked builds. Missing → none; anything but an array of integers → null (unreadable). */
function parseRevoked(raw: string | null): number[] | null {
  if (raw === null) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value) || !value.every((b) => Number.isSafeInteger(b))) return null;
    return value as number[];
  } catch {
    return null;
  }
}

interface BundleManifest {
  build: number;
  version: string;
  minNativeApi: number;
}

/** The fields the server decides on, from a manifest the shell would also accept, or null. */
function parseBundleManifest(text: string, channel: Channel, build: number): BundleManifest | null {
  try {
    const m = JSON.parse(text) as Record<string, unknown>;
    if (typeof m !== "object" || m === null) return null;
    if (m.kind !== "moduo-ota-bundle" || m.schema !== 1 || m.channel !== channel) return null;
    if (m.build !== build || typeof m.version !== "string") return null;
    if (typeof m.minNativeApi !== "number" || !Number.isSafeInteger(m.minNativeApi)) return null;
    return { build, version: m.version, minNativeApi: m.minNativeApi };
  } catch {
    return null;
  }
}

/**
 * GET /desktop/<channel>/bundle/<target>/<arch>?build=&native_api=&install= (the desktop
 * shell's bundle check, SF-5). Each step in order, the first answer wins:
 *   1. a malformed check: 404 (target, arch) or 400 (build, native_api)
 *   2. bundles paused or at 0% (`bundle:<channel>`): 204
 *   3. the install runs a revoked build (`bundle-revoked:<channel>`): 200 {status: "clear"};
 *      an unreadable list: 204, never a clear
 *   4. nothing published, or the pointer or its manifest broken: 204
 *   5. the published build is revoked, or isn't newer than the install's: 204
 *   6. it needs a newer shell: 200 {status: "native_update_required", build, minNativeApi}
 *   7. the install is outside the rollout share: 204
 *   8. 200 {status: "update", build, version, minNativeApi, url, manifest, signature}
 */
interface Published {
  build: number;
  prefix: string;
  manifest: BundleManifest;
  manifestText: string;
  signature: string;
}

/** The build a pointer object (`{"build": N}`) names, if it is a positive integer. */
async function pointerBuild(env: Env, key: string): Promise<number | null> {
  const pointer = await env.RELEASES.get(key);
  if (!pointer) return null;
  try {
    const value = JSON.parse(await pointer.text()) as { build?: unknown };
    const build = value?.build;
    return typeof build === "number" && Number.isSafeInteger(build) && build > 0 ? build : null;
  } catch {
    return null;
  }
}

/** The channel's published bundle (pointer, manifest, signature), or null when any is missing or broken. */
async function readPublished(env: Env, channel: Channel): Promise<Published | null> {
  const build = await pointerBuild(env, `desktop/${channel}/bundle.json`);
  if (build === null) return null;
  const prefix = `desktop/${channel}/bundles/${build}`;
  const manifestObject = await env.RELEASES.get(`${prefix}/manifest.json`);
  const sigObject = await env.RELEASES.get(`${prefix}/manifest.sig`);
  if (!manifestObject || !sigObject) return null;
  const manifestText = await manifestObject.text();
  const signature = (await sigObject.text()).trim();
  const manifest = parseBundleManifest(manifestText, channel, build);
  if (!manifest || signature === "") return null;
  return { build, prefix, manifest, manifestText, signature };
}

async function checkForBundle(
  request: Request,
  env: Env,
  channel: Channel,
  target: string,
  arch: string,
): Promise<Response> {
  // 1. Validate.
  if (!TARGET.test(target) || !ARCH.test(arch)) return notFound();
  const query = new URL(request.url).searchParams;
  const current = wholeNumber(query.get("build"));
  const nativeApi = wholeNumber(query.get("native_api"));
  if (current === null || nativeApi === null) return json({ error: "bad_query" }, 400);

  // 2. Paused or 0%.
  const config = parseConfig(await env.UPDATE_CONFIG.get(`bundle:${channel}`));
  if (config.paused || config.rollout <= 0) return noUpdate();

  // 3. The install's own build revoked.
  const revoked = parseRevoked(await env.UPDATE_CONFIG.get(`bundle-revoked:${channel}`));
  if (revoked === null) return noUpdate();
  if (revoked.includes(current)) return json({ status: "clear" });

  // 4. The published bundle: pointer, manifest, signature.
  const published = await readPublished(env, channel);
  if (!published) return noUpdate();
  const { build, prefix, manifest, manifestText, signature } = published;

  // 5. Revoked, or not newer.
  if (revoked.includes(build)) return noUpdate();
  if (build <= current) return noUpdate();

  // 6. Needs a newer shell.
  if (manifest.minNativeApi > nativeApi) {
    return json({ status: "native_update_required", build, minNativeApi: manifest.minNativeApi });
  }

  // 7. Rollout share, stable per install and build.
  if (config.rollout < 100) {
    const bucket = await rolloutBucket(rolloutSeed(request, query.get("install")), String(build));
    if (bucket >= config.rollout) return noUpdate();
  }

  // 8. Offer it, with the signed manifest for the shell to verify.
  return json({
    status: "update",
    build,
    version: manifest.version,
    minNativeApi: manifest.minNativeApi,
    url: new URL(`/download/${prefix}/bundle.zip`, request.url).toString(),
    manifest: manifestText,
    signature,
  });
}

/** /download/desktop/<channel>/bundles/<build>/<file>: one of a bundle's three files. */
async function downloadBundle(
  request: Request,
  env: Env,
  channel: Channel,
  build: string,
  file: string,
): Promise<Response> {
  const contentType = BUNDLE_FILES[file];
  if (!contentType || !BUILD.test(build)) return notFound();
  const key = `desktop/${channel}/bundles/${build}/${file}`;
  const head = request.method === "HEAD";
  const object = head ? await env.RELEASES.head(key) : await env.RELEASES.get(key);
  if (!object) return notFound();
  return new Response(head ? null : (object as StoredObject).body, {
    headers: {
      "content-type": contentType,
      "content-length": String(object.size),
      etag: object.httpEtag,
      // A build's folder is written once and never changes.
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
}

/**
 * The two bundle routes (SF-4), or null for any other path:
 *   /desktop/<channel>/bundle/<target>/<arch>?build=&native_api=&install=  the check
 *   /download/desktop/<channel>/bundles/<build>/<file>                     a bundle's file
 * The check has five parts like the native one, so handle() asks here first.
 */
function routeBundle(parts: string[], request: Request, env: Env): Promise<Response> | null {
  if (parts.length === 5 && parts[0] === "desktop" && parts[2] === "bundle") {
    const [, channel, , target, arch] = parts as [string, string, string, string, string];
    if (!isChannel(channel)) return Promise.resolve(notFound());
    // Fail closed, as the native check does.
    return checkForBundle(request, env, channel, target, arch).catch((err: unknown) => {
      console.error(JSON.stringify({ event: "bundle_check_failed", channel, error: String(err) }));
      return noUpdate();
    });
  }
  if (
    parts.length === 6 &&
    parts[0] === "download" &&
    parts[1] === "desktop" &&
    parts[3] === "bundles"
  ) {
    const [, , channel, , build, file] = parts as [string, string, string, string, string, string];
    if (!isChannel(channel)) return Promise.resolve(notFound());
    return downloadBundle(request, env, channel, build, file);
  }
  return null;
}

// ── Moduo Native (ND-4, specs/native-distribution.md) ──────────────────────────────────────────

const NATIVE_KIND = "moduo-native-app";
const NATIVE_DMG = "Moduo-Native.dmg";
const NATIVE_TYPES: Record<string, string> = { ...CONTENT_TYPES, ".zip": "application/zip" };

interface NativeBuild {
  build: number;
  version: string;
  file: string;
  manifestText: string;
  signature: string;
}

/**
 * The fields the server decides on, from a manifest-<arch>.json for the asked channel, target,
 * arch and build, or null. The app checks the signature and every other field itself
 * (apps/native/crates/updater/src/manifest.rs).
 */
function parseNativeManifest(
  text: string,
  want: { channel: Channel; target: string; arch: string; build: number },
): { version: string; file: string } | null {
  try {
    const m = JSON.parse(text) as Record<string, unknown>;
    if (typeof m !== "object" || m === null) return null;
    if (m.kind !== NATIVE_KIND || m.schema !== 1) return null;
    if (m.channel !== want.channel || m.target !== want.target || m.arch !== want.arch) return null;
    if (m.build !== want.build || typeof m.version !== "string") return null;
    if (typeof m.file !== "string" || !plainFile(m.file)) return null;
    return { version: m.version, file: m.file };
  } catch {
    return null;
  }
}

/** The channel's current build for an arch (pointer, manifest, signature), or null when any is missing or broken. */
async function readNativeBuild(
  env: Env,
  channel: Channel,
  target: string,
  arch: string,
): Promise<NativeBuild | null> {
  const build = await pointerBuild(env, `native/${channel}/latest.json`);
  if (build === null) return null;
  const prefix = `native/${channel}/builds/${build}`;
  const manifestObject = await env.RELEASES.get(`${prefix}/manifest-${arch}.json`);
  const sigObject = await env.RELEASES.get(`${prefix}/manifest-${arch}.sig`);
  if (!manifestObject || !sigObject) return null;
  const manifestText = await manifestObject.text();
  const signature = (await sigObject.text()).trim();
  const fields = parseNativeManifest(manifestText, { channel, target, arch, build });
  if (!fields || signature === "") return null;
  return { build, ...fields, manifestText, signature };
}

/**
 * GET /native/<channel>/<target>/<arch>?build=&install= (Moduo Native's update check). Each step
 * in order, the first answer wins:
 *   1. a malformed check: 404 (target, arch) or 400 (build)
 *   2. paused or at 0% (`native:<channel>`): 204
 *   3. an unreadable revoked list (`native-revoked:<channel>`): 204, never an offer
 *   4. nothing published, or the pointer, manifest or signature broken: 204
 *   5. the published build is revoked, or isn't newer than the install's: 204
 *   6. the install is outside the rollout share (bucket salted with the build): 204
 *   7. 200 {status: "update", build, version, manifest, signature, url}
 * An install running a revoked build is offered the next one like any other.
 */
async function checkForNative(
  request: Request,
  env: Env,
  channel: Channel,
  target: string,
  arch: string,
): Promise<Response> {
  if (!TARGET.test(target) || !ARCH.test(arch)) return notFound();
  const query = new URL(request.url).searchParams;
  const current = wholeNumber(query.get("build"));
  if (current === null) return json({ error: "bad_query" }, 400);

  const config = parseConfig(await env.UPDATE_CONFIG.get(`native:${channel}`));
  if (config.paused || config.rollout <= 0) return noUpdate();

  const revoked = parseRevoked(await env.UPDATE_CONFIG.get(`native-revoked:${channel}`));
  if (revoked === null) return noUpdate();

  const published = await readNativeBuild(env, channel, target, arch);
  if (!published) return noUpdate();
  const { build, version, file, manifestText, signature } = published;
  if (revoked.includes(build) || build <= current) return noUpdate();

  if (config.rollout < 100) {
    const bucket = await rolloutBucket(rolloutSeed(request, query.get("install")), String(build));
    if (bucket >= config.rollout) return noUpdate();
  }

  return json({
    status: "update",
    build,
    version,
    manifest: manifestText,
    signature,
    // The app accepts only this exact URL (updater/src/verify.rs download_url).
    url: new URL(`/download/native/${channel}/builds/${build}/${file}`, request.url).toString(),
  });
}

/**
 * /download/native/<channel>/latest/Moduo-Native.dmg: a 302 to the .dmg in the channel's current
 * build, for the website. Like the Tauri one it follows the pointer as published and ignores the
 * rollout, the kill switch and the revoked list; to stop handing out a bad build, point
 * latest.json back. Any other name is a 404 without reading the bucket.
 */
async function downloadNativeLatest(
  request: Request,
  env: Env,
  channel: Channel,
  file: string,
): Promise<Response> {
  if (file !== NATIVE_DMG) return notFound();
  const build = await pointerBuild(env, `native/${channel}/latest.json`);
  if (build === null) return notFound();
  const path = `native/${channel}/builds/${build}/${file}`;
  if (!(await env.RELEASES.head(path))) return notFound();
  return redirectTo(request, `/download/${path}`);
}

/**
 * The native routes, or null for any other path:
 *   /native/<channel>/<target>/<arch>?build=&install=     the check
 *   /download/native/<channel>/builds/<build>/<file>      a build's file
 *   /download/native/<channel>/latest/Moduo-Native.dmg    the current build's .dmg
 */
function routeNative(parts: string[], request: Request, env: Env): Promise<Response> | null {
  if (parts.length === 4 && parts[0] === "native") {
    const [, channel, target, arch] = parts as [string, string, string, string];
    if (!isChannel(channel)) return Promise.resolve(notFound());
    // Fail closed: any error is "no update", never a 5xx.
    return checkForNative(request, env, channel, target, arch).catch((err: unknown) => {
      console.error(JSON.stringify({ event: "native_check_failed", channel, error: String(err) }));
      return noUpdate();
    });
  }
  if (parts[0] === "download" && parts[1] === "native")
    return routeNativeDownload(parts, request, env);
  return null;
}

/** /download/native/<channel>/builds/<build>/<file> and …/latest/Moduo-Native.dmg, or null. */
function routeNativeDownload(
  parts: string[],
  request: Request,
  env: Env,
): Promise<Response> | null {
  const channel = parts[2] ?? "";
  if (parts.length === 6 && parts[3] === "builds") {
    const [, , , , build, file] = parts as [string, string, string, string, string, string];
    if (!isChannel(channel) || !BUILD.test(build)) return Promise.resolve(notFound());
    return serveFile(request, env, `native/${channel}/builds/${build}`, file, NATIVE_TYPES, {
      app: "native",
      channel,
      build,
    });
  }
  if (parts.length === 5 && parts[3] === "latest") {
    if (!isChannel(channel)) return Promise.resolve(notFound());
    return downloadNativeLatest(request, env, channel, parts[4]!);
  }
  return null;
}

export async function handle(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  }
  const url = new URL(request.url);
  let parts: string[];
  try {
    parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return notFound();
  }

  if (parts.length === 1 && parts[0] === "health") return json({ ok: true });

  // /desktop/<channel>/latest.json: the channel's current manifest, for CI and for people.
  if (parts.length === 3 && parts[0] === "desktop" && parts[2] === "latest.json") {
    const channel = parts[1]!;
    if (!isChannel(channel)) return notFound();
    const object = await env.RELEASES.get(`desktop/${channel}/latest.json`);
    if (!object) return notFound();
    return new Response(request.method === "HEAD" ? null : object.body, {
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  }

  // Moduo Native (ND-4): its own paths, before the Tauri app's.
  const native = routeNative(parts, request, env);
  if (native) return native;

  // OTA UI bundles (SF-4): before the native check, which also has five parts.
  const bundle = routeBundle(parts, request, env);
  if (bundle) return bundle;

  // /desktop/<channel>/<target>/<arch>/<current_version> (Tauri's {{target}}/{{arch}}/{{current_version}})
  if (parts.length === 5 && parts[0] === "desktop") {
    const [, channel, target, arch, current] = parts as [string, string, string, string, string];
    if (!isChannel(channel)) return notFound();
    // Fail closed: an error here would be a 5xx, and the updater would then try its next
    // endpoint. "No update" is the safe answer when KV or R2 can't be read.
    try {
      return await checkForUpdate(request, env, channel, target, arch, current);
    } catch (err) {
      console.error(JSON.stringify({ event: "check_failed", channel, error: String(err) }));
      return noUpdate();
    }
  }

  // /download/desktop/<channel>/<version>/<file>, or latest/<file> for the current version
  if (parts.length === 5 && parts[0] === "download" && parts[1] === "desktop") {
    const [, , channel, version, file] = parts as [string, string, string, string, string];
    if (!isChannel(channel)) return notFound();
    if (version === "latest") return downloadLatest(request, env, channel, file);
    return download(request, env, channel, version, file);
  }

  return notFound();
}

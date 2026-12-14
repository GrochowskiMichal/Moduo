// Moduo Native's routes on the update server (ND-4, specs/native-distribution.md): the update
// check and the build downloads, with their own rollout, pause and revoked list. handle() in
// ./server asks here first. Layout and KV keys: the header of ./server.ts.
import {
  ARCH,
  BUILD,
  type Channel,
  type Env,
  isChannel,
  json,
  notFound,
  noUpdate,
  parseConfig,
  parseRevoked,
  plainFile,
  pointerBuild,
  redirectTo,
  rolloutBucket,
  rolloutSeed,
  serveFile,
  TARGET,
  wholeNumber,
} from "./server";

const NATIVE_KIND = "moduo-native-app";
const NATIVE_DMG = "Moduo-Native.dmg";
// Literal rather than spread from server.ts's table: this module loads before server.ts's body runs.
const NATIVE_TYPES: Record<string, string> = {
  ".dmg": "application/x-apple-diskimage",
  ".json": "application/json",
  ".sig": "text/plain; charset=utf-8",
  ".zip": "application/zip",
};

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
export function routeNative(parts: string[], request: Request, env: Env): Promise<Response> | null {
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

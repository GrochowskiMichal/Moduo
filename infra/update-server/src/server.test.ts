import { describe, expect, it } from "@rstest/core";

import {
  type Bucket,
  compareVersions,
  type Env,
  handle,
  INSTALL_ID_HEADER,
  parseConfig,
  rolloutBucket,
  type StoredObject,
} from "./server";

/** In-memory stand-in for the R2 binding. */
function memoryBucket(files: Record<string, string>): Bucket {
  const object = (text: string): StoredObject => ({
    size: new TextEncoder().encode(text).byteLength,
    httpEtag: `"${text.length}"`,
    body: new Response(text).body!,
    text: async () => text,
  });
  return {
    async get(key) {
      return key in files ? object(files[key]!) : null;
    },
    async head(key) {
      if (!(key in files)) return null;
      const { size, httpEtag } = object(files[key]!);
      return { size, httpEtag };
    },
    // Like R2: one entry per folder under `prefix`, paged two at a time to exercise the cursor.
    async list({ prefix, delimiter, cursor }) {
      const folders = [
        ...new Set(
          Object.keys(files)
            .filter((k) => k.startsWith(prefix) && k.slice(prefix.length).includes(delimiter))
            .map((k) => prefix + k.slice(prefix.length).split(delimiter)[0]! + delimiter),
        ),
      ].sort();
      const start = cursor ? Number(cursor) : 0;
      const end = start + 2;
      return {
        delimitedPrefixes: folders.slice(start, end),
        truncated: end < folders.length,
        cursor: end < folders.length ? String(end) : undefined,
      };
    },
  };
}

const BASE = "https://updates.test";
const manifest = (
  version: string,
  platforms = ["darwin-aarch64", "darwin-x86_64", "windows-x86_64"],
) =>
  JSON.stringify({
    version,
    notes: `build ${version}`,
    pub_date: "2026-10-17T12:00:00Z",
    platforms: Object.fromEntries(
      platforms.map((p) => [
        p,
        { signature: `sig-${p}`, url: `${BASE}/download/desktop/x/${version}/${p}` },
      ]),
    ),
  });

function setup({
  files = {} as Record<string, string>,
  config = {} as Record<string, string>,
} = {}) {
  const env: Env = {
    RELEASES: memoryBucket(files),
    UPDATE_CONFIG: { get: async (key) => config[key] ?? null },
  };
  const call = (path: string, headers: Record<string, string> = {}, method = "GET") =>
    handle(new Request(`${BASE}${path}`, { method, headers }), env);
  return { call };
}

const STAGING = {
  "desktop/staging/latest.json": manifest("1.1.0-rc.12"),
  "desktop/production/latest.json": manifest("1.1.0"),
};

describe("update check", () => {
  it("answers the manifest for a newer version on the asked channel", async () => {
    const { call } = setup({ files: STAGING });
    const res = await call("/desktop/staging/darwin/aarch64/1.1.0-rc.3");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      version: "1.1.0-rc.12",
      notes: "build 1.1.0-rc.12",
      pub_date: "2026-10-17T12:00:00Z",
      url: `${BASE}/download/desktop/x/1.1.0-rc.12/darwin-aarch64`,
      signature: "sig-darwin-aarch64",
    });
  });

  it("keeps the channels apart", async () => {
    const { call } = setup({ files: STAGING });
    const prod = await call("/desktop/production/darwin/aarch64/1.0.22");
    expect(((await prod.json()) as { version: string }).version).toBe("1.1.0");
    // A production install at 1.1.0 is not offered staging's 1.1.0-rc.12 (which sorts lower).
    expect((await call("/desktop/production/darwin/aarch64/1.1.0")).status).toBe(204);
    expect((await call("/desktop/beta/darwin/aarch64/1.0.0")).status).toBe(404);
  });

  it("answers 204 when the install is current or ahead", async () => {
    const { call } = setup({ files: STAGING });
    expect((await call("/desktop/staging/darwin/aarch64/1.1.0-rc.12")).status).toBe(204);
    expect((await call("/desktop/staging/darwin/aarch64/1.1.0")).status).toBe(204);
  });

  it("answers 204 when the channel has nothing published", async () => {
    const { call } = setup();
    expect((await call("/desktop/staging/darwin/aarch64/1.0.0")).status).toBe(204);
  });

  it("answers 204 for a platform the release left out (a failed Windows build)", async () => {
    const { call } = setup({
      files: {
        "desktop/staging/latest.json": manifest("1.1.0-rc.12", ["darwin-aarch64", "darwin-x86_64"]),
      },
    });
    expect((await call("/desktop/staging/windows/x86_64/1.1.0-rc.3")).status).toBe(204);
    expect((await call("/desktop/staging/darwin/x86_64/1.1.0-rc.3")).status).toBe(200);
  });

  it("serves each Mac arch its own bundle when the release has per-arch keys (REL-5)", async () => {
    const { call } = setup({
      files: {
        "desktop/staging/latest.json": manifest("1.2.0-rc.60", [
          "darwin-aarch64",
          "darwin-x86_64",
          "windows-x86_64",
        ]),
      },
    });
    for (const arch of ["aarch64", "x86_64"]) {
      const res = await call(`/desktop/staging/darwin/${arch}/1.2.0-rc.3`);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        url: `${BASE}/download/desktop/x/1.2.0-rc.60/darwin-${arch}`,
        signature: `sig-darwin-${arch}`,
      });
    }
  });

  it("answers 204 for a Mac arch the release left out, even with a universal key", async () => {
    const { call } = setup({
      files: {
        "desktop/staging/latest.json": manifest("1.2.0-rc.61", [
          "darwin-aarch64",
          "darwin-universal",
        ]),
      },
    });
    expect((await call("/desktop/staging/darwin/x86_64/1.2.0-rc.3")).status).toBe(204);
    expect((await call("/desktop/staging/darwin/aarch64/1.2.0-rc.3")).status).toBe(200);
  });

  it("never answers a client asking for the universal key itself", async () => {
    const { call } = setup({
      files: { "desktop/staging/latest.json": manifest("1.2.0-rc.60", ["darwin-universal"]) },
    });
    expect((await call("/desktop/staging/darwin/universal/1.2.0-rc.3")).status).toBe(404);
  });

  it("decodes the version Tauri percent-encodes and rejects junk", async () => {
    const { call } = setup({ files: STAGING });
    expect((await call("/desktop/staging/darwin/aarch64/1.1.0-rc.3%2Bbuild.7")).status).toBe(200);
    expect((await call("/desktop/staging/darwin/aarch64/latest")).status).toBe(400);
    expect((await call("/desktop/staging/plan9/aarch64/1.0.0")).status).toBe(404);
  });

  it("never caches an answer", async () => {
    const { call } = setup({ files: STAGING });
    const res = await call("/desktop/staging/darwin/aarch64/1.0.0");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("kill switch", () => {
  it("answers 204 to everyone while paused", async () => {
    const { call } = setup({
      files: STAGING,
      config: { "channel:staging": JSON.stringify({ paused: true, rollout: 100 }) },
    });
    expect((await call("/desktop/staging/darwin/aarch64/1.0.0")).status).toBe(204);
    // Pausing one channel leaves the other alone.
    expect((await call("/desktop/production/darwin/aarch64/1.0.0")).status).toBe(200);
  });

  it("answers 204 when KV or R2 can't be read, so the client never falls back", async () => {
    const env: Env = {
      RELEASES: memoryBucket(STAGING),
      UPDATE_CONFIG: {
        get: async () => {
          throw new Error("KV down");
        },
      },
    };
    const res = await handle(new Request(`${BASE}/desktop/staging/darwin/aarch64/1.0.0`), env);
    expect(res.status).toBe(204);
  });

  it("treats a config that doesn't parse as paused", async () => {
    for (const raw of [
      "{paused: true",
      '"yes"',
      '{"rollout":"50"}',
      '{"paused":"false"}',
      "null",
    ]) {
      const { call } = setup({ files: STAGING, config: { "channel:staging": raw } });
      expect((await call("/desktop/staging/darwin/aarch64/1.0.0")).status).toBe(204);
    }
  });

  it("parses the stored config", () => {
    expect(parseConfig(null)).toEqual({ rollout: 100, paused: false });
    expect(parseConfig('{"rollout":25}')).toEqual({ rollout: 25, paused: false });
    expect(parseConfig('{"rollout":250,"paused":false}')).toEqual({ rollout: 100, paused: false });
    expect(parseConfig("not json").paused).toBe(true);
  });
});

describe("rollout", () => {
  const ids = Array.from({ length: 400 }, (_, i) => `install-${String(i).padStart(4, "0")}`);
  const offered = async (rollout: number) => {
    const { call } = setup({
      files: STAGING,
      config: { "channel:staging": JSON.stringify({ rollout, paused: false }) },
    });
    const answers = await Promise.all(
      ids.map((id) => call("/desktop/staging/darwin/aarch64/1.0.0", { [INSTALL_ID_HEADER]: id })),
    );
    return answers.filter((r) => r.status === 200).length;
  };

  it("offers the update to about the set share of installs", async () => {
    expect(await offered(0)).toBe(0);
    expect(await offered(100)).toBe(ids.length);
    const quarter = await offered(25);
    expect(quarter).toBeGreaterThan(ids.length * 0.15);
    expect(quarter).toBeLessThan(ids.length * 0.35);
  });

  it("gives one install the same answer every time, and widening never drops anyone", async () => {
    const offeredIds = async (rollout: number) => {
      const { call } = setup({
        files: STAGING,
        config: { "channel:staging": JSON.stringify({ rollout, paused: false }) },
      });
      const out = new Set<string>();
      for (const id of ids) {
        const res = await call("/desktop/staging/darwin/aarch64/1.0.0", {
          [INSTALL_ID_HEADER]: id,
        });
        if (res.status === 200) out.add(id);
      }
      return out;
    };
    const ten = await offeredIds(10);
    expect(await offeredIds(10)).toEqual(ten);
    const fifty = await offeredIds(50);
    for (const id of ten) expect(fifty.has(id)).toBe(true);
    expect(fifty.size).toBeGreaterThan(ten.size);
  });

  it("buckets an install without an id by its IP", async () => {
    const config = { "channel:staging": JSON.stringify({ rollout: 50, paused: false }) };
    const { call } = setup({ files: STAGING, config });
    const ip = { "cf-connecting-ip": "203.0.113.7" };
    const a = await call("/desktop/staging/darwin/aarch64/1.0.0", ip);
    const b = await call("/desktop/staging/darwin/aarch64/1.0.0", ip);
    expect(a.status).toBe(b.status);
    const expected = (await rolloutBucket("ip:203.0.113.7", "1.1.0-rc.12")) < 50 ? 200 : 204;
    expect(a.status).toBe(expected);
  });

  it("ignores a malformed install id instead of trusting it", async () => {
    const config = { "channel:staging": JSON.stringify({ rollout: 50, paused: false }) };
    const { call } = setup({ files: STAGING, config });
    const headers = { [INSTALL_ID_HEADER]: "../../etc", "cf-connecting-ip": "203.0.113.7" };
    const expected = (await rolloutBucket("ip:203.0.113.7", "1.1.0-rc.12")) < 50 ? 200 : 204;
    expect((await call("/desktop/staging/darwin/aarch64/1.0.0", headers)).status).toBe(expected);
  });
});

describe("channel manifest", () => {
  it("serves the current manifest per channel, uncached", async () => {
    const { call } = setup({ files: STAGING });
    const res = await call("/desktop/staging/latest.json");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(((await res.json()) as { version: string }).version).toBe("1.1.0-rc.12");
    expect((await setup().call("/desktop/staging/latest.json")).status).toBe(404);
    expect((await call("/desktop/nightly/latest.json")).status).toBe(404);
  });
});

describe("downloads", () => {
  const files = { "desktop/staging/1.1.0-rc.12/Moduo_universal.dmg": "dmg-bytes" };

  it("streams a versioned file with immutable caching", async () => {
    const { call } = setup({ files });
    const res = await call("/download/desktop/staging/1.1.0-rc.12/Moduo_universal.dmg");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("dmg-bytes");
    expect(res.headers.get("content-type")).toBe("application/x-apple-diskimage");
    expect(res.headers.get("cache-control")).toContain("immutable");
    const head = await call(
      "/download/desktop/staging/1.1.0-rc.12/Moduo_universal.dmg",
      {},
      "HEAD",
    );
    expect(head.status).toBe(200);
    expect(head.headers.get("content-length")).toBe("9");
  });

  it("serves nothing outside desktop/<channel>/<version>/", async () => {
    const { call } = setup({ files: { ...files, "desktop/staging/latest.json": "{}" } });
    expect((await call("/download/desktop/staging/1.1.0-rc.12/missing.dmg")).status).toBe(404);
    expect((await call("/download/desktop/staging/latest.json/x")).status).toBe(404);
    expect((await call("/download/desktop/staging/1.1.0-rc.12/..%2F..%2Flatest.json")).status).toBe(
      404,
    );
    expect((await call("/download/desktop/other/1.1.0-rc.12/Moduo_universal.dmg")).status).toBe(
      404,
    );
  });

  it("refuses writes", async () => {
    const { call } = setup({ files });
    expect((await call("/download/desktop/staging/1.1.0-rc.12/x.dmg", {}, "PUT")).status).toBe(405);
  });
});

describe("latest downloads", () => {
  const files = {
    "desktop/production/latest.json": manifest("1.2.1"),
    "desktop/production/1.2.1/Moduo_universal.dmg": "dmg-bytes",
    "desktop/production/1.2.1/Moduo_x64-setup.exe": "exe-bytes",
  };

  it("redirects to the file in the channel's current version", async () => {
    const { call } = setup({ files });
    for (const file of ["Moduo_universal.dmg", "Moduo_x64-setup.exe"]) {
      const res = await call(`/download/desktop/production/latest/${file}`);
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe(`${BASE}/download/desktop/production/1.2.1/${file}`);
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
    const head = await call("/download/desktop/production/latest/Moduo_universal.dmg", {}, "HEAD");
    expect(head.status).toBe(302);
    expect(head.headers.get("location")).toBe(
      `${BASE}/download/desktop/production/1.2.1/Moduo_universal.dmg`,
    );
    expect(head.headers.get("cache-control")).toBe("no-store");
  });

  it("falls back to the newest older version that has the file when the current one lacks it", async () => {
    const { call } = setup({
      files: {
        "desktop/staging/latest.json": manifest("1.2.0-rc.60", ["darwin-aarch64"]),
        "desktop/staging/1.2.0-rc.60/Moduo_universal.dmg": "dmg",
        "desktop/staging/1.2.0-rc.59/Moduo_universal.dmg": "dmg",
        "desktop/staging/1.2.0-rc.9/Moduo_x64-setup.exe": "old-exe",
        "desktop/staging/1.2.0-rc.58/Moduo_x64-setup.exe": "exe",
        "desktop/staging/1.2.0-rc.57/Moduo_x64-setup.exe": "older-exe",
        // Uploaded but never pointed at (or pointed back from): newer than latest.json, skipped.
        "desktop/staging/1.2.0-rc.61/Moduo_x64-setup.exe": "unreleased",
      },
    });
    const res = await call("/download/desktop/staging/latest/Moduo_x64-setup.exe");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(
      `${BASE}/download/desktop/staging/1.2.0-rc.58/Moduo_x64-setup.exe`,
    );
  });

  it("follows the manifest even while the channel is paused or partly rolled out", async () => {
    for (const value of ['{"paused":true}', '{"rollout":0}', "not json"]) {
      const { call } = setup({ files, config: { "channel:production": value } });
      const res = await call("/download/desktop/production/latest/Moduo_universal.dmg");
      expect(res.headers.get("location")).toBe(
        `${BASE}/download/desktop/production/1.2.1/Moduo_universal.dmg`,
      );
    }
  });

  it("gives up after the newest few older versions", async () => {
    const files: Record<string, string> = {
      "desktop/staging/latest.json": manifest("1.2.0-rc.20"),
      "desktop/staging/1.2.0-rc.20/Moduo_universal.dmg": "dmg",
      "desktop/staging/1.2.0-rc.1/Moduo_x64-setup.exe": "too-old",
    };
    for (let rc = 2; rc < 20; rc++)
      files[`desktop/staging/1.2.0-rc.${rc}/Moduo_universal.dmg`] = "dmg";
    const res = await setup({ files }).call("/download/desktop/staging/latest/Moduo_x64-setup.exe");
    expect(res.status).toBe(404);
  });

  it("answers a name other than the installers without reading the bucket", async () => {
    const touch = (): never => {
      throw new Error("bucket read");
    };
    const env: Env = {
      RELEASES: { get: touch, head: touch, list: touch },
      UPDATE_CONFIG: { get: async () => null },
    };
    for (const file of ["anything.bin", "latest.json", "Moduo_aarch64.app.tar.gz"]) {
      const res = await handle(new Request(`${BASE}/download/desktop/staging/latest/${file}`), env);
      expect(res.status).toBe(404);
    }
  });

  it("404s when there is no manifest, no such file, or a bad name", async () => {
    const { call } = setup({ files });
    expect(
      (await setup().call("/download/desktop/production/latest/Moduo_universal.dmg")).status,
    ).toBe(404);
    expect((await call("/download/desktop/production/latest/missing.dmg")).status).toBe(404);
    expect((await call("/download/desktop/production/latest/..%2Flatest.json")).status).toBe(404);
    expect((await call("/download/desktop/staging/latest/Moduo_universal.dmg")).status).toBe(404);
    expect((await call("/download/desktop/other/latest/Moduo_universal.dmg")).status).toBe(404);
    expect((await call("/download/desktop/production/latest/.hidden")).status).toBe(404);
    for (const version of ["../x", "latest"]) {
      const odd = setup({
        files: {
          "desktop/production/latest.json": manifest(version),
          [`desktop/production/${version}/Moduo_universal.dmg`]: "dmg",
        },
      });
      expect(
        (await odd.call("/download/desktop/production/latest/Moduo_universal.dmg")).status,
      ).toBe(404);
    }
    const broken = setup({ files: { "desktop/production/latest.json": "{" } });
    expect(
      (await broken.call("/download/desktop/production/latest/Moduo_universal.dmg")).status,
    ).toBe(404);
  });
});

describe("compareVersions", () => {
  it("follows semver precedence", () => {
    expect(compareVersions("1.1.0", "1.0.41")).toBe(1);
    expect(compareVersions("1.1.0-rc.12", "1.1.0-rc.9")).toBe(1);
    expect(compareVersions("1.1.0", "1.1.0-rc.99")).toBe(1);
    expect(compareVersions("1.1.0-rc.1", "1.0.22")).toBe(1);
    expect(compareVersions("1.1.0-rc", "1.1.0-rc.1")).toBe(-1);
    expect(compareVersions("1.1.0-rc.1", "1.1.0-beta.9")).toBe(1);
    expect(compareVersions("1.1.0+a", "1.1.0+b")).toBe(0);
    expect(compareVersions("1.1", "1.1.0")).toBeNull();
  });
});

// SF-4 (specs/ship-fast.md): OTA UI bundles. R2 holds desktop/<channel>/bundles/<build>/
// {bundle.zip,manifest.json,manifest.sig}, then the pointer desktop/<channel>/bundle.json
// ({"build": N}). KV `bundle:<channel>` holds the bundle rollout and pause, separate from the
// native `channel:<channel>`; KV `bundle-revoked:<channel>` is a JSON array of revoked builds.
describe("bundle check", () => {
  const bundleManifest = (channel: string, build: number, minNativeApi = 1) =>
    `{"kind":"moduo-ota-bundle","schema":1,"channel":"${channel}","build":${build},"version":"v${build}","gitSha":"abc1234","minNativeApi":${minNativeApi},"zipSha256":"00ff","zipSize":8}`;

  const bundle = (channel: string, build: number, minNativeApi = 1) => ({
    [`desktop/${channel}/bundle.json`]: JSON.stringify({ build }),
    [`desktop/${channel}/bundles/${build}/manifest.json`]: bundleManifest(
      channel,
      build,
      minNativeApi,
    ),
    [`desktop/${channel}/bundles/${build}/manifest.sig`]: "c2lnbmF0dXJl",
    [`desktop/${channel}/bundles/${build}/bundle.zip`]: "zipbytes",
  });

  const INSTALL = "install-0001";
  const check = (build: number | string, nativeApi: number | string = 1, channel = "staging") =>
    `/desktop/${channel}/bundle/darwin/aarch64?build=${build}&native_api=${nativeApi}&install=${INSTALL}`;

  it("offers a newer bundle with its signed manifest", async () => {
    const { call } = setup({ files: bundle("staging", 200) });
    const res = await call(check(100));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      status: "update",
      build: 200,
      version: "v200",
      minNativeApi: 1,
      url: `${BASE}/download/desktop/staging/bundles/200/bundle.zip`,
      manifest: bundleManifest("staging", 200),
      signature: "c2lnbmF0dXJl",
    });
  });

  it("decides in order: paused, revoked, not newer, native API, rollout", async () => {
    const files = { ...bundle("staging", 200, 2) };
    // Paused wins over everything.
    const paused = setup({
      files,
      config: {
        "bundle:staging": JSON.stringify({ paused: true, rollout: 100 }),
        "bundle-revoked:staging": JSON.stringify([100]),
      },
    });
    expect((await paused.call(check(100, 1))).status).toBe(204);

    // A revoked build running on the install is cleared, whatever is published.
    const revoked = setup({ files, config: { "bundle-revoked:staging": JSON.stringify([100]) } });
    const clear = await revoked.call(check(100, 1));
    expect(clear.status).toBe(200);
    expect(await clear.json()).toEqual({ status: "clear" });

    // Not newer: nothing, even when the native API is too low.
    const plain = setup({ files });
    expect((await plain.call(check(200, 1))).status).toBe(204);
    expect((await plain.call(check(300, 1))).status).toBe(204);

    // Newer but needs a newer shell.
    const tooOld = await plain.call(check(100, 1));
    expect(tooOld.status).toBe(200);
    expect(await tooOld.json()).toEqual({
      status: "native_update_required",
      build: 200,
      minNativeApi: 2,
    });

    // Native API met: offered.
    expect((await (await plain.call(check(100, 2))).json()).status).toBe("update");
  });

  it("holds an install outside the rollout share back", async () => {
    const bucket = await rolloutBucket(`install:${INSTALL}`, "200");
    const out = setup({
      files: bundle("staging", 200),
      config: { "bundle:staging": JSON.stringify({ rollout: bucket }) },
    });
    expect((await out.call(check(100))).status).toBe(204);
    const inside = setup({
      files: bundle("staging", 200),
      config: { "bundle:staging": JSON.stringify({ rollout: bucket + 1 }) },
    });
    expect((await inside.call(check(100))).status).toBe(200);
    // The install id may also come as the native updater's header.
    const viaHeader = await inside.call(
      `/desktop/staging/bundle/darwin/aarch64?build=100&native_api=1`,
      { [INSTALL_ID_HEADER]: INSTALL },
    );
    expect(viaHeader.status).toBe(200);
  });

  it("keeps bundle settings apart from the native ones", async () => {
    const nativePaused = setup({
      files: { ...STAGING, ...bundle("staging", 200) },
      config: { "channel:staging": JSON.stringify({ paused: true }) },
    });
    expect((await nativePaused.call(check(100))).status).toBe(200);
    expect((await nativePaused.call("/desktop/staging/darwin/aarch64/1.1.0-rc.3")).status).toBe(
      204,
    );

    const bundlePaused = setup({
      files: { ...STAGING, ...bundle("staging", 200) },
      config: { "bundle:staging": JSON.stringify({ paused: true }) },
    });
    expect((await bundlePaused.call(check(100))).status).toBe(204);
    expect((await bundlePaused.call("/desktop/staging/darwin/aarch64/1.1.0-rc.3")).status).toBe(
      200,
    );

    // Channels are apart too.
    const production = setup({ files: bundle("staging", 200) });
    expect((await production.call(check(100, 1, "production"))).status).toBe(204);
  });

  it("never offers a revoked build", async () => {
    const { call } = setup({
      files: bundle("staging", 200),
      config: { "bundle-revoked:staging": JSON.stringify([200]) },
    });
    expect((await call(check(100))).status).toBe(204);
  });

  it("fails closed: nothing published, a broken pointer or manifest, an unreadable list, a store error", async () => {
    expect((await setup().call(check(100))).status).toBe(204);
    const brokenPointer = setup({
      files: { ...bundle("staging", 200), "desktop/staging/bundle.json": "{" },
    });
    expect((await brokenPointer.call(check(100))).status).toBe(204);
    const noManifest = { ...bundle("staging", 200) };
    delete noManifest["desktop/staging/bundles/200/manifest.json"];
    expect((await setup({ files: noManifest }).call(check(100))).status).toBe(204);
    const badManifest = {
      ...bundle("staging", 200),
      "desktop/staging/bundles/200/manifest.json": "nope",
    };
    expect((await setup({ files: badManifest }).call(check(100))).status).toBe(204);
    // An unreadable revoked list never clears anyone and offers nothing.
    const badList = setup({
      files: bundle("staging", 200),
      config: { "bundle-revoked:staging": "[1," },
    });
    const res = await badList.call(check(100));
    expect(res.status).toBe(204);
    // KV or R2 throwing is "nothing new", never a 5xx.
    const env: Env = {
      RELEASES: memoryBucket(bundle("staging", 200)),
      UPDATE_CONFIG: {
        get: async () => {
          throw new Error("kv down");
        },
      },
    };
    const thrown = await handle(new Request(`${BASE}${check(100)}`), env);
    expect(thrown.status).toBe(204);
  });

  it("refuses malformed checks", async () => {
    const { call } = setup({ files: bundle("staging", 200) });
    expect((await call(check("abc"))).status).toBe(400);
    expect((await call(check(-1))).status).toBe(400);
    expect((await call(check(100, "x"))).status).toBe(400);
    expect((await call(`/desktop/staging/bundle/darwin/aarch64?build=100`)).status).toBe(400);
    expect(
      (await call(`/desktop/staging/bundle/plan9/aarch64?build=100&native_api=1`)).status,
    ).toBe(404);
    expect((await call(`/desktop/beta/bundle/darwin/aarch64?build=100&native_api=1`)).status).toBe(
      404,
    );
  });

  it("serves a bundle's three files, immutable, and nothing else", async () => {
    const { call } = setup({ files: bundle("staging", 200) });
    const zip = await call("/download/desktop/staging/bundles/200/bundle.zip");
    expect(zip.status).toBe(200);
    expect(await zip.text()).toBe("zipbytes");
    expect(zip.headers.get("content-type")).toBe("application/zip");
    expect(zip.headers.get("cache-control")).toContain("immutable");
    expect((await call("/download/desktop/staging/bundles/200/manifest.json")).status).toBe(200);
    expect((await call("/download/desktop/staging/bundles/200/manifest.sig")).status).toBe(200);
    expect((await call("/download/desktop/staging/bundles/200/other.txt")).status).toBe(404);
    expect((await call("/download/desktop/staging/bundles/2x0/bundle.zip")).status).toBe(404);
    expect((await call("/download/desktop/staging/bundles/300/bundle.zip")).status).toBe(404);
    expect((await call("/download/desktop/production/bundles/200/bundle.zip")).status).toBe(404);
  });
});

// ND-4 (specs/native-distribution.md, AC5): Moduo Native's update check and downloads. R2 holds
// native/<channel>/builds/<build>/{manifest-<arch>.json, manifest-<arch>.sig,
// Moduo-Native_<arch>.zip, Moduo-Native.dmg}, then the pointer native/<channel>/latest.json
// ({"build": N}). KV `native:<channel>` holds the rollout and pause, `native-revoked:<channel>`
// the revoked builds, both apart from the Tauri app's `channel:`, `bundle:` and `bundle-revoked:`.
describe("native check", () => {
  const nativeManifest = (
    channel: string,
    build: number,
    arch = "aarch64",
    over: Record<string, unknown> = {},
  ) =>
    JSON.stringify({
      kind: "moduo-native-app",
      schema: 1,
      channel,
      target: "darwin",
      arch,
      build,
      version: `2026.1211.${build}`,
      gitSha: "abc1234",
      file: `Moduo-Native_${arch}.zip`,
      size: 8,
      sha256: "0".repeat(64),
      minOs: "13.0",
      keyId: "0123abcd",
      ...over,
    });

  const nativeBuild = (channel: string, build: number, arches = ["aarch64", "x86_64"]) => {
    const files: Record<string, string> = {
      [`native/${channel}/latest.json`]: JSON.stringify({ build }),
      [`native/${channel}/builds/${build}/Moduo-Native.dmg`]: "dmg-bytes",
    };
    for (const arch of arches) {
      const prefix = `native/${channel}/builds/${build}`;
      files[`${prefix}/manifest-${arch}.json`] = nativeManifest(channel, build, arch);
      files[`${prefix}/manifest-${arch}.sig`] = `c2ln-${arch}\n`;
      files[`${prefix}/Moduo-Native_${arch}.zip`] = "zipbytes";
    }
    return files;
  };

  const INSTALL = "install-0001";
  const check = (build: number | string, channel = "staging", arch = "aarch64") =>
    `/native/${channel}/darwin/${arch}?build=${build}&install=${INSTALL}`;

  it("native check: offers a newer build with its exact signed manifest", async () => {
    const { call } = setup({ files: nativeBuild("staging", 200) });
    const res = await call(check(100));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      status: "update",
      build: 200,
      version: "2026.1211.200",
      manifest: nativeManifest("staging", 200),
      signature: "c2ln-aarch64",
      url: `${BASE}/download/native/staging/builds/200/Moduo-Native_aarch64.zip`,
    });
  });

  it("native check: each arch gets its own manifest, and an arch the build lacks gets 204", async () => {
    const { call } = setup({ files: nativeBuild("staging", 200, ["x86_64"]) });
    const x86 = await call(check(100, "staging", "x86_64"));
    expect(x86.status).toBe(200);
    const body = (await x86.json()) as { manifest: string; url: string };
    expect(body.manifest).toBe(nativeManifest("staging", 200, "x86_64"));
    expect(body.url).toBe(`${BASE}/download/native/staging/builds/200/Moduo-Native_x86_64.zip`);
    expect((await call(check(100))).status).toBe(204);
  });

  it("native check: 204 when paused or at 0%, and a config that doesn't parse counts as paused", async () => {
    for (const raw of ['{"paused":true,"rollout":100}', '{"rollout":0}', "not json", "null"]) {
      const { call } = setup({
        files: nativeBuild("staging", 200),
        config: { "native:staging": raw },
      });
      expect((await call(check(100))).status).toBe(204);
    }
  });

  it("native check: 204 outside the rollout share, salted with the build", async () => {
    const bucket = await rolloutBucket(`install:${INSTALL}`, "200");
    const out = setup({
      files: nativeBuild("staging", 200),
      config: { "native:staging": JSON.stringify({ rollout: bucket }) },
    });
    expect((await out.call(check(100))).status).toBe(204);
    const inside = setup({
      files: nativeBuild("staging", 200),
      config: { "native:staging": JSON.stringify({ rollout: bucket + 1 }) },
    });
    expect((await inside.call(check(100))).status).toBe(200);
    // The install id may also come as the header.
    const viaHeader = await inside.call("/native/staging/darwin/aarch64?build=100", {
      [INSTALL_ID_HEADER]: INSTALL,
    });
    expect(viaHeader.status).toBe(200);
  });

  it("native check: 204 when nothing is newer than the install's build", async () => {
    const { call } = setup({ files: nativeBuild("staging", 200) });
    expect((await call(check(200))).status).toBe(204);
    expect((await call(check(300))).status).toBe(204);
  });

  it("native check: 204 for a revoked build; an install on a revoked build is still offered the next", async () => {
    const revoked = setup({
      files: nativeBuild("staging", 200),
      config: { "native-revoked:staging": JSON.stringify([200]) },
    });
    expect((await revoked.call(check(100))).status).toBe(204);
    const ownRevoked = setup({
      files: nativeBuild("staging", 200),
      config: { "native-revoked:staging": JSON.stringify([100]) },
    });
    expect((await ownRevoked.call(check(100))).status).toBe(200);
  });

  it("native check: 204 for an unreadable revoked list, never an offer", async () => {
    for (const raw of ["[1,", '{"build":200}', '["200"]', "null"]) {
      const { call } = setup({
        files: nativeBuild("staging", 200),
        config: { "native-revoked:staging": raw },
      });
      expect((await call(check(100))).status).toBe(204);
    }
  });

  it("native check: 204 for a broken manifest, pointer or signature", async () => {
    const prefix = "native/staging/builds/200";
    const broken: Record<string, string | null>[] = [
      { "native/staging/latest.json": null },
      { "native/staging/latest.json": "{" },
      { "native/staging/latest.json": JSON.stringify({ build: 0 }) },
      { "native/staging/latest.json": JSON.stringify({ build: "200" }) },
      { [`${prefix}/manifest-aarch64.json`]: null },
      { [`${prefix}/manifest-aarch64.sig`]: null },
      { [`${prefix}/manifest-aarch64.sig`]: " \n" },
      { [`${prefix}/manifest-aarch64.json`]: "nope" },
      {
        [`${prefix}/manifest-aarch64.json`]: nativeManifest("staging", 200, "aarch64", {
          kind: "moduo-ota-bundle",
        }),
      },
      {
        [`${prefix}/manifest-aarch64.json`]: nativeManifest("staging", 200, "aarch64", {
          schema: 2,
        }),
      },
      { [`${prefix}/manifest-aarch64.json`]: nativeManifest("production", 200) },
      { [`${prefix}/manifest-aarch64.json`]: nativeManifest("staging", 200, "x86_64") },
      {
        [`${prefix}/manifest-aarch64.json`]: nativeManifest("staging", 200, "aarch64", {
          target: "windows",
        }),
      },
      { [`${prefix}/manifest-aarch64.json`]: nativeManifest("staging", 201) },
      {
        [`${prefix}/manifest-aarch64.json`]: nativeManifest("staging", 200, "aarch64", {
          version: 7,
        }),
      },
      {
        [`${prefix}/manifest-aarch64.json`]: nativeManifest("staging", 200, "aarch64", {
          file: "../x.zip",
        }),
      },
      {
        [`${prefix}/manifest-aarch64.json`]: nativeManifest("staging", 200, "aarch64", {
          file: ".hidden",
        }),
      },
    ];
    for (const change of broken) {
      const files = nativeBuild("staging", 200);
      for (const [key, value] of Object.entries(change)) {
        if (value === null) delete files[key];
        else files[key] = value;
      }
      const res = await setup({ files }).call(check(100));
      expect({ change, status: res.status }).toEqual({ change, status: 204 });
    }
  });

  it("native check: 204 when KV or R2 throws, never a 5xx", async () => {
    const boom = async (): Promise<never> => {
      throw new Error("down");
    };
    const kvDown: Env = {
      RELEASES: memoryBucket(nativeBuild("staging", 200)),
      UPDATE_CONFIG: { get: boom },
    };
    expect((await handle(new Request(`${BASE}${check(100)}`), kvDown)).status).toBe(204);
    const r2Down: Env = {
      RELEASES: { get: boom, head: boom, list: boom },
      UPDATE_CONFIG: { get: async () => null },
    };
    expect((await handle(new Request(`${BASE}${check(100)}`), r2Down)).status).toBe(204);
  });

  it("native check: settings and channels are kept apart from the Tauri app's", async () => {
    const files = { ...STAGING, ...nativeBuild("staging", 200) };
    // The Tauri app's switches leave native alone.
    for (const config of [
      { "channel:staging": JSON.stringify({ paused: true }) },
      { "bundle:staging": JSON.stringify({ paused: true }) },
      { "bundle-revoked:staging": JSON.stringify([200]) },
    ]) {
      expect((await setup({ files, config }).call(check(100))).status).toBe(200);
    }
    // Native's switches leave the Tauri app alone.
    const nativePaused = setup({
      files,
      config: {
        "native:staging": JSON.stringify({ paused: true }),
        "native-revoked:staging": JSON.stringify([1]),
      },
    });
    expect((await nativePaused.call(check(100))).status).toBe(204);
    expect((await nativePaused.call("/desktop/staging/darwin/aarch64/1.1.0-rc.3")).status).toBe(
      200,
    );
    // Production reads its own builds.
    expect((await setup({ files }).call(check(100, "production"))).status).toBe(204);
  });

  it("native check: refuses malformed checks", async () => {
    const { call } = setup({ files: nativeBuild("staging", 200) });
    expect((await call(check("abc"))).status).toBe(400);
    expect((await call(check(-1))).status).toBe(400);
    expect((await call("/native/staging/darwin/aarch64")).status).toBe(400);
    expect((await call("/native/staging/plan9/aarch64?build=1")).status).toBe(404);
    expect((await call("/native/staging/darwin/sparc?build=1")).status).toBe(404);
    expect((await call("/native/beta/darwin/aarch64?build=1")).status).toBe(404);
    expect((await call("/native/staging/darwin/aarch64/extra?build=1")).status).toBe(404);
  });

  it("native check: downloads serve a build's files, immutable, and nothing else", async () => {
    const { call } = setup({ files: nativeBuild("staging", 200) });
    const zip = await call("/download/native/staging/builds/200/Moduo-Native_aarch64.zip");
    expect(zip.status).toBe(200);
    expect(await zip.text()).toBe("zipbytes");
    expect(zip.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(zip.headers.get("content-disposition")).toBeNull();
    const dmg = await call("/download/native/staging/builds/200/Moduo-Native.dmg");
    expect(dmg.status).toBe(200);
    expect(dmg.headers.get("content-type")).toBe("application/x-apple-diskimage");
    expect(dmg.headers.get("content-disposition")).toBe('attachment; filename="Moduo-Native.dmg"');
    expect(dmg.headers.get("cache-control")).toContain("immutable");
    const head = await call("/download/native/staging/builds/200/Moduo-Native.dmg", {}, "HEAD");
    expect(head.status).toBe(200);
    expect(head.headers.get("content-length")).toBe("9");
    expect(await head.text()).toBe("");
    const manifest = await call("/download/native/staging/builds/200/manifest-aarch64.json");
    expect(manifest.headers.get("content-type")).toBe("application/json");
    expect((await call("/download/native/staging/builds/200/manifest-aarch64.sig")).status).toBe(
      200,
    );
    for (const path of [
      "/download/native/staging/builds/200/missing.zip",
      "/download/native/staging/builds/2x0/Moduo-Native.dmg",
      "/download/native/staging/builds/300/Moduo-Native.dmg",
      "/download/native/staging/builds/200/..%2F..%2Flatest.json",
      "/download/native/staging/builds/200/.hidden",
      "/download/native/production/builds/200/Moduo-Native.dmg",
      "/download/native/beta/builds/200/Moduo-Native.dmg",
      "/download/native/staging/200/Moduo-Native.dmg",
      // Native files are never reachable through the Tauri paths.
      "/download/desktop/staging/builds/200/Moduo-Native.dmg",
    ]) {
      expect({ path, status: (await call(path)).status }).toEqual({ path, status: 404 });
    }
    expect(
      (await call("/download/native/staging/builds/200/Moduo-Native.dmg", {}, "PUT")).status,
    ).toBe(405);
  });

  it("native check: latest/Moduo-Native.dmg redirects to the current build's dmg", async () => {
    const { call } = setup({ files: nativeBuild("production", 200) });
    for (const method of ["GET", "HEAD"]) {
      const res = await call("/download/native/production/latest/Moduo-Native.dmg", {}, method);
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe(
        `${BASE}/download/native/production/builds/200/Moduo-Native.dmg`,
      );
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
  });

  it("native check: the latest redirect ignores rollout, pause and the revoked list", async () => {
    for (const config of [
      { "native:production": '{"paused":true}' },
      { "native:production": '{"rollout":0}' },
      { "native:production": "not json" },
      { "native-revoked:production": "[200]" },
    ]) {
      const { call } = setup({ files: nativeBuild("production", 200), config });
      const res = await call("/download/native/production/latest/Moduo-Native.dmg");
      expect(res.headers.get("location")).toBe(
        `${BASE}/download/native/production/builds/200/Moduo-Native.dmg`,
      );
    }
  });

  it("native check: the latest redirect 404s without a pointer, a broken one, or no dmg in the build", async () => {
    expect((await setup().call("/download/native/production/latest/Moduo-Native.dmg")).status).toBe(
      404,
    );
    const broken = { ...nativeBuild("production", 200), "native/production/latest.json": "{" };
    expect(
      (await setup({ files: broken }).call("/download/native/production/latest/Moduo-Native.dmg"))
        .status,
    ).toBe(404);
    const noDmg = nativeBuild("production", 200);
    delete noDmg["native/production/builds/200/Moduo-Native.dmg"];
    expect(
      (await setup({ files: noDmg }).call("/download/native/production/latest/Moduo-Native.dmg"))
        .status,
    ).toBe(404);
    expect(
      (
        await setup({ files: nativeBuild("production", 200) }).call(
          "/download/native/staging/latest/Moduo-Native.dmg",
        )
      ).status,
    ).toBe(404);
  });

  it("native check: the latest redirect answers any other name without reading the bucket", async () => {
    const touch = (): never => {
      throw new Error("bucket read");
    };
    const env: Env = {
      RELEASES: { get: touch, head: touch, list: touch },
      UPDATE_CONFIG: { get: async () => null },
    };
    for (const name of ["Moduo-Native_aarch64.zip", "latest.json", "Moduo_universal.dmg"]) {
      const res = await handle(new Request(`${BASE}/download/native/staging/latest/${name}`), env);
      expect(res.status).toBe(404);
    }
  });

  it("native check: Tauri routes are unchanged beside the native files", async () => {
    const { call } = setup({
      files: {
        ...STAGING,
        ...nativeBuild("staging", 200),
        "desktop/staging/1.1.0-rc.12/Moduo_universal.dmg": "dmg-bytes",
      },
    });
    expect((await call("/desktop/staging/darwin/aarch64/1.1.0-rc.3")).status).toBe(200);
    const dl = await call("/download/desktop/staging/1.1.0-rc.12/Moduo_universal.dmg");
    expect(dl.status).toBe(200);
    expect(dl.headers.get("content-disposition")).toBe(
      'attachment; filename="Moduo_universal.dmg"',
    );
    expect(dl.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  });
});

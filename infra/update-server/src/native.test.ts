import { describe, expect, it } from "@rstest/core";

import { type Env, handle, INSTALL_ID_HEADER, rolloutBucket } from "./server";
import { BASE, memoryBucket, setup, STAGING } from "./test-support";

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
    const tauriSwitches: Record<string, string>[] = [
      { "channel:staging": JSON.stringify({ paused: true }) },
      { "bundle:staging": JSON.stringify({ paused: true }) },
      { "bundle-revoked:staging": JSON.stringify([200]) },
    ];
    for (const config of tauriSwitches) {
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
    const nativeSwitches: Record<string, string>[] = [
      { "native:production": '{"paused":true}' },
      { "native:production": '{"rollout":0}' },
      { "native:production": "not json" },
      { "native-revoked:production": "[200]" },
    ];
    for (const config of nativeSwitches) {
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

// Contract tests for ND-5 (specs/native-distribution.md, AC6): publishing a Moduo Native build to
// R2. The immutable files go first, under native/<channel>/builds/<build>/, and the channel
// pointer native/<channel>/latest.json last, only ever forward. After the upload, the live
// update server must offer the build, answer every file and redirect latest to its .dmg.

import { describe, expect, it } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  type Bucket,
  currentBuild,
  DMG,
  mayWithhold,
  parsePointer,
  pointerJson,
  postPublishChecks,
  publish,
  publishPlan,
  type Put,
  r2Missing,
  shouldPublish,
  zipName,
} from "./native-publish";

const ARCHS = ["aarch64", "x86_64"];
const ORIGIN = "https://updates.example";

/** A build folder as the build job leaves it: zips, dmg, manifests and signatures. */
function buildDir(build: number, channel = "staging"): string {
  const dir = mkdtempSync(path.join(tmpdir(), "native-publish-"));
  writeFileSync(path.join(dir, DMG), "dmg");
  for (const arch of ARCHS) {
    writeFileSync(path.join(dir, zipName(arch)), `zip-${arch}`);
    writeFileSync(path.join(dir, `manifest-${arch}.json`), manifestText(build, arch, channel));
    writeFileSync(path.join(dir, `manifest-${arch}.sig`), `sig-${arch}\n`);
  }
  return dir;
}

function manifestText(build: number, arch: string, channel = "staging"): string {
  return JSON.stringify({
    kind: "moduo-native-app",
    schema: 1,
    channel,
    target: "darwin",
    arch,
    build,
    version: "2026.1211.0-rc.9",
    gitSha: "0123abc",
    file: zipName(arch),
    size: 7,
    sha256: "0".repeat(64),
    minOs: "14.0",
    keyId: "5851ec8b",
  });
}

/** An in-memory bucket that records every write in order. */
function fakeBucket(objects: Record<string, string> = {}, failGet = false) {
  const writes: Put[] = [];
  const bucket: Bucket = {
    async get(key) {
      if (failGet) throw new Error("network down");
      return objects[key] ?? null;
    },
    async put(p) {
      writes.push(p);
      objects[p.key] = p.body ?? `file:${p.file}`;
    },
  };
  return { bucket, writes, objects };
}

describe("pointer", () => {
  it("reads {build: N} and refuses anything else", () => {
    expect(parsePointer('{"build":1765400000}')).toBe(1765400000);
    for (const bad of [
      "",
      "{",
      "[]",
      '{"build":"1"}',
      '{"build":0}',
      '{"build":-3}',
      '{"build":1.5}',
      "null",
    ]) {
      expect(() => parsePointer(bad)).toThrow();
    }
  });

  it("writes exactly what the update server reads", () => {
    expect(pointerJson(1765400000)).toBe('{"build":1765400000}');
  });
});

describe("never moves the pointer backwards", () => {
  it("publishes only a build newer than the pointer", () => {
    expect(shouldPublish(null, 200)).toBe(true);
    expect(shouldPublish(199, 200)).toBe(true);
    expect(shouldPublish(200, 200)).toBe(false);
    expect(shouldPublish(201, 200)).toBe(false);
  });

  it("an older or equal build writes nothing at all", async () => {
    for (const current of [200, 300]) {
      const { bucket, writes } = fakeBucket({
        "native/staging/latest.json": pointerJson(current),
      });
      const result = await publish({
        bucket,
        dir: buildDir(200),
        channel: "staging",
        archs: ARCHS,
      });
      expect(result).toEqual({ published: false, build: 200, current });
      expect(writes).toEqual([]);
    }
  });

  it("a newer build moves it forward, pointer last", async () => {
    const { bucket, writes, objects } = fakeBucket({
      "native/staging/latest.json": pointerJson(100),
    });
    const result = await publish({ bucket, dir: buildDir(200), channel: "staging", archs: ARCHS });
    expect(result).toEqual({ published: true, build: 200, current: 100 });
    expect(writes.at(-1)?.key).toBe("native/staging/latest.json");
    expect(objects["native/staging/latest.json"]).toBe(pointerJson(200));
    expect(writes.slice(0, -1).every((w) => w.key.startsWith("native/staging/builds/200/"))).toBe(
      true,
    );
  });

  it("publishes the first build of a channel", async () => {
    const { bucket, writes } = fakeBucket();
    const result = await publish({ bucket, dir: buildDir(200), channel: "staging", archs: ARCHS });
    expect(result.published).toBe(true);
    expect(writes.at(-1)?.key).toBe("native/staging/latest.json");
  });

  it("stops without writing when the pointer can't be read or holds garbage", async () => {
    const failing = fakeBucket({}, true);
    await expect(
      publish({ bucket: failing.bucket, dir: buildDir(200), channel: "staging", archs: ARCHS }),
    ).rejects.toThrow();
    expect(failing.writes).toEqual([]);
    const garbage = fakeBucket({ "native/staging/latest.json": "{" });
    await expect(
      publish({ bucket: garbage.bucket, dir: buildDir(200), channel: "staging", archs: ARCHS }),
    ).rejects.toThrow();
    expect(garbage.writes).toEqual([]);
  });

  it("refuses manifests that disagree on the build, the channel or the file", async () => {
    const dir = buildDir(200);
    writeFileSync(path.join(dir, "manifest-x86_64.json"), manifestText(201, "x86_64"));
    const { bucket, writes } = fakeBucket();
    await expect(publish({ bucket, dir, channel: "staging", archs: ARCHS })).rejects.toThrow(
      /build/,
    );
    expect(writes).toEqual([]);
    const other = fakeBucket();
    await expect(
      publish({
        bucket: other.bucket,
        dir: buildDir(200, "production"),
        channel: "staging",
        archs: ARCHS,
      }),
    ).rejects.toThrow(/channel/);
    expect(other.writes).toEqual([]);
  });
});

describe("publishPlan", () => {
  it("lists every file once, immutable and typed, then the pointer, no-store", () => {
    const dir = buildDir(200);
    const plan = publishPlan({ dir, channel: "staging", build: 200, archs: ARCHS });
    const prefix = "native/staging/builds/200/";
    expect(plan.map((p) => p.key)).toEqual([
      `${prefix}Moduo-Native_aarch64.zip`,
      `${prefix}Moduo-Native_x86_64.zip`,
      `${prefix}Moduo-Native.dmg`,
      `${prefix}manifest-aarch64.sig`,
      `${prefix}manifest-x86_64.sig`,
      `${prefix}manifest-aarch64.json`,
      `${prefix}manifest-x86_64.json`,
      "native/staging/latest.json",
    ]);
    const pointer = plan.at(-1)!;
    expect(pointer.body).toBe(pointerJson(200));
    expect(pointer.cacheControl).toBe("no-store");
    expect(pointer.contentType).toBe("application/json");
    for (const p of plan.slice(0, -1)) {
      expect(p.cacheControl).toBe("public, max-age=31536000, immutable");
      expect(p.file && path.isAbsolute(p.file)).toBe(true);
    }
    const type = (suffix: string) => plan.find((p) => p.key.endsWith(suffix))?.contentType;
    expect(type(".zip")).toBe("application/zip");
    expect(type(".dmg")).toBe("application/x-apple-diskimage");
    expect(type(".json")).toBe("application/json");
    expect(type(".sig")).toBe("text/plain; charset=utf-8");
  });

  it("refuses a build folder with a file missing", () => {
    const dir = buildDir(200);
    writeFileSync(path.join(dir, "manifest-x86_64.sig"), "");
    expect(() => publishPlan({ dir, channel: "staging", build: 200, archs: ARCHS })).toThrow(
      /manifest-x86_64\.sig/,
    );
  });
});

describe("r2Missing", () => {
  it("tells a missing object from any other failure", () => {
    expect(r2Missing("✘ [ERROR] The specified key does not exist.")).toBe(true);
    expect(r2Missing("NoSuchKey")).toBe(true);
    expect(r2Missing("Object not found (10007)")).toBe(true);
    expect(r2Missing("Authentication error [code: 10000]")).toBe(false);
    expect(r2Missing("fetch failed")).toBe(false);
  });
});

/** A fake update server answering from an R2-like map, as infra/update-server does. */
function fakeServer(objects: Record<string, string>, opts: { paused?: boolean } = {}) {
  const calls: string[] = [];
  const fetcher = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    calls.push(`${method} ${url.pathname}${url.search}`);
    const parts = url.pathname.split("/").filter(Boolean);
    const pointer = objects["native/staging/latest.json"];
    const current = pointer ? (JSON.parse(pointer) as { build: number }).build : null;
    if (parts[0] === "native" && parts.length === 4) {
      if (opts.paused || current === null) return new Response(null, { status: 204 });
      const arch = parts[3]!;
      const m = objects[`native/staging/builds/${current}/manifest-${arch}.json`];
      const s = objects[`native/staging/builds/${current}/manifest-${arch}.sig`];
      if (!m || !s || current <= Number(url.searchParams.get("build")))
        return new Response(null, { status: 204 });
      return Response.json({
        status: "update",
        build: current,
        version: "2026.1211.0-rc.9",
        manifest: m,
        signature: s.trim(),
        url: `${ORIGIN}/download/native/staging/builds/${current}/${zipName(arch)}`,
      });
    }
    if (parts[0] === "download" && parts[3] === "latest") {
      if (current === null) return new Response(null, { status: 404 });
      return new Response(null, {
        status: 302,
        headers: { location: `${ORIGIN}/download/native/staging/builds/${current}/${DMG}` },
      });
    }
    if (parts[0] === "download" && parts[3] === "builds") {
      const key = parts.slice(1).join("/");
      return new Response(null, { status: key in objects ? 200 : 404 });
    }
    return new Response(null, { status: 404 });
  };
  return { fetcher, calls };
}

async function published(build: number) {
  const dir = buildDir(build);
  const { bucket, objects } = fakeBucket();
  await publish({ bucket, dir, channel: "staging", archs: ARCHS });
  // The fake bucket stores file paths for files; the server only needs to know they exist,
  // and the manifests and signatures as text.
  for (const arch of ARCHS) {
    objects[`native/staging/builds/${build}/manifest-${arch}.json`] = manifestText(build, arch);
    objects[`native/staging/builds/${build}/manifest-${arch}.sig`] = `sig-${arch}\n`;
  }
  return { dir, objects };
}

const noSleep = async () => {};

describe("post-publish checks", () => {
  it("pass when the server offers the build, every file answers and latest redirects to it", async () => {
    const { dir, objects } = await published(200);
    const { fetcher, calls } = fakeServer(objects);
    const r = await postPublishChecks({
      origin: ORIGIN,
      channel: "staging",
      dir,
      archs: ARCHS,
      fetch: fetcher,
      sleep: noSleep,
    });
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    for (const arch of ARCHS) {
      expect(calls.some((c) => c.startsWith(`GET /native/staging/darwin/${arch}?build=`))).toBe(
        true,
      );
    }
    for (const f of [
      DMG,
      zipName("aarch64"),
      zipName("x86_64"),
      "manifest-aarch64.json",
      "manifest-x86_64.sig",
    ]) {
      expect(calls).toContain(`HEAD /download/native/staging/builds/200/${f}`);
    }
    expect(calls).toContain(`GET /download/native/staging/latest/${DMG}`);
  });

  it("fail when a file is missing on the server", async () => {
    const { dir, objects } = await published(200);
    delete objects[`native/staging/builds/200/${zipName("x86_64")}`];
    const { fetcher } = fakeServer(objects);
    const r = await postPublishChecks({
      origin: ORIGIN,
      channel: "staging",
      dir,
      archs: ARCHS,
      fetch: fetcher,
      sleep: noSleep,
    });
    expect(r.errors.join("\n")).toContain(zipName("x86_64"));
  });

  it("fail when the server offers another manifest than the one published", async () => {
    const { dir, objects } = await published(200);
    objects["native/staging/builds/200/manifest-aarch64.json"] = manifestText(
      200,
      "aarch64",
    ).replace("rc.9", "rc.8");
    const { fetcher } = fakeServer(objects);
    const r = await postPublishChecks({
      origin: ORIGIN,
      channel: "staging",
      dir,
      archs: ARCHS,
      fetch: fetcher,
      sleep: noSleep,
    });
    expect(r.errors.join("\n")).toMatch(/aarch64/);
  });

  it("fail when latest points at another build and the pointer never arrives", async () => {
    const { dir, objects } = await published(200);
    objects["native/staging/latest.json"] = pointerJson(150);
    const { fetcher } = fakeServer(objects);
    const r = await postPublishChecks({
      origin: ORIGIN,
      channel: "staging",
      dir,
      archs: ARCHS,
      fetch: fetcher,
      sleep: noSleep,
    });
    expect(r.errors.length).toBeGreaterThan(0);
  });

  it("only warn when a newer build already took the channel", async () => {
    const { dir } = await published(200);
    const newer = await published(300);
    const { fetcher } = fakeServer(newer.objects);
    const r = await postPublishChecks({
      origin: ORIGIN,
      channel: "staging",
      dir,
      archs: ARCHS,
      fetch: fetcher,
      sleep: noSleep,
    });
    expect(r.errors).toEqual([]);
    expect(r.warnings.join("\n")).toContain("300");
  });

  it("only warn when the channel is paused or rolled out to 0% (204)", async () => {
    const { dir, objects } = await published(200);
    const { fetcher } = fakeServer(objects, { paused: true });
    const r = await postPublishChecks({
      origin: ORIGIN,
      channel: "staging",
      dir,
      archs: ARCHS,
      fetch: fetcher,
      sleep: noSleep,
    });
    expect(r.errors).toEqual([]);
    expect(r.warnings.join("\n")).toMatch(/204/);
  });
});

describe("currentBuild", () => {
  it("reads the channel's build from the latest redirect, null when nothing is published", async () => {
    const { objects } = await published(200);
    expect(
      await currentBuild({
        origin: ORIGIN,
        channel: "staging",
        fetch: fakeServer(objects).fetcher,
      }),
    ).toBe(200);
    expect(
      await currentBuild({ origin: ORIGIN, channel: "staging", fetch: fakeServer({}).fetcher }),
    ).toBeNull();
  });

  it("throws on anything but a redirect or a 404", async () => {
    const broken = async () => new Response("oops", { status: 503 });
    await expect(
      currentBuild({ origin: ORIGIN, channel: "staging", fetch: broken }),
    ).rejects.toThrow();
  });
});

// ND-5 review (validator, 2026-12-11): a 204 the channel's settings don't explain is a failed
// publish, since the server answers 204 for a manifest or signature it can't read too.
describe("post-publish checks with the channel's settings", () => {
  it("fail on a 204 when the channel is neither paused nor partly rolled out", async () => {
    const { dir, objects } = await published(200);
    const { fetcher } = fakeServer(objects, { paused: true });
    for (const config of [null, '{"rollout":100,"paused":false}', "{}"]) {
      const r = await postPublishChecks({
        origin: ORIGIN,
        channel: "staging",
        dir,
        archs: ARCHS,
        fetch: fetcher,
        sleep: noSleep,
        channelConfig: config,
      });
      expect(r.errors.join("\n")).toMatch(/204/);
    }
  });

  it("only warn on a 204 when the channel is paused, partly rolled out or unreadable", async () => {
    const { dir, objects } = await published(200);
    const { fetcher } = fakeServer(objects, { paused: true });
    for (const config of ['{"paused":true}', '{"rollout":0}', '{"rollout":40}', "{"]) {
      const r = await postPublishChecks({
        origin: ORIGIN,
        channel: "staging",
        dir,
        archs: ARCHS,
        fetch: fetcher,
        sleep: noSleep,
        channelConfig: config,
      });
      expect(r.errors).toEqual([]);
      expect(r.warnings.join("\n")).toMatch(/204/);
    }
  });

  it("mayWithhold reads the settings as the server does", () => {
    expect(mayWithhold(null)).toBe(false);
    expect(mayWithhold('{"rollout":100}')).toBe(false);
    expect(mayWithhold('{"rollout":99}')).toBe(true);
    expect(mayWithhold('{"paused":true}')).toBe(true);
    expect(mayWithhold('{"rollout":"100"}')).toBe(true);
    expect(mayWithhold("nope")).toBe(true);
  });

  it("r2Missing reads only R2's own wording as a missing pointer", () => {
    expect(r2Missing("bash: wrangler: command not found")).toBe(false);
    expect(r2Missing("npm error 404 Not Found - GET https://registry.npmjs.org/wrangler")).toBe(
      false,
    );
  });
});

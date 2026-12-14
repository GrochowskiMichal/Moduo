// Shared fixtures for the update-server suites: an in-memory R2 bucket, a KV map and a Tauri manifest.
import { type Bucket, type Env, handle, type StoredObject } from "./server";

/** In-memory stand-in for the R2 binding. */
export function memoryBucket(files: Record<string, string>): Bucket {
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

export const BASE = "https://updates.test";
export const manifest = (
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

export function setup({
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

export const STAGING = {
  "desktop/staging/latest.json": manifest("1.1.0-rc.12"),
  "desktop/production/latest.json": manifest("1.1.0"),
};

// SF-3: the desktop shell's NATIVE_API must be bumped whenever what the UI can
// call changes (commands, capabilities, plugins). native-api.lock holds a hash
// of that surface; this test fails when the hash moves without a bump.

import { describe, expect, test } from "bun:test";

import {
  checkLock,
  readLock,
  readNativeApi,
  readSurface,
  type ShellSurface,
  surfaceHash,
} from "./native-api";

const real = readSurface();

function withCommand(s: ShellSurface, name: string): ShellSurface {
  return {
    ...s,
    libRs: s.libRs.replace(
      "tauri::generate_handler![",
      `tauri::generate_handler![\n            ${name},`,
    ),
  };
}

describe("native-api lock", () => {
  test("the lock matches this shell", () => {
    const lock = readLock();
    const errors = checkLock({ lock, nativeApi: readNativeApi(), hash: surfaceHash(real) });
    expect(errors).toEqual([]);
  });

  test("changing the command list without bumping NATIVE_API fails", () => {
    const lock = { nativeApi: 1, hash: surfaceHash(real) };
    const changed = surfaceHash(withCommand(real, "commands::bundle::bundle_new_thing"));
    expect(changed).not.toBe(lock.hash);
    const errors = checkLock({ lock, nativeApi: 1, hash: changed });
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join("\n")).toContain("NATIVE_API");
  });

  test("capabilities and plugins are part of the surface", () => {
    const base = surfaceHash(real);
    const name = Object.keys(real.capabilities)[0]!;
    const cap = JSON.parse(real.capabilities[name]!);
    cap.permissions = [...cap.permissions, "core:webview:allow-print"];
    expect(
      surfaceHash({ ...real, capabilities: { ...real.capabilities, [name]: JSON.stringify(cap) } }),
    ).not.toBe(base);

    const extraPlugin = real.libRs.replace(
      ".plugin(tauri_plugin_dialog::init())",
      ".plugin(tauri_plugin_dialog::init())\n        .plugin(tauri_plugin_clipboard_manager::init())",
    );
    expect(extraPlugin).not.toBe(real.libRs);
    expect(surfaceHash({ ...real, libRs: extraPlugin })).not.toBe(base);

    const extraDep = real.cargoToml.replace(
      'tauri-plugin-dialog = "2"',
      'tauri-plugin-dialog = "2"\ntauri-plugin-shell = "2"',
    );
    expect(extraDep).not.toBe(real.cargoToml);
    expect(surfaceHash({ ...real, cargoToml: extraDep })).not.toBe(base);
  });

  test("formatting, comments and unrelated code don't move the hash", () => {
    const base = surfaceHash(real);
    const reformatted = real.libRs
      .replace("tauri::generate_handler![", "tauri::generate_handler![\n            // a note\n")
      .replace("fn show_main_window(", "// unrelated comment\nfn show_main_window(");
    expect(surfaceHash({ ...real, libRs: reformatted })).toBe(base);

    const name = Object.keys(real.capabilities)[0]!;
    const pretty = JSON.stringify(JSON.parse(real.capabilities[name]!), null, 8);
    expect(surfaceHash({ ...real, capabilities: { ...real.capabilities, [name]: pretty } })).toBe(
      base,
    );

    const versionBump = real.cargoToml.replace(
      'tauri-plugin-dialog = "2"',
      'tauri-plugin-dialog = "2.1"',
    );
    expect(surfaceHash({ ...real, cargoToml: versionBump })).toBe(base);
  });

  test("a bump with a refreshed lock passes; a stale or lowered one fails", () => {
    const changed = surfaceHash(withCommand(real, "commands::bundle::bundle_new_thing"));
    expect(
      checkLock({ lock: { nativeApi: 2, hash: changed }, nativeApi: 2, hash: changed }),
    ).toEqual([]);

    const stale = checkLock({
      lock: { nativeApi: 1, hash: surfaceHash(real) },
      nativeApi: 2,
      hash: changed,
    });
    expect(stale.join("\n")).toContain("--write");

    const lowered = checkLock({
      lock: { nativeApi: 3, hash: changed },
      nativeApi: 2,
      hash: changed,
    });
    expect(lowered.length).toBeGreaterThan(0);
  });

  test("reads NATIVE_API from native_api.rs", () => {
    expect(readNativeApi("pub const NATIVE_API: u32 = 7;\n")).toBe(7);
    expect(() => readNativeApi("const OTHER: u32 = 1;")).toThrow();
  });
});

// Pure data + helpers for Settings → About (DF-19i). Kept separate from the
// section component so the copy/links are unit-testable (AC12) and so the
// version/build define lookup lives in one place (also read by Diagnostics,
// DF-19g). No React here.

import { publicConfig } from "../../lib/public-config";
import { buildNumber } from "../../lib/versions";

/** App version — baked from package.json at build time; "0.0.0" in tests/dev. */
export const APP_VERSION: string = (import.meta.env.MODUO_VERSION as string | undefined) ?? "0.0.0";

/** Build id — short git SHA at build time (or a CI-injected value); "dev" otherwise. */
export const APP_BUILD: string = (import.meta.env.MODUO_BUILD as string | undefined) ?? "dev";

/** Desktop (Tauri) shell vs the web build — drives the "check for updates" hint. */
export const IS_DESKTOP = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export type DesktopChannel = "staging" | "production";

const PROD_APP_HOST = "app.moduo.app";

/**
 * Which desktop-installer channel this build advertises in Settings → About.
 * Staging builds set PUBLIC_STAGING_PORTAL; the production desktop build sets
 * PUBLIC_DESKTOP_CHANNEL=production. The production web app is recognised by
 * its host, so it needs no extra Vercel env. Anything else (local dev) → null.
 */
export function resolveDesktopChannel(
  env: { channel?: string; stagingPortal?: string } = {
    channel: publicConfig().desktopChannel,
    stagingPortal: publicConfig().stagingPortal,
  },
  hostname: string | undefined = typeof window !== "undefined"
    ? window.location.hostname
    : undefined,
): DesktopChannel | null {
  if (env.channel === "production") return "production";
  if (env.stagingPortal === "true") return "staging";
  if (hostname === PROD_APP_HOST) return "production";
  return null;
}

export const DESKTOP_CHANNEL: DesktopChannel | null = resolveDesktopChannel();

export type AppEnvironment = DesktopChannel | "development" | "preview";

/**
 * Where this app runs, as analytics and feature flags name it (`environment`,
 * docs/posthog.md): its channel, else this machine (dev server, a local desktop
 * build) as development, else some other host (a Vercel preview) as preview.
 */
export function resolveAppEnvironment(
  channel: DesktopChannel | null = DESKTOP_CHANNEL,
  hostname: string | undefined = typeof window !== "undefined"
    ? window.location.hostname
    : undefined,
): AppEnvironment {
  if (channel) return channel;
  const host = hostname ?? "";
  const local = host === "localhost" || host === "127.0.0.1" || host.endsWith(".localhost");
  return local ? "development" : "preview";
}

/** Staging builds only — drives the STAGING badge on the login page. */
export const IS_STAGING_PORTAL = DESKTOP_CHANNEL === "staging";

// The update server (infra/update-server) redirects `latest/<file>` to the channel's current
// version. The archived GitHub moduo-releases repo holds only frozen bridges for old installs.
const DOWNLOAD_BASE = "https://updates.moduo.app/download/desktop";

export type DesktopDownload = { platform: "mac" | "windows"; label: string; href: string };

/** Signed-in Settings → About installers for a channel (its current version on the update server). */
export function desktopDownloads(channel: DesktopChannel): DesktopDownload[] {
  const base = `${DOWNLOAD_BASE}/${channel}/latest`;
  return [
    {
      platform: "mac",
      label: "Download for Mac",
      href: `${base}/Moduo_universal.dmg`,
    },
    {
      platform: "windows",
      label: "Download for Windows",
      href: `${base}/Moduo_x64-setup.exe`,
    },
  ];
}

export const ABOUT_TAGLINE =
  "Notes, tasks, calendar, email, and contacts — synced across web and desktop, in one window.";

/** One-line storage truth (cloud-first). Surfaced under Storage in About. */
export const ABOUT_STORAGE_LINE = "Cloud sync (Supabase)";

/** Runtime line surfaced under Runtime in About. */
export const ABOUT_RUNTIME_LINE = "Web & desktop (Tauri 2) · React 19";

export type AboutLink = { label: string; href: string; kind: "changelog" | "legal" | "support" };

/** The privacy policy (apps/landing-legacy/privacy.html). */
export const PRIVACY_POLICY_URL = "https://moduo.app/privacy";

/** Every release's notes, newest first (apps/landing-legacy renders it from release-notes/releases.json). */
export const CHANGELOG_URL = "https://moduo.app/changelog";

/**
 * External links shown at the bottom of About. The legal and support pages
 * live on the canonical marketing domain (moduo.app).
 */
export const ABOUT_LINKS: AboutLink[] = [
  { label: "Full changelog", href: CHANGELOG_URL, kind: "changelog" },
  { label: "Privacy", href: PRIVACY_POLICY_URL, kind: "legal" },
  { label: "Terms", href: "https://moduo.app/terms", kind: "legal" },
  { label: "Support", href: "https://moduo.app/support", kind: "support" },
];

/** "1.0.0 · build a1b2c3d" — the compact version string shown in About. */
export function versionLabel(version: string = APP_VERSION, build: string = APP_BUILD): string {
  return `${version} · build ${build}`;
}

export type AboutVersionLine = { label: "Version" | "Build" | "UI"; value: string };

/**
 * The version lines About shows (VER-3, specs/calver.md; replaces SF-5's App/UI pair). Desktop:
 * "Version" is the native shell's, "Build" its build number (calendar versions only, so none for
 * a staging `-rc` or a 1.x shell), and "UI" the running UI's version and build, only when an OTA
 * bundle runs a different version than the shell. On the web, or before the shell's version is
 * read, one "Version" line with the build id.
 */
export function aboutVersionLines(input: {
  desktop: boolean;
  shell: string | null;
  ui: string;
  build: string;
}): AboutVersionLine[] {
  const ui = versionLabel(input.ui, input.build);
  if (!input.desktop || !input.shell) return [{ label: "Version", value: ui }];
  const lines: AboutVersionLine[] = [{ label: "Version", value: input.shell }];
  const build = buildNumber(input.shell);
  if (build) lines.push({ label: "Build", value: build });
  if (input.ui !== input.shell) lines.push({ label: "UI", value: ui });
  return lines;
}

/** The version `min_build` compares (TV-D8): the running UI's, which OTA bundles update, not the shell's. */
export function minBuildCurrentVersion(): string {
  return APP_VERSION;
}

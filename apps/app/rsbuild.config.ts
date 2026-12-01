import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { defineConfig } from "@rsbuild/core";
import { pluginReact } from "@rsbuild/plugin-react";
import { pluginTailwindcss } from "@rsbuild/plugin-tailwindcss";
import { devtools } from "@tanstack/devtools-rspack";

function readLocalEnvValue(name: string): string {
  // .env.local lives at the repo root (scripts/local/env.ts writes it there).
  const localPath = path.resolve(__dirname, "../../.env.local");
  if (fs.existsSync(localPath)) {
    const text = fs.readFileSync(localPath, "utf8");
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const idx = line.indexOf("=");
      if (idx <= 0) continue;
      const key = line.slice(0, idx).trim();
      if (key !== name) continue;
      return line
        .slice(idx + 1)
        .trim()
        .replace(/^"(.*)"$/, "$1")
        .replace(/^'(.*)'$/, "$1");
    }
  }
  // Fall back to process.env so CI builds work without .env.local
  return process.env[name] ?? "";
}

const alphaVantageKey = readLocalEnvValue("PUBLIC_ALPHA_VANTAGE_API_KEY");
const finnhubKey = readLocalEnvValue("PUBLIC_FINNHUB_API_KEY");
const marketstackKey = readLocalEnvValue("PUBLIC_MARKETSTACK_API_KEY");
const supabaseUrl = readLocalEnvValue("PUBLIC_SUPABASE_URL");
const supabasePublishableKey = readLocalEnvValue("PUBLIC_SUPABASE_PUBLISHABLE_KEY");
const stripePublishableKey = readLocalEnvValue("PUBLIC_STRIPE_PUBLISHABLE_KEY");
const stripePriceProMonthly = readLocalEnvValue("PUBLIC_STRIPE_PRICE_PRO_MONTHLY");
const stripePriceProYearly = readLocalEnvValue("PUBLIC_STRIPE_PRICE_PRO_YEARLY");
const stripePriceTeamMonthly = readLocalEnvValue("PUBLIC_STRIPE_PRICE_TEAM_MONTHLY");
const stripePriceTeamYearly = readLocalEnvValue("PUBLIC_STRIPE_PRICE_TEAM_YEARLY");
// PostHog — disabled until needed; leave empty so analytics.ts is a no-op
const posthogKey = readLocalEnvValue("PUBLIC_POSTHOG_KEY");
const posthogHost = readLocalEnvValue("PUBLIC_POSTHOG_HOST");
// Web Push (TV-D12): the VAPID public key browsers subscribe with. Optional; unset = browser notifications show as unavailable.
const vapidPublicKey = readLocalEnvValue("PUBLIC_VAPID_PUBLIC_KEY");
// Deployed web origin for public share links (NO-9b). On web, window.location
// .origin is used when unset; desktop (tauri://) needs this to point at the
// deployed web app so a shared /p/<token> link resolves.
const publicWebOrigin = readLocalEnvValue("PUBLIC_WEB_ORIGIN");

// Staging portal — build-time fallback; hosted staging gets it from the edge
// config (STAGING_PORTAL in apps/app/wrangler.jsonc). Adds download buttons (Mac .dmg / Windows .exe) to the auth page.
const stagingPortal = readLocalEnvValue("PUBLIC_STAGING_PORTAL");
// Production desktop build — set to "production" to advertise the prod installers.
const desktopChannel = readLocalEnvValue("PUBLIC_DESKTOP_CHANNEL");

// MODUO_TARGET: "web" for web builds, "desktop" for Tauri builds (default).
const target = (process.env.MODUO_TARGET as string | undefined) ?? "desktop";
const isWeb = target === "web";
// The desktop bundle runs only in the shell's own engine (WKWebView on macOS 14+,
// i.e. Safari 17, and WebView2 on Windows), so it compiles for the `desktop` env in
// package.json's browserslist (Rsbuild only resolves the NODE_ENV env itself, so it is
// passed as an override). Web keeps Rsbuild's default targets.
const desktopBrowserslist: string[] = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "package.json"), "utf8"),
).browserslist.desktop;

// App version + build id surfaced in Settings → About (DF-19i) and Diagnostics
// (DF-19g). Version comes from the VERSION file; the build id is the short git
// SHA (CI may override with MODUO_BUILD) and degrades to "dev" when git isn't
// available.
function readAppVersion(): string {
  // Release builds inject the channel's version: the web one from the deploy
  // workflows (VERSION, plus -rc off production), the desktop one from the same value the
  // workflow stamps into tauri.conf.json, so About and the updater agree.
  const injected = process.env.MODUO_VERSION?.trim();
  if (injected) return injected;
  try {
    return fs.readFileSync(path.resolve(__dirname, "../../VERSION"), "utf8").trim() || "0.0.0";
  } catch {
    return "0.0.0";
  }
}
function readBuildId(): string {
  const injected = process.env.MODUO_BUILD?.trim();
  if (injected) return injected;
  try {
    // Silence git's fatal-message on the no-repo path; the catch handles it.
    return (
      execSync("git rev-parse --short HEAD", {
        cwd: __dirname,
        stdio: ["ignore", "pipe", "ignore"],
      })
        .toString()
        .trim() || "dev"
    );
  } catch {
    return "dev";
  }
}
const appVersion = readAppVersion();
const appBuild = readBuildId();

const tauriStub = path.resolve(__dirname, "src/lib/tauri-api-stub.ts");

export default defineConfig({
  // React Compiler: Rules-of-React violations show as build warnings, not errors, so
  // watch the dev terminal after adding a library. It breaks Legend State's `use$`.
  plugins: [pluginReact({ reactCompiler: true }), pluginTailwindcss()],
  source: {
    entry: {
      index: "./src/main.tsx",
    },
    define: {
      "import.meta.env.PUBLIC_ALPHA_VANTAGE_API_KEY": JSON.stringify(alphaVantageKey),
      "import.meta.env.PUBLIC_FINNHUB_API_KEY": JSON.stringify(finnhubKey),
      "import.meta.env.PUBLIC_MARKETSTACK_API_KEY": JSON.stringify(marketstackKey),
      "import.meta.env.PUBLIC_SUPABASE_URL": JSON.stringify(supabaseUrl),
      "import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(supabasePublishableKey),
      "import.meta.env.MODUO_TARGET": JSON.stringify(target),
      // MODUO_DEVTOOLS=0 keeps the dev-only TanStack Devtools off (main.tsx).
      "import.meta.env.MODUO_DEVTOOLS": JSON.stringify(process.env.MODUO_DEVTOOLS ?? "1"),
      "import.meta.env.MODUO_VERSION": JSON.stringify(appVersion),
      "import.meta.env.MODUO_BUILD": JSON.stringify(appBuild),
      // The OTA bundle's build number (SF-3 `bundle_ack`); SF-4 sets it.
      "import.meta.env.MODUO_BUNDLE_BUILD": JSON.stringify(process.env.MODUO_BUNDLE_BUILD ?? ""),
      "import.meta.env.PUBLIC_STRIPE_PUBLISHABLE_KEY": JSON.stringify(stripePublishableKey),
      "import.meta.env.PUBLIC_STRIPE_PRICE_PRO_MONTHLY": JSON.stringify(stripePriceProMonthly),
      "import.meta.env.PUBLIC_STRIPE_PRICE_PRO_YEARLY": JSON.stringify(stripePriceProYearly),
      "import.meta.env.PUBLIC_STRIPE_PRICE_TEAM_MONTHLY": JSON.stringify(stripePriceTeamMonthly),
      "import.meta.env.PUBLIC_STRIPE_PRICE_TEAM_YEARLY": JSON.stringify(stripePriceTeamYearly),
      "import.meta.env.PUBLIC_POSTHOG_KEY": JSON.stringify(posthogKey),
      "import.meta.env.PUBLIC_POSTHOG_HOST": JSON.stringify(posthogHost),
      "import.meta.env.PUBLIC_VAPID_PUBLIC_KEY": JSON.stringify(vapidPublicKey),
      "import.meta.env.PUBLIC_WEB_ORIGIN": JSON.stringify(publicWebOrigin),
      "import.meta.env.PUBLIC_STAGING_PORTAL": JSON.stringify(stagingPortal),
      "import.meta.env.PUBLIC_DESKTOP_CHANNEL": JSON.stringify(desktopChannel),
      "globalThis.__PUBLIC_ALPHA_VANTAGE_API_KEY__": JSON.stringify(alphaVantageKey),
      "globalThis.__PUBLIC_FINNHUB_API_KEY__": JSON.stringify(finnhubKey),
      "globalThis.__PUBLIC_MARKETSTACK_API_KEY__": JSON.stringify(marketstackKey),
      "globalThis.__MODUO_TARGET__": JSON.stringify(target),
    },
  },
  html: {
    template: "./index.html",
  },
  tools: {
    // TanStack Devtools (TS-1): source links and console helpers in dev only;
    // production builds never load the plugin or the panel (src/main.tsx).
    rspack: (_config, { isDev, prependPlugins }) => {
      if (isDev) prependPlugins(devtools());
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname),
      "@contracts": path.resolve(__dirname, "../../supabase/functions/_shared/contracts"),
      "@email": path.resolve(__dirname, "../../supabase/functions/_shared/email"),
      // In web builds, replace Tauri packages with stubs so the runtime
      // is never bundled into the web output.
      ...(isWeb
        ? {
            "@tauri-apps/api/core": tauriStub,
            "@tauri-apps/plugin-updater": path.resolve(
              __dirname,
              "src/lib/tauri-plugin-updater-stub.ts",
            ),
            "@tauri-apps/plugin-process": path.resolve(
              __dirname,
              "src/lib/tauri-plugin-process-stub.ts",
            ),
            "@tauri-apps/plugin-notification": path.resolve(
              __dirname,
              "src/lib/tauri-plugin-notification-stub.ts",
            ),
          }
        : {}),
    },
  },
  server: {
    host: "0.0.0.0",
    // Honor an externally assigned port (e.g. the Claude preview harness sets
    // PORT with autoPort); default stays 8081 for the normal dev scripts.
    port: process.env.PORT ? Number(process.env.PORT) : 8081,
    strictPort: true,
  },
  output: {
    // MODUO_SOURCEMAP=1 emits .map files for bundle attribution (Rsbuild 2 has
    // no webpack analyzer); release builds leave it off.
    ...(process.env.MODUO_SOURCEMAP ? { sourceMap: { js: "source-map" as const } } : {}),
    distPath: {
      root: isWeb ? "dist/web" : "dist",
    },
    ...(isWeb ? {} : { overrideBrowserslist: desktopBrowserslist }),
  },
  performance: {
    // Reuse the previous compile on the next dev or production build.
    // The target is part of the cache key so a web build cannot be reused
    // as the desktop bundle (nor one compiled for other browser targets).
    buildCache: {
      cacheDigest: [target, ...(isWeb ? [] : desktopBrowserslist)],
    },
    // Fetch route chunks in the background so the next screen opens from
    // cache. On desktop the files are already local; on web this is idle
    // bandwidth after the first paint.
    // Geist 400/500 are the first-paint faces: preload them (as="font" with
    // crossorigin) so text does not wait for the stylesheet to be parsed.
    preload: {
      type: "all-assets",
      include: [/geist-sans-latin-(?:400|500)-normal\.[0-9a-f]+\.woff2$/],
    },
    prefetch: {
      type: "async-chunks",
      // Except posthog-js: analytics code is fetched only once someone opts in
      // (src/lib/analytics.ts names that chunk). And xterm.js: only the desktop's
      // Watch panel uses it (features/anw/runner/watch-panel.tsx names that chunk).
      // The first pattern is Rsbuild's default.
      exclude: [/\.(?:webmanifest|pdf|txt)$/i, /(?:^|\/)posthog\./, /(?:^|\/)xterm\./, /\.woff2?$/],
    },
  },
});

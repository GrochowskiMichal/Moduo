import { publicConfig } from "../../../lib/public-config";

/**
 * The link a guest can open. The app itself is served from app.moduo.app /
 * app.staging.moduo.app; the address people forward is the public site.
 * Local dev stays on the dev server. The desktop app runs on `tauri://localhost`
 * (macOS) or `http://tauri.localhost` (Windows), which no guest can open, so its
 * build's web origin decides instead.
 */
export function bookingPublicOrigin(
  location: { hostname: string; origin: string },
  configuredWebOrigin: string = publicConfig().webOrigin,
): string {
  const web =
    /^https?:/i.test(location.origin) && location.hostname.toLowerCase() !== "tauri.localhost";
  const host = (web ? location.hostname : hostOf(configuredWebOrigin)).toLowerCase();
  if (host === "localhost" || host === "127.0.0.1")
    return web ? location.origin : configuredWebOrigin.replace(/\/+$/, "");
  if (host.includes("staging")) return "https://staging.moduo.app";
  return "https://moduo.app";
}

function hostOf(origin: string): string {
  try {
    return new URL(origin).hostname;
  } catch {
    return "";
  }
}

export function bookingPublicUrl(
  slug: string,
  location: { hostname: string; origin: string },
): string {
  return `${bookingPublicOrigin(location)}/book/${slug}`;
}

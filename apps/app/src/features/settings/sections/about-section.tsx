import { Apple, MonitorDown, RefreshCw } from "lucide-react";
import { Fragment, useEffect, useState } from "react";

import { Button } from "../../../components/ui/button";
import { Eyebrow } from "../../../components/ui/eyebrow";
import { useAuth } from "../../../providers/auth-provider";
import { UpdateBanner } from "../../updater/update-banner";
import { useUpdater } from "../../updater/use-updater";
import { ReleaseHistory } from "../../whats-new/release-history";
import {
  ABOUT_LINKS,
  ABOUT_RUNTIME_LINE,
  ABOUT_STORAGE_LINE,
  ABOUT_TAGLINE,
  aboutVersionLines,
  APP_BUILD,
  APP_VERSION,
  DESKTOP_CHANNEL,
  desktopDownloads,
  IS_DESKTOP,
} from "../about";
import { SettingsSectionShell } from "./section-shell";

/** The native shell's version on desktop (it can trail the UI's once bundles apply); else null. */
function useShellVersion(): string | null {
  const [shell, setShell] = useState<string | null>(null);
  useEffect(() => {
    if (!IS_DESKTOP) return;
    let cancelled = false;
    void import("@tauri-apps/api/app")
      .then(({ getVersion }) => getVersion())
      .then((version) => {
        if (!cancelled) setShell(version);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  return shell;
}

/** About's version labels: fixed chrome, written out so the small-caps check can read them. */
function VersionLabel({ label, className }: { label: string; className?: string }) {
  if (label === "App") {
    return (
      <Eyebrow as="dt" className={className}>
        App
      </Eyebrow>
    );
  }
  if (label === "UI") {
    return (
      <Eyebrow as="dt" className={className}>
        UI
      </Eyebrow>
    );
  }
  return (
    <Eyebrow as="dt" className={className}>
      Version
    </Eyebrow>
  );
}

export function AboutSection() {
  const { runtime } = useAuth();
  // checkOnMount=false: auto-check happens at app launch via the top-level
  // mount in app-chrome; here the user explicitly presses "Check for updates".
  const { state: updaterState, check, downloadAndInstall, relaunch } = useUpdater(false);
  const versionLines = aboutVersionLines({
    desktop: IS_DESKTOP,
    shell: useShellVersion(),
    ui: APP_VERSION,
    build: APP_BUILD,
  });

  const openExternal = (href: string) => (event: React.MouseEvent<HTMLAnchorElement>) => {
    // Desktop must hand off to the system browser (a webview target=_blank
    // won't); web routes through the same helper (window.open with noopener).
    if (runtime) {
      event.preventDefault();
      void runtime.window.openExternalUrl(href);
    }
  };

  return (
    <SettingsSectionShell title="About" description="Moduo — a cloud-first workspace.">
      <section className="rounded-lg border border-border bg-card p-6">
        <h3 className="font-display text-lg text-foreground">moduo</h3>
        <p className="mt-1 text-sm text-muted-foreground">{ABOUT_TAGLINE}</p>

        <dl className="mt-5 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div>
            {versionLines.map((line, index) => (
              <Fragment key={line.label}>
                <VersionLabel label={line.label} className={index > 0 ? "mt-3" : undefined} />
                <dd className="mt-1 text-foreground">{line.value}</dd>
              </Fragment>
            ))}

            {IS_DESKTOP ? (
              <>
                {/* Check for updates button — only shown when not already in a
                    downloading / ready / error state that the banner handles */}
                {updaterState.phase === "idle" || updaterState.phase === "checking" ? (
                  <button
                    onClick={() => void check()}
                    disabled={updaterState.phase === "checking"}
                    className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline disabled:cursor-wait disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 rounded-sm"
                  >
                    {updaterState.phase === "checking" ? (
                      <RefreshCw className="h-3 w-3 animate-spin" aria-hidden />
                    ) : (
                      <RefreshCw className="h-3 w-3" aria-hidden />
                    )}
                    {updaterState.phase === "checking" ? "Checking…" : "Check for updates"}
                  </button>
                ) : null}

                <UpdateBanner
                  state={updaterState}
                  onCheck={() => void check()}
                  onDownload={() => void downloadAndInstall()}
                  onRestart={() => void relaunch()}
                />
              </>
            ) : null}
          </div>
          <div>
            <Eyebrow as="dt">Storage</Eyebrow>
            <dd className="mt-1 text-foreground">{ABOUT_STORAGE_LINE}</dd>
          </div>
          <div>
            <Eyebrow as="dt">Runtime</Eyebrow>
            <dd className="mt-1 text-foreground">{ABOUT_RUNTIME_LINE}</dd>
          </div>
        </dl>

        <div className="mt-6 border-t border-border pt-4">
          <ReleaseHistory />
        </div>

        {DESKTOP_CHANNEL ? (
          <div className="mt-6 border-t border-border pt-4">
            <Eyebrow className="mb-2">Desktop app</Eyebrow>
            <p className="mb-3 text-sm text-muted-foreground">
              Current {DESKTOP_CHANNEL} installers. Installed copies update themselves.
            </p>
            <div className="flex flex-wrap gap-2">
              {desktopDownloads(DESKTOP_CHANNEL).map((download) => (
                <Button key={download.href} asChild variant="outline" size="sm">
                  <a
                    href={download.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={openExternal(download.href)}
                  >
                    {download.platform === "mac" ? (
                      <Apple aria-hidden />
                    ) : (
                      <MonitorDown aria-hidden />
                    )}
                    {download.label}
                  </a>
                </Button>
              ))}
            </div>
          </div>
        ) : null}

        <nav
          aria-label="About links"
          className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-4"
        >
          {ABOUT_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={openExternal(link.href)}
              className="text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 rounded-sm"
            >
              {link.label}
            </a>
          ))}
        </nav>
      </section>
    </SettingsSectionShell>
  );
}

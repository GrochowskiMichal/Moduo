import { Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { ChevronsLeft, ChevronsRight, Pencil, Plus } from "lucide-react";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { useUploadQueueBoot } from "@/features/attachments/hooks/use-attachments";
import { useFlags, useFlagsSync } from "@/hooks/use-flag";

import { ensureProfileAvatar } from "../../features/branding/profile-avatar";
import { useChatTab } from "../../features/chat/shell/chat-tab";
import {
  DASHBOARD_EDIT_CHANGED_EVENT,
  DASHBOARD_PAGER_EVENT,
  type DashboardPagerInfo,
  dispatchDashboardOpenGallery,
  dispatchDashboardPageAction,
  dispatchDashboardToggleEdit,
} from "../../features/dashboard/edit-mode-events";
import { PageDots } from "../../features/dashboard/ui/page-dots";
import { EmailDueWebSweep } from "../../features/email/hooks/use-email-due-web-sweep";
import { useMailBadge } from "../../features/email/store/use-mail-store";
import {
  dropOpenIntentUnless,
  forgetFirstVisitRequests,
  moduleForPath,
  noteOpenedOnPurposeAt,
  requestShowMeAround,
} from "../../features/first-visit/first-visit";
import { offersShowMeAround } from "../../features/first-visit/registry";
import { FocusRunFollower } from "../../features/focus/focus-run-follower";
import { useFocusTimeSaver } from "../../features/focus/use-focus-time-saver";
import {
  dispatchLayoutPanelsApply,
  type FeatureLayoutKey,
  LAYOUT_PANELS_SET_EVENT,
  type LayoutPanelsApplyDetail,
  readPanelsMap,
  routeToFeatureLayout,
  writePanelsMap,
} from "../../features/layout/panel-events";
import { PROFILE_UPDATED_EVENT } from "../../features/profile/profile-storage";
import { dispatchOpenSettings, isSettingsSectionId } from "../../features/settings/settings-events";
import { SettingsModal } from "../../features/settings/settings-modal";
import { SoundspaceLifetime } from "../../features/soundspace/ui/soundspace-lifetime";
import { ReferencesProvider } from "../../features/spine/references/provider";
import { UpdateOnLaunch } from "../../features/updater/update-on-launch";
import { WhatsNewOnLaunch } from "../../features/whats-new/whats-new-on-launch";
import {
  ENTITY_OPEN_EVENT,
  entityOpenTarget,
  markEntityOpenHighlight,
  markEntityOpenIntent,
  recordEntityOpen,
  recordLocationOpen,
} from "../../lib/entity-open";
import { drawsWindowButtons, useAppHotkeys } from "../../lib/hotkeys";
import { initialsOf } from "../../lib/initials";
import { useModuleOrder } from "../../lib/preferences";
import { useGlobalShortcuts, useShortcut } from "../../lib/shortcuts";
import { useAuth } from "../../providers/auth-provider";
import { useWorkspace } from "../../providers/workspace-provider";
import { TrialBanner } from "../trial-banner";
import { Button } from "../ui/button";
import { IconButton } from "../ui/icon-button";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { WorkspaceSwitcher } from "../workspace-switcher";
import { AnalyticsConsentPrompt } from "./analytics-consent-prompt";
import { chromeModuleNavItems } from "./app-chrome-constants";
import { SearchSurface, useNewItemKey } from "./bar/search-surface";
import { CaptureShell } from "./capture-shell";
import { GlobalBottomBar } from "./global-bottom-bar";
import { GlobalShortcutsDialog } from "./global-shortcuts-dialog";
import { LiveCapsules } from "./live-capsules";
import { MinBuildBanner } from "./min-build-banner";
import { ModuleTabs } from "./module-tabs";
import { SkipLink } from "./skip-link";
import { TopBarRight } from "./top-bar-right";
import { useUnknownRouteRedirect } from "./use-unknown-route-redirect";

/** Windows draws its window buttons at the top bar's right end (specs/mail-v4.md AC67);
 *  loaded only there, so the first load stays as it was. */
const TopBarWindowButtons = lazy(() => import("./window-buttons"));
// Renders nothing and starts mail in the background, so it loads after the first screen.
const MailEngineProvider = lazy(() =>
  import("../../features/email/engine/mail-engine-provider").then((m) => ({
    default: m.MailEngineProvider,
  })),
);
const windowButtons = drawsWindowButtons();

export function AppChrome({ profileInitial }: { profileInitial: string }) {
  // Focus time saves from any page (TV-P0): the engine's sink lives here.
  useFocusTimeSaver();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const navigate = useNavigate();
  useGlobalShortcuts();
  // The Cmd-, shortcut is handled inside SettingsModal so it can toggle the
  // modal open / closed without bouncing through the /settings route. Keep
  // useShortcut wiring here for the rest.
  useNewItemKey();
  const { runtime, userEmail, userId } = useAuth();
  // AT-2: pending uploads resume for whoever is signed in.
  useUploadQueueBoot(userId ?? null, runtime);
  const { loading, modulePermissions, selectedWorkspaceId, workspaces, selectWorkspace, members } =
    useWorkspace();
  // SF-7: flag values for this person and workspace (lib/flags.ts).
  useFlagsSync(userId ?? null, selectedWorkspaceId ?? null);
  // What a deep link to another workspace needs, without re-adding the listener.
  const workspaceNav = useRef({ selectedWorkspaceId, workspaces, selectWorkspace });
  useLayoutEffect(() => {
    workspaceNav.current = { selectedWorkspaceId, workspaces, selectWorkspace };
  });
  // An item picked inside its module (Notes sidebar, Tasks list, …) is your
  // open of it too (GS-8): every module mirrors its selection into the URL.
  const locationSearch = useRouterState({ select: (state) => state.location.search });
  useEffect(() => {
    recordLocationOpen(
      runtime?.spine,
      selectedWorkspaceId,
      pathname,
      locationSearch as Record<string, unknown>,
    );
  }, [runtime, selectedWorkspaceId, pathname, locationSearch]);
  // Chat tab: its count, whether it shows, and app-wide presence (you show as
  // online anywhere in Moduo). It reads the chat store (CV-8a).
  const chatMemberCount = members.filter((m) => m.isActive && !m.removedAt).length;
  const chatBadge = useChatTab({
    runtime,
    workspaceId: selectedWorkspaceId,
    userId,
    memberCount: chatMemberCount,
  });
  // Global capture (Wave-3 Notes AC1): ⌘⇧N → a fresh note from anywhere.
  useShortcut(
    "new-note",
    useCallback(() => {
      if (modulePermissions.notes === "none") return;
      void navigate({
        to: "/notes",
        search: (prev: Record<string, unknown>) => ({ ...prev, action: "new" as const }),
      });
    }, [navigate, modulePermissions.notes]),
  );
  const currentFeature = routeToFeatureLayout(pathname);
  const isEmailRoute = pathname.startsWith("/email");
  const isSettingsRoute = pathname.startsWith("/settings");
  // Home is full-bleed (no FeaturePanelsShell) — the panel toggles have nothing
  // to act on there, so hide them.
  const isHomeRoute = pathname === "/";

  const [featurePanels, setFeaturePanels] = useState(() => readPanelsMap());
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | null>(null);
  // Email unread badge (AC3): the Email page broadcasts its count on change.
  const [emailUnread, setEmailUnread] = useState(0);
  const mailBadge = useMailBadge();

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onEmailUnread = (event: Event) => {
      const detail = (event as CustomEvent<{ count?: number }>).detail;
      setEmailUnread(typeof detail?.count === "number" ? detail.count : 0);
    };
    window.addEventListener("moduo:email:unread", onEmailUnread);
    return () => window.removeEventListener("moduo:email:unread", onEmailUnread);
  }, []);

  // Home edit mode: the Home page broadcasts its edit state; the bottom-bar
  // control (the panel-toggle slot, empty on Home) mirrors it + toggles it.
  const [dashboardEditing, setDashboardEditing] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onEditChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ editing?: boolean }>).detail;
      setDashboardEditing(Boolean(detail?.editing));
    };
    window.addEventListener(DASHBOARD_EDIT_CHANGED_EVENT, onEditChanged);
    return () => window.removeEventListener(DASHBOARD_EDIT_CHANGED_EVENT, onEditChanged);
  }, []);
  // The page dots (bottom-bar LEFT slot on Home) mirror the pager shape.
  const [dashboardPager, setDashboardPager] = useState<DashboardPagerInfo>({
    count: 1,
    activeIndex: 0,
  });
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPager = (event: Event) => {
      const detail = (event as CustomEvent<DashboardPagerInfo>).detail;
      if (detail) setDashboardPager(detail);
    };
    window.addEventListener(DASHBOARD_PAGER_EVENT, onPager);
    return () => window.removeEventListener(DASHBOARD_PAGER_EVENT, onPager);
  }, []);
  // Leaving Home resets the mirrors so returning always starts clean.
  useEffect(() => {
    if (!isHomeRoute) {
      setDashboardEditing(false);
      setDashboardPager({ count: 1, activeIndex: 0 });
    }
  }, [isHomeRoute]);

  // ⌃⌘F on a Mac, F11 elsewhere (registry: `fullscreen`). Not from fields.
  useAppHotkeys(
    {
      fullscreen: () => {
        if (!runtime) return false;
        void runtime.window.toggleFullscreen();
      },
    },
    { enabled: !!runtime },
  );

  // The host listener for the spine's deep-link event (FX-1 AC1). Every linked
  // row, entity-ref chip, and dashboard widget dispatches `moduo:entity:open`;
  // this is the one place that routes it. Unknown types get a quiet toast.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onEntityOpen = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          type?: string;
          id?: string;
          to?: string;
          search?: Record<string, string>;
          workspaceId?: string;
          /** A chat notice's message and chain (CV-3). */
          messageId?: string;
          chainId?: string;
          /** The search that found a note: it lands on the match (GS-10). */
          query?: string;
        }>
      ).detail;
      // A dashboard widget header opens its whole module with an explicit route
      // (no entity id) — navigate directly, bypassing the id-based route map.
      if (detail?.to) {
        void navigate(
          detail.search
            ? { to: detail.to as any, search: detail.search as any }
            : { to: detail.to as any },
        );
        return;
      }
      // An id is required for entity selection, but email routes to /email with
      // or without one (an id-less "open my inbox" from the widget) — let
      // entityOpenTarget decide (it returns null for id-less non-email → toast).
      if (!detail?.type) return;
      // A settings section, by id (the storage alerts open Settings → Storage, AT-3),
      // in the workspace the link names when it's one of yours: a storage alert
      // is about that workspace's owner's pool.
      if (detail.type === "settings") {
        if (!isSettingsSectionId(detail.id)) return;
        const nav = workspaceNav.current;
        const target = detail.workspaceId;
        if (
          target &&
          target !== nav.selectedWorkspaceId &&
          nav.workspaces.some((w) => w.id === target)
        ) {
          nav.selectWorkspace(target);
        }
        dispatchOpenSettings({ section: detail.id });
        return;
      }
      const target = entityOpenTarget(detail.type, detail.id ?? "", {
        messageId: detail.messageId,
        chainId: detail.chainId,
        query: detail.query,
      });
      // Your open of an item, for ⌘K's Recent and the personal ranking (GS-8).
      recordEntityOpen(runtime?.spine, workspaceNav.current.selectedWorkspaceId, detail);
      if (!target) {
        toast("Nothing to open yet", {
          description: `There's no page for "${detail.type}" yet.`,
        });
        return;
      }
      if (target.search) {
        // Mark the navigation as an external "take me there" so the target
        // page can distinguish it from its own mirrored id (refresh/back).
        if (target.intentId) markEntityOpenIntent(target.intentId);
        // A note found by its body lands on the match; any other open drops a
        // match still waiting to land (GS-10).
        if (target.intentId) markEntityOpenHighlight(target.intentId, target.highlight ?? "");
        void navigate({ to: target.to, search: target.search as any });
      } else {
        void navigate({ to: target.to });
      }
    };
    window.addEventListener(ENTITY_OPEN_EVENT, onEntityOpen);
    return () => window.removeEventListener(ENTITY_OPEN_EVENT, onEntityOpen);
  }, [navigate, runtime]);

  const chatTabShows = chatBadge.shows;
  const flags = useFlags();
  // The person's module order (SN-13): the tabs, ⌘ numbers, the bar's tabs row, the
  // keymap's Go to slots and the capture's type keys all read this one list.
  const moduleOrder = useModuleOrder();
  const modulesNavItems = useMemo(
    () => chromeModuleNavItems(modulePermissions, flags.on, chatTabShows, moduleOrder),
    [modulePermissions, flags.on, chatTabShows, moduleOrder],
  );

  const navHrefs = useMemo(() => modulesNavItems.map((tab) => tab.href), [modulesNavItems]);
  // The ? sheet's Go to rows: the same list the ⌘ numbers walk (Home has no module key).
  const navModules = useMemo(
    () => modulesNavItems.map((tab) => tab.module ?? "home"),
    [modulesNavItems],
  );
  useUnknownRouteRedirect(navHrefs, flags.ready);

  // ⌘1..⌘7 navigate to the Nth visible module tab. Fixed useShortcut calls
  // keep hook order stable across renders; handlers no-op when the index
  // exceeds the current visible list. The count matches the max number of
  // visible tabs — keep it in sync with baseModulesNavItems and the key
  // table's `go.*` entries (lib/keymap/commands.json) so no tab loses its ⌘N
  // and no shortcut points past the list.
  // A ⌘ number is an on-purpose open, like a tab (module-tabs.tsx): the
  // module may show its first-visit modal (AO-10, call 31a). Links, search
  // and capture navigate without noting it.
  const openModuleOnPurpose = useCallback(
    (href: string) => {
      noteOpenedOnPurposeAt(href);
      void navigate({ to: href });
    },
    [navigate],
  );
  // An on-purpose open lapses once the address shows another module, and
  // with the shell (sign-out), so the next person never inherits one.
  const pathModule = moduleForPath(pathname);
  useEffect(() => {
    dropOpenIntentUnless(pathModule);
  }, [pathModule]);
  useEffect(() => () => forgetFirstVisitRequests(), []);

  const navigateToIndex = useCallback(
    (index: number) => {
      const item = modulesNavItems[index];
      if (!item) return;
      openModuleOnPurpose(item.href);
    },
    [modulesNavItems, openModuleOnPurpose],
  );
  useShortcut(
    "module-1",
    useCallback(() => navigateToIndex(0), [navigateToIndex]),
  );
  useShortcut(
    "module-2",
    useCallback(() => navigateToIndex(1), [navigateToIndex]),
  );
  useShortcut(
    "module-3",
    useCallback(() => navigateToIndex(2), [navigateToIndex]),
  );
  useShortcut(
    "module-4",
    useCallback(() => navigateToIndex(3), [navigateToIndex]),
  );
  useShortcut(
    "module-5",
    useCallback(() => navigateToIndex(4), [navigateToIndex]),
  );
  useShortcut(
    "module-6",
    useCallback(() => navigateToIndex(5), [navigateToIndex]),
  );
  useShortcut(
    "module-7",
    useCallback(() => navigateToIndex(6), [navigateToIndex]),
  );

  useEffect(() => {
    writePanelsMap(featurePanels);
  }, [featurePanels]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onSetPanels = (event: Event) => {
      const detail = (event as CustomEvent<LayoutPanelsApplyDetail>).detail;
      if (!detail?.feature) return;
      setFeaturePanels((current) => {
        const existing = current[detail.feature];
        if (existing && existing.left === detail.left && existing.right === detail.right)
          return current;
        return {
          ...current,
          [detail.feature]: { left: detail.left, right: detail.right },
        };
      });
    };
    window.addEventListener(LAYOUT_PANELS_SET_EVENT, onSetPanels);
    return () => window.removeEventListener(LAYOUT_PANELS_SET_EVENT, onSetPanels);
  }, []);

  const currentPanels = featurePanels[currentFeature];
  useEffect(() => {
    dispatchLayoutPanelsApply({
      feature: currentFeature,
      left: currentPanels.left,
      right: currentPanels.right,
    });
  }, [currentFeature, currentPanels.left, currentPanels.right]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let active = true;
    const readAvatar = async () => {
      const next = runtime && userId ? await ensureProfileAvatar(runtime, userId) : null;
      if (active) setAvatarDataUrl(next);
    };
    void readAvatar();
    const onStorage = () => {
      void readAvatar();
    };
    const onProfileUpdated = () => {
      void readAvatar();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(PROFILE_UPDATED_EVENT, onProfileUpdated);
    return () => {
      active = false;
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(PROFILE_UPDATED_EVENT, onProfileUpdated);
    };
  }, [runtime, userId]);

  useEffect(() => {
    if (!runtime) return;
    let active = true;
    const load = async () => {
      const { data } = await runtime.auth.getSession();
      if (!active) return;
      const name = data.session?.user?.email?.split("@")[0] ?? null;
      setDisplayName(name);
    };
    void load();
    const onProfileUpdated = () => {
      void load();
    };
    if (typeof window !== "undefined") {
      window.addEventListener(PROFILE_UPDATED_EVENT, onProfileUpdated);
    }
    return () => {
      active = false;
      if (typeof window !== "undefined") {
        window.removeEventListener(PROFILE_UPDATED_EVENT, onProfileUpdated);
      }
    };
  }, [runtime]);

  const setPanelsForFeature = useMemo(
    () => (feature: FeatureLayoutKey, left: boolean, right: boolean) => {
      setFeaturePanels((current) => {
        const existing = current[feature];
        if (existing && existing.left === left && existing.right === right) return current;
        return {
          ...current,
          [feature]: { left, right },
        };
      });
    },
    [],
  );

  useEffect(() => {
    if (currentFeature !== "settings") return;
    setPanelsForFeature("settings", true, false);
  }, [currentFeature, setPanelsForFeature]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <span className="text-sm text-muted-foreground">Loading workspace...</span>
      </div>
    );
  }

  // Two initials, like every avatar (Tasks v3 call 43).
  const derivedInitial = displayName?.trim()
    ? initialsOf(displayName)
    : userEmail?.trim()
      ? initialsOf(
          userEmail
            .trim()
            .split("@")[0]
            .replace(/[._-]+/g, " "),
        )
      : profileInitial;

  const toggleLeftPanel = () => {
    if (isSettingsRoute || isHomeRoute) return;
    setPanelsForFeature(currentFeature, !currentPanels.left, currentPanels.right);
  };
  const toggleRightPanel = () => {
    if (isSettingsRoute || isHomeRoute) return;
    setPanelsForFeature(currentFeature, currentPanels.left, !currentPanels.right);
  };

  return (
    // One reference store for the whole shell (RF-1): pages, the panel, the bell.
    <ReferencesProvider>
      {/* Clipped, never a scroll container (MOD-161): focus or a scroll to
          something off screen can't shift the app sideways. */}
      <div className="flex h-screen min-h-screen flex-col overflow-clip bg-background">
        {/* First focusable on a route that has one (specs/mail-improve.md AC26). */}
        <SkipLink pathname={pathname} />
        <TrialBanner />
        <MinBuildBanner />
        <nav
          aria-label="Workspace navigation"
          className="relative grid w-full items-center bg-background px-5"
          style={{
            zIndex: "var(--z-header)",
            height: "var(--bar-h)",
            gridTemplateColumns: "1fr auto 1fr",
          }}
        >
          {/* The workspace leads the bar; the Moduo mark stays on sign-in, the
              app icon and the favicon (decisions/brand.md, 2026-11-26). */}
          <div className="flex flex-row items-center justify-start gap-1">
            <WorkspaceSwitcher
              onOpenSettings={() => dispatchOpenSettings({ section: "workspace" })}
            />
          </div>

          <ModuleTabs
            items={modulesNavItems}
            pathname={pathname}
            onNavigate={(href) => void navigate({ to: href })}
            badgeFor={(tab) =>
              tab.module === "email"
                ? mailBadge.live
                  ? mailBadge.count
                  : emailUnread
                : tab.module === "chat"
                  ? chatBadge.count
                  : 0
            }
          />

          <div className="flex flex-row items-center justify-end gap-1">
            {/* DF-21f — web-only email follow-up-due sweep (renders nothing). */}
            <EmailDueWebSweep />
            {/* MR-8 — the desktop mail engine, app-wide (renders nothing). */}
            <Suspense fallback={null}>
              <MailEngineProvider />
            </Suspense>
            <UpdateOnLaunch />
            {/* "Updated to X · See what's new" once, and the What's new dialog (REL-4). */}
            <WhatsNewOnLaunch />
            {/* The run rules + claims for the one time engine, app-wide (TV-F6;
                renders nothing). */}
            <FocusRunFollower />
            {/* The sync status, the Focus timer and a playing Soundspace are Live
                capsules in the bottom bar's centre now (LC-1); the sound still stops
                when the shell goes away (renders nothing). */}
            <SoundspaceLifetime />
            {/* New, Search, Report a bug, the bell, you; Help is in your menu (LC-3). */}
            <TopBarRight
              chat={chatBadge}
              userId={userId ?? null}
              workspaceId={selectedWorkspaceId ?? null}
              avatarDataUrl={avatarDataUrl}
              profileInitial={derivedInitial}
              onOpenSettings={() => dispatchOpenSettings()}
              onShowMeAround={
                // The open module's first-visit modal, where it has one and the
                // person can use the module (AO-10).
                offersShowMeAround(pathModule, modulePermissions)
                  ? () => requestShowMeAround(pathModule)
                  : undefined
              }
            />
            {windowButtons ? (
              <Suspense fallback={null}>
                <TopBarWindowButtons />
              </Suspense>
            ) : null}
          </div>
        </nav>

        <div className="min-h-0 flex-1 overflow-clip">
          <Outlet />
        </div>

        {/* 16, on the panels' edge line (round-2a/2b's .bbar, MOD-121); the top bar keeps 20. */}
        <div
          className="relative flex flex-row items-center bg-background px-4"
          style={{ height: "var(--bar-h)" }}
        >
          <div className="flex flex-1 flex-row items-center justify-start gap-2">
            {isHomeRoute ? (
              // Home has no left panel — this slot holds the dashboard page dots.
              <PageDots
                count={dashboardPager.count}
                activeIndex={dashboardPager.activeIndex}
                onSelect={(index) => dispatchDashboardPageAction({ type: "goto", index })}
                editing={dashboardEditing}
                onAddPage={() => dispatchDashboardPageAction({ type: "add" })}
                onRemovePage={() => dispatchDashboardPageAction({ type: "remove" })}
                pages={dashboardPager.pages}
                flash={dashboardPager.flash}
                pageBoxOpen={dashboardPager.pageBoxOpen}
                onEditPage={() => dispatchDashboardPageAction({ type: "page-box" })}
              />
            ) : (
              <Tooltip>
                <TooltipTrigger
                  className="flex h-8 w-8 items-center justify-center rounded-md bg-transparent text-muted-foreground transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={toggleLeftPanel}
                  aria-label={currentPanels.left ? "Collapse left panel" : "Expand left panel"}
                >
                  {currentPanels.left ? <ChevronsLeft size={16} /> : <ChevronsRight size={16} />}
                </TooltipTrigger>
                <TooltipContent>
                  {currentPanels.left ? "Collapse left panel" : "Expand left panel"}
                </TooltipContent>
              </Tooltip>
            )}
          </div>
          <GlobalBottomBar live={(compact) => <LiveCapsules compact={compact} />} />
          <div className="flex flex-1 flex-row items-center justify-end">
            {isHomeRoute ? (
              // Home has no side panels — this slot (where the right panel toggle
              // sits elsewhere) holds the dashboard's Edit/Done control instead.
              dashboardEditing ? (
                <div className="flex items-center gap-1.5">
                  <IconButton
                    icon={Plus}
                    label="Add widget"
                    size="md"
                    onClick={() => dispatchDashboardOpenGallery()}
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => dispatchDashboardToggleEdit()}
                  >
                    Done
                  </Button>
                </div>
              ) : (
                <IconButton
                  icon={Pencil}
                  label="Edit dashboard"
                  size="md"
                  onClick={() => dispatchDashboardToggleEdit()}
                />
              )
            ) : !isSettingsRoute ? (
              <Tooltip>
                <TooltipTrigger
                  className="flex h-8 w-8 items-center justify-center rounded-md bg-transparent text-muted-foreground transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={toggleRightPanel}
                  aria-label={currentPanels.right ? "Collapse right panel" : "Expand right panel"}
                >
                  {currentPanels.right ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}
                </TooltipTrigger>
                <TooltipContent>
                  {currentPanels.right ? "Collapse right panel" : "Expand right panel"}
                </TooltipContent>
              </Tooltip>
            ) : null}
          </div>
        </div>
        <SearchSurface navItems={modulesNavItems} />
        <CaptureShell modules={modulesNavItems} />
        <GlobalShortcutsDialog modules={navModules} />
        <SettingsModal />
        <AnalyticsConsentPrompt />
      </div>
    </ReferencesProvider>
  );
}

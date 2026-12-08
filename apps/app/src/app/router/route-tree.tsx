import {
  createRootRoute,
  createRoute,
  lazyRouteComponent,
  Outlet,
  redirect,
} from "@tanstack/react-router";
import { useEffect } from "react";

import { useFileDropGuard } from "../../features/attachments/hooks/use-file-drop-guard";
import { validateCalendarSearch } from "../../features/calendar/search";
import { validateChatSearch } from "../../features/chat/search";
import { validateContactsSearch } from "../../features/contacts/search";
import { validateEmailSearch } from "../../features/email/url-search";
import { validateNotesSearch } from "../../features/notes/search";
import { validateAuthSearch } from "../../features/settings/delete-account";
import { validateTasksSearch } from "../../features/tasks/search";
import { withHotkeyScope } from "../../lib/hotkeys";
import { consumeLandingRedirect } from "../../lib/preferences";
import { AuthProvider } from "../../providers/auth-provider";
import { AppGate } from "../../routes/layouts/app-gate";
// Only these three pages ship in the entry chunk. A heavy page (editors) loads via
// `lazyRouteComponent` like /notes below; a heavy dep inside an eager page undoes the split.
import { HomePage } from "../../routes/pages/home-page";
import { TasksPage } from "../../routes/pages/tasks-page";

function RootLayout() {
  // Every screen, signed in or not: a stray file drop never navigates the window.
  useFileDropGuard();
  // Signed in or not: the desktop shell reverts a bundle that never acknowledges (SF-3).
  // Desktop builds only, and lazily: the web build drops it, and it stays out of first load.
  // SF-5: and checks for new UI bundles, signed in or not (the module starts it on desktop only).
  useEffect(() => {
    if (import.meta.env.MODUO_TARGET === "web") return;
    void import("../../lib/bundle-ack").then(({ ackBundle }) => ackBundle());
    let stop: (() => void) | null = null;
    let cancelled = false;
    void import("../../features/updater/use-bundle-updater").then((m) => {
      if (!cancelled) stop = m.startDesktopBundleUpdater();
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);
  return (
    <AuthProvider>
      <Outlet />
    </AuthProvider>
  );
}

/**
 * Wrap a route that renders OUTSIDE the app gate (auth, onboarding, paywall,
 * join, the public note reader) so it stays monochrome.
 *
 * The accent is a personal, in-workspace choice: a returning user whose accent
 * is a hue must not see that hue on sign-in / setup / a public page. Scoping the
 * attribute here rather than on each page root means a page's individual return
 * branches (loading vs loaded vs error) can't drift apart — which is exactly how
 * these surfaces got inconsistent before. `display: contents` adds no box, so
 * layout is untouched while custom properties still inherit through it.
 */
function preWorkspace(Component: React.ComponentType) {
  return function PreWorkspaceRoute() {
    return (
      <div data-accent="mono" className="contents">
        <Component />
      </div>
    );
  };
}

const rootRoute = createRootRoute({
  component: RootLayout,
});

const authRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/auth",
  // Lazy: a signed-in boot never needs the sign-in screens (AO-2 kept the
  // first-load budget this way rather than raising it).
  component: preWorkspace(
    lazyRouteComponent(() => import("../../routes/pages/auth-page"), "AuthPage"),
  ),
  validateSearch: validateAuthSearch,
});

const onboardingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/onboarding",
  component: preWorkspace(
    lazyRouteComponent(() => import("../../routes/pages/onboarding-page"), "OnboardingPage"),
  ),
  // `joined=1`: the joiner's steps after an invite's code (AO-7, accept-invite.ts).
  validateSearch: (search: Record<string, unknown>): { joined?: 1 } =>
    search.joined === 1 || search.joined === "1" ? { joined: 1 } : {},
});

const paywallRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/paywall",
  component: preWorkspace(
    lazyRouteComponent(() => import("../../routes/pages/paywall-page"), "PaywallPage"),
  ),
});

// Public, unauthenticated reader for a published note (NO-9b). Direct child of
// the root route — a sibling of /auth, OUTSIDE the app gate, so an anonymous
// visitor can read it. `?note=<id>` selects a child page within the subtree.
const publishedNoteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/p/$token",
  component: preWorkspace(
    lazyRouteComponent(() => import("../../routes/pages/published-note-page"), "PublishedNotePage"),
  ),
  validateSearch: (search: Record<string, unknown>): { note?: string } => {
    const note = typeof search.note === "string" && search.note ? search.note : undefined;
    return note ? { note } : {};
  },
});

const bookCancelRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/book/cancel",
  component: preWorkspace(
    lazyRouteComponent(() => import("../../routes/pages/book-cancel-page"), "BookCancelPage"),
  ),
  validateSearch: (search: Record<string, unknown>): { token?: string } => {
    const token = typeof search.token === "string" && search.token ? search.token : undefined;
    return token ? { token } : {};
  },
});

// An offer's specific times (CALR-19): the same page, asking by the offer.
const bookOfferRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/book/r/$slug",
  component: preWorkspace(
    lazyRouteComponent(() => import("../../routes/pages/book-page"), "BookOfferPage"),
  ),
});

const bookRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/book/$slug",
  component: preWorkspace(
    lazyRouteComponent(() => import("../../routes/pages/book-page"), "BookPage"),
  ),
});

// Workspace invite accept surface (DF-24). Sibling of /auth, OUTSIDE the app
// gate, so a brand-new invitee (0–1 workspaces) can redeem before the
// WorkspaceGate would bounce them to /onboarding and before AppChrome's nav
// redirect guard runs. Token rides in `?invite=` (base64 tokens break a path
// param). Not in the nav, so it needs none of the five in-chrome route wirings.
const joinRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/join",
  component: preWorkspace(
    lazyRouteComponent(() => import("../../routes/pages/join-page"), "JoinPage"),
  ),
  validateSearch: (
    search: Record<string, unknown>,
  ): { invite?: string; refused?: "gone" | "other_address" } => {
    const invite = typeof search.invite === "string" && search.invite ? search.invite : undefined;
    // Why the accept after an invite's code was refused (AO-7, accept-invite.ts).
    const refused =
      search.refused === "gone" || search.refused === "other_address" ? search.refused : undefined;
    return { ...(invite ? { invite } : {}), ...(refused ? { refused } : {}) };
  },
});

// The consent screen an app's "Sign in with Moduo" lands on (MCPO-4,
// specs/mcp-oauth.md). Outside the app gate like /join (Maciej OK'd the route,
// 2026-10-22): Supabase Auth's OAuth server sends the browser here (its
// authorization path in supabase/config.toml), signed in or not. Not in the
// nav. `?authorization_id=` names the app's sign-in.
const oauthConsentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/oauth/consent",
  component: preWorkspace(
    lazyRouteComponent(() => import("../../routes/pages/oauth-consent-page"), "OAuthConsentPage"),
  ),
  validateSearch: (search: Record<string, unknown>): { authorization_id?: string } => {
    // Auth puts it into a request path as it is: letters, digits, - and _ only.
    const id = typeof search.authorization_id === "string" ? search.authorization_id.trim() : "";
    return /^[A-Za-z0-9_-]{1,128}$/.test(id) ? { authorization_id: id } : {};
  },
});

const appGateRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "app-gate",
  component: AppGate,
});

const homeRoute = createRoute({
  getParentRoute: () => appGateRoute,
  path: "/",
  // Default landing view (DF-19f): on the first authenticated launch at "/", the
  // landing preference may redirect to another module. One-shot — later in-app
  // navigations to Home never redirect. Explicit deep-links (a query string, or
  // any non-"/" path) still win; the guard lives in consumeLandingRedirect.
  beforeLoad: ({ location }) => {
    const target = consumeLandingRedirect(location.pathname, location.searchStr);
    if (target) throw redirect({ to: target, replace: true });
  },
  component: withHotkeyScope("home", HomePage),
});

const legacyGridRoute = createRoute({
  getParentRoute: () => appGateRoute,
  path: "/product-demo",
  beforeLoad: () => {
    throw redirect({ to: "/", replace: true });
  },
  component: () => null,
});

const notesRoute = createRoute({
  getParentRoute: () => appGateRoute,
  path: "/notes",
  component: withHotkeyScope(
    "notes",
    lazyRouteComponent(() => import("../../routes/pages/notes-page"), "NotesPage"),
  ),
  validateSearch: validateNotesSearch,
});

const tasksRoute = createRoute({
  getParentRoute: () => appGateRoute,
  path: "/tasks",
  component: withHotkeyScope("tasks", TasksPage),
  // URL-held task selection (?id=) — deep links + refresh keep it (DF-1).
  validateSearch: validateTasksSearch,
});

// The Wave 2 calendar (specs/calendar.md AC1) — the rebuild of the legacy
// exploratory calendar, sanctioned as a top-level route in the plan round.
const calendarRoute = createRoute({
  getParentRoute: () => appGateRoute,
  path: "/calendar",
  component: withHotkeyScope(
    "calendar",
    lazyRouteComponent(() => import("../../routes/pages/calendar-page"), "CalendarPage"),
  ),
  // `?event=` deep link → navigate to the event's day + select + open detail (DF-2).
  validateSearch: validateCalendarSearch,
});

const emailRoute = createRoute({
  getParentRoute: () => appGateRoute,
  path: "/email",
  component: withHotkeyScope(
    "email",
    lazyRouteComponent(() => import("../../routes/pages/email-page"), "EmailPage"),
  ),
  // `?thread=` deep link → select + scroll the thread (desktop) / tissue card (web) (DF-2).
  validateSearch: validateEmailSearch,
});

// Chat (specs/chat.md) — Duo / Team / Founder workspaces; others see the
// locked explainer. `?c` conversation · `?t` thread · `?m` message to focus.
const chatRoute = createRoute({
  getParentRoute: () => appGateRoute,
  path: "/chat",
  component: withHotkeyScope(
    "chat",
    lazyRouteComponent(() => import("../../routes/pages/chat-page"), "ChatPage"),
  ),
  validateSearch: validateChatSearch,
});

const contactsRoute = createRoute({
  getParentRoute: () => appGateRoute,
  path: "/contacts",
  component: withHotkeyScope(
    "contacts",
    lazyRouteComponent(() => import("../../routes/pages/contacts-page"), "ContactsPage"),
  ),
  // URL-held selection + palette action (fix pack FX-1 AC1/AC2).
  validateSearch: validateContactsSearch,
});

// Mindmap was removed (2026-12-08): send old bookmarks home instead of a bare Not Found.
const legacyMindmapRoute = createRoute({
  getParentRoute: () => appGateRoute,
  path: "/mindmap",
  beforeLoad: () => {
    throw redirect({ to: "/", replace: true });
  },
  component: () => null,
});

// /crm is the throwaway exploratory route; /contacts is its planned destination
// (specs/contacts.md AC10). Redirect stale deep-links so they don't 404.
const legacyCrmRoute = createRoute({
  getParentRoute: () => appGateRoute,
  path: "/crm",
  beforeLoad: () => {
    throw redirect({ to: "/contacts", replace: true });
  },
  component: () => null,
});

const settingsRoute = createRoute({
  getParentRoute: () => appGateRoute,
  path: "/settings",
  component: lazyRouteComponent(() => import("../../routes/pages/settings-page"), "SettingsPage"),
});

export const routeTree = rootRoute.addChildren([
  authRoute,
  onboardingRoute,
  paywallRoute,
  publishedNoteRoute,
  bookCancelRoute,
  bookOfferRoute,
  bookRoute,
  joinRoute,
  oauthConsentRoute,
  appGateRoute.addChildren([
    homeRoute,
    legacyGridRoute,
    notesRoute,
    tasksRoute,
    calendarRoute,
    emailRoute,
    contactsRoute,
    chatRoute,
    legacyCrmRoute,
    legacyMindmapRoute,
    settingsRoute,
  ]),
]);

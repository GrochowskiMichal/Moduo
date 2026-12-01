import type { Decorator, Preview } from "@storybook/react";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { useLayoutEffect, useMemo } from "react";

import "../../app/src/global.css";

import { TooltipProvider } from "../../app/src/components/ui/tooltip";
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from "../../app/src/features/workspaces/workspace-context";
import {
  type Appearance,
  APPEARANCE_OPTIONS,
  appearanceAttributes,
  DEFAULT_APPEARANCE,
  effectiveAppearance,
  parseAppearance,
  readSystemAppearance,
} from "../../app/src/lib/appearance";
import { LEGACY_SHADE_TINT } from "../../app/src/lib/theme-model";
import { AuthContext, type AuthContextValue } from "../../app/src/providers/auth-provider";

const mockAuth: AuthContextValue = {
  userId: "storybook-user",
  userEmail: "storybook@local",
  accessToken: null,
  isSignedIn: true,
  loading: false,
  configError: null,
  runtime: null,
  planTier: "pro",
  refreshPlanTier: async () => {},
  signOut: async () => {},
};

const mockWorkspace: WorkspaceContextValue = {
  loading: false,
  workspaces: [
    {
      id: "w1",
      name: "Storybook Workspace",
      icon: null,
      logoUrl: null,
      role: "owner",
      permissions: {
        notes: "edit",
        tasks: "edit",
        calendar: "edit",
        contacts: "edit",
        chat: "edit",
      },
      isDeleted: false,
      perms: [],
      roleId: null,
      taskKey: "SW",
      createdAt: "",
      updatedAt: "",
    },
  ],
  selectedWorkspaceId: "w1",
  selectedWorkspace: {
    id: "w1",
    name: "Storybook Workspace",
    icon: null,
    logoUrl: null,
    role: "owner",
    permissions: { notes: "edit", tasks: "edit", calendar: "edit", contacts: "edit", chat: "edit" },
    isDeleted: false,
    perms: [],
    roleId: null,
    taskKey: "SW",
    createdAt: "",
    updatedAt: "",
  },
  modulePermissions: {
    notes: "edit",
    tasks: "edit",
    calendar: "edit",
    contacts: "edit",
    chat: "edit",
  },
  anwEnabled: false,
  canManageWorkspace: true,
  myPerms: [],
  can: () => true,
  roles: [],
  upsertRole: async () => null,
  deleteRole: async () => {},
  setMemberAccess: async () => {},
  members: [],
  invites: [],
  notificationsLoading: false,
  notifications: [],
  // The bell groups these on render: a missing feed crashed every story that
  // mounts the app chrome ("items is not iterable", visual audit B15; DS-6).
  // The mock is typed, and .storybook is in tsconfig, so the next field the
  // context gains fails `bun run typecheck` instead of a story.
  notificationHistory: [],
  workspaceInvitations: [],
  unreadCountWorkspace: 0,
  selectWorkspace: () => {},
  refreshWorkspaces: async () => [],
  refreshAccessData: async () => {},
  createWorkspace: async () => null,
  renameWorkspace: async () => {},
  setTaskKey: async () => {},
  updateWorkspaceBranding: async () => {},
  leaveWorkspace: async () => {},
  softDeleteWorkspace: async () => {},
  sendInvite: async () => null,
  joinWorkspace: async () => null,
  updateMemberPermissions: async () => {},
  removeMember: async () => {},
  transferOwnership: async () => {},
  updateInvite: async () => {},
  revokeInvite: async () => {},
  refreshNotifications: async () => {},
  markNotificationRead: async () => {},
  markAllNotificationsRead: async () => {},
  dismissNotifications: async () => {},
  undismissNotifications: async () => {},
};

const withAppProviders: Decorator = (Story, context) => {
  function StoryRoute() {
    return <Story />;
  }

  function RouterShell() {
    const router = useMemo(() => {
      const Root = () => <Outlet />;
      const rootRoute = createRootRoute({ component: Root });
      const indexRoute = createRoute({
        getParentRoute: () => rootRoute,
        path: "/",
        component: StoryRoute,
      });
      const routeTree = rootRoute.addChildren([indexRoute]);
      return createRouter({
        routeTree,
        history: createMemoryHistory({ initialEntries: ["/"] }),
        context: { storyId: context.id },
      });
    }, [context.id]);

    return <RouterProvider router={router} />;
  }

  return (
    <AuthContext.Provider value={mockAuth}>
      <WorkspaceContext.Provider value={mockWorkspace}>
        <TooltipProvider>
          <RouterShell />
        </TooltipProvider>
      </WorkspaceContext.Provider>
    </AuthContext.Provider>
  );
};

// Mirrors Settings → Appearance (src/lib/appearance.ts). Every axis a person
// can change in the app is a toolbar menu, built from the app's own option
// lists, so a story can be checked under any surface × tint × accent ×
// contrast × density × radius × font. Custom tint and accent need a hue, so the
// toolbar offers the presets. (There is no text size; density is the size axis.)
const APPEARANCE_AXES = [
  { key: "surface", title: "Surface", icon: "contrast" },
  { key: "tint", title: "Tint", icon: "paintbrush" },
  { key: "accent", title: "Accent", icon: "circle" },
  { key: "contrast", title: "Contrast", icon: "eye" },
  { key: "density", title: "Density", icon: "ruler" },
  { key: "radius", title: "Radius", icon: "circlehollow" },
  { key: "font", title: "Font", icon: "paragraph" },
] as const satisfies ReadonlyArray<{
  key: keyof typeof APPEARANCE_OPTIONS;
  title: string;
  icon: string;
}>;

// The toolbar's axes → their <html> attributes, as the app stamps them
// (data-surface, data-theme derived, data-tint, …). A layout effect runs before
// paint and before a story's own effects, so a story may still pin an
// attribute itself (the widgets gallery pins density); only a change to THAT
// global takes it over again.
function useAppearanceAttribute(name: string, value: string) {
  useLayoutEffect(() => {
    document.documentElement.setAttribute(name, value);
  }, [name, value]);
}

// The decorator is keyed by story, so every story mounts it afresh and all
// toolbar attributes are re-applied: a previous story's leftovers never leak
// into the next. Other attributes (data-tabs, data-motion) are left to the stories.
function AppearanceSync({
  appearance,
  children,
}: {
  appearance: Appearance;
  children: React.ReactNode;
}) {
  const a = appearanceAttributes(
    appearance,
    effectiveAppearance(appearance, readSystemAppearance()),
  );
  useAppearanceAttribute("data-surface", a["data-surface"] as string);
  useAppearanceAttribute("data-theme", a["data-theme"] as string);
  useAppearanceAttribute("data-tint", a["data-tint"] as string);
  useAppearanceAttribute("data-accent", a["data-accent"] as string);
  useAppearanceAttribute("data-contrast", a["data-contrast"] as string);
  useAppearanceAttribute("data-density", a["data-density"] as string);
  useAppearanceAttribute("data-radius", a["data-radius"] as string);
  useAppearanceAttribute("data-font", a["data-font"] as string);
  return <>{children}</>;
}

// The Playwright visual specs (e2e/tests/visual) still open stories with the
// retired `theme` and `shade` URL globals. Read them as the CSS legacy bridge
// drew them when their baselines were taken — dark is Black, a shade is its
// tint — so those specs keep their look until TH-7 moves them to
// surface/tint. A spec that passes no globals gets the app's default, Dark.
// The two globals are declared below (no toolbar) because Storybook drops
// undeclared URL globals.
const LEGACY_GLOBALS = {
  theme: { description: "Retired: the visual specs' light/dark (dark = Black)" },
  shade: { description: "Retired: the visual specs' shade (read as its tint)" },
};

function storyAppearance(globals: Record<string, unknown>): Appearance {
  const g = { ...globals };
  if (g.theme === "dark" || g.theme === "light")
    g.surface = g.theme === "light" ? "light" : "black";
  if (typeof g.shade === "string" && g.shade in LEGACY_SHADE_TINT) {
    g.tint = LEGACY_SHADE_TINT[g.shade as keyof typeof LEGACY_SHADE_TINT];
  }
  return parseAppearance(g);
}

const withAppearance: Decorator = (Story, context) => (
  <AppearanceSync key={context.id} appearance={storyAppearance(context.globals)}>
    <Story />
  </AppearanceSync>
);

const preview: Preview = {
  decorators: [withAppearance, withAppProviders],
  globalTypes: Object.fromEntries([
    ...Object.entries(LEGACY_GLOBALS),
    ...APPEARANCE_AXES.map(({ key, title, icon }) => [
      key,
      {
        description: `Appearance → ${title.toLowerCase()}`,
        toolbar: {
          title,
          icon,
          items: APPEARANCE_OPTIONS[key].filter((value) => value !== "custom"),
          dynamicTitle: true,
        },
      },
    ]),
  ]),
  initialGlobals: Object.fromEntries(
    APPEARANCE_AXES.map(({ key }) => [key, DEFAULT_APPEARANCE[key]]),
  ),
  parameters: {
    actions: { argTypesRegex: "^on[A-Z].*" },
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
  },
};

export default preview;

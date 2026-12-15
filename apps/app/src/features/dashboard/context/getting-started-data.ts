// HW-47 — what Getting started reads that no other source holds: whether your
// account has opened the desktop app (`user_clients`, CV-6b), and whether Home
// is still the first Home it was given (from the layout the provider holds).
// Its tasks, calendar logins and people come from the task store, the calendar
// source and the workspace (features/dashboard/getting-started.ts).

import { useMemo } from "react";

import { createDefaultLayout } from "../engine/default-layout";
import type { DashboardLayout } from "../engine/types";
import { hasMacApp, madeItYours } from "../getting-started";
import { useSource, type WidgetSource } from "./use-source";

export interface GettingStartedData {
  /** This is the desktop app, or your account has opened it. */
  macApp: boolean;
  /** Home isn't the first Home any more: a widget added, moved or resized, a page named. */
  madeYours: boolean;
}

export const NO_GETTING_STARTED: GettingStartedData = { macApp: false, madeYours: false };

// The first Home a person is given. HW-60's starter pages pass the role's page here.
const FIRST_HOME: DashboardLayout = createDefaultLayout();

export function useGettingStartedSource(
  enabled: boolean,
  layout: DashboardLayout,
  userId: string | null,
  workspaceId: string | null,
): WidgetSource<GettingStartedData> {
  const mac = useSource<boolean>(
    "getting-started-mac",
    enabled,
    userId,
    workspaceId,
    false,
    async (rt) => {
      if (rt.capabilities.isDesktop) return true;
      if (!userId) return false;
      // Off Home's first load: only a placed Getting started reads it.
      const { listMyClients } = await import("@/lib/notices/clients");
      const clients = await listMyClients(userId);
      return hasMacApp(
        false,
        clients.map((c) => c.surface),
      );
    },
  );
  const madeYours = useMemo(() => enabled && madeItYours(layout, FIRST_HOME), [enabled, layout]);
  return useMemo(() => ({ ...mac, data: { macApp: mac.data, madeYours } }), [mac, madeYours]);
}

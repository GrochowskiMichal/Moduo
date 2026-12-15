// HW-6 — each page's scope as its widgets follow it (H6 b), and whether it's
// still there (H88 a).
//
// The reads run only for the kinds a layout's pages use: the workspace's task
// store for projects and tags (the copy the shell already keeps), the contacts
// read for clients, the workspace's members for people. A scope whose lookup
// is still reading, failed, offline or cut is followed as it is and never
// called gone. A gone scope makes the page plain: its widgets show everything.
// The saved layout keeps the scope (a load never writes); the Page box can
// change it.

import { useEffect, useMemo, useRef } from "react";

import type { ContactsModuleBundle } from "@/features/contacts/model";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import { sessionResources, useResource } from "@/lib/resource-cache";
import { getRuntime } from "@/lib/runtime";
import { useStoreSnapshot, useWorkspaceStore } from "@/lib/sync/react";
import type { StoreSnapshot } from "@/lib/sync/store";
import { useAuth } from "@/providers/auth-provider";

import type { PageScopeValue } from "../context/page-scope";
import { isKnownScopeKind } from "../engine/grid-engine";
import {
  type KnownScope,
  resolveScope,
  type ScopeLookup,
  type ScopeReads,
} from "../engine/page-scope";
import type { DashboardLayout, PageScope } from "../engine/types";

export interface PageScopeState {
  /** What the page's widgets follow (plain when gone or unknown). */
  value: PageScopeValue;
  /** Set when the scope is gone: its last name, and whether it was deleted. */
  gone: { label: string; deleted: boolean } | null;
  /** The scope's name as it is now (a renamed project), for the dots; null when unknown. */
  label: string | null;
}

const PLAIN: PageScopeState = { value: { scope: null, people: null }, gone: null, label: null };

function knownScope(scope: PageScope | undefined): KnownScope | null {
  return scope && isKnownScopeKind(scope.kind) ? (scope as KnownScope) : null;
}

/** Each page's scope state, by page id. */
/** The task store read whole: loaded, in step, online, and nothing cut. */
function storeSettled(snap: StoreSnapshot): boolean {
  const cut = (scope: string) => snap.bundle.truncated.some((t) => t.scope === scope);
  return (
    snap.loaded &&
    !snap.error &&
    !snap.syncError &&
    !snap.offline &&
    !snap.fromCache &&
    !cut("buckets") &&
    !cut("tags")
  );
}

function contactsSettled(read: {
  data?: ContactsModuleBundle | null;
  error?: unknown;
  loading: boolean;
  refreshing?: boolean;
}): boolean {
  return (
    !read.error && !read.loading && !read.refreshing && (read.data?.truncated.length ?? 1) === 0
  );
}

/** A page's state from its scope's lookup; gone only in the layout's own workspace. */
function stateOf(scope: KnownScope, lookup: ScopeLookup, sameWorkspace: boolean): PageScopeState {
  if (lookup.state === "gone" && sameWorkspace) {
    return {
      value: { scope: null, people: null },
      gone: { label: scope.label ?? "", deleted: lookup.deleted },
      label: null,
    };
  }
  const ok = lookup.state === "ok" ? lookup : null;
  return { value: { scope, people: ok?.people ?? null }, gone: null, label: ok?.label || null };
}

export function usePageScopes(
  layout: DashboardLayout,
  /** The workspace `layout` belongs to: while it isn't the selected one, nothing is called gone. */
  layoutWorkspaceId: string | null,
): ReadonlyMap<string, PageScopeState> {
  const { selectedWorkspaceId: workspaceId, members, modulePermissions } = useWorkspace();
  const { userId } = useAuth();

  const kinds = useMemo(() => {
    const set = new Set<string>();
    for (const page of layout.pages) {
      const scope = knownScope(page.scope);
      if (scope) set.add(scope.kind);
    }
    return set;
  }, [layout]);

  // Projects and tags: the shared task store (TV-D11a), when Tasks can be read.
  const tasksVisible = modulePermissions.tasks !== "none";
  const store = useWorkspaceStore(
    getRuntime(),
    userId,
    workspaceId,
    (kinds.has("project") || kinds.has("tag") || kinds.has("client")) && tasksVisible,
  );
  const snap = useStoreSnapshot(store);

  // Clients: one contacts read, kept for the session.
  const contactsKey =
    kinds.has("client") && modulePermissions.contacts !== "none" && userId && workspaceId
      ? `dashboard:scope-contacts:${userId}:${workspaceId}`
      : null;
  const contacts = useResource<ContactsModuleBundle>(contactsKey);
  useEffect(() => {
    const runtime = getRuntime();
    if (!contactsKey || !workspaceId || !runtime) return;
    void sessionResources.fetch(contactsKey, () => runtime.contacts.list(workspaceId));
  }, [contactsKey, workspaceId]);

  // A page keeps its state object while it says the same thing, so its widgets
  // don't filter again on every change to the store.
  const last = useRef<Map<string, PageScopeState>>(new Map());
  return useMemo(() => {
    const keep = (pageId: string, next: PageScopeState): PageScopeState => {
      const prev = last.current.get(pageId);
      return prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    };
    const reads: ScopeReads = {
      tasks: store ? { data: snap.bundle, settled: storeSettled(snap) } : null,
      contacts:
        contactsKey && contacts.data
          ? { data: contacts.data, settled: contactsSettled(contacts) }
          : null,
      // The members list holds you once it has loaded, and only this workspace's members.
      members: {
        data: members,
        settled:
          members.some((m) => m.userId === userId) &&
          members.every((m) => m.workspaceId === workspaceId),
      },
    };
    // Just after a switch the layout is still the last workspace's: read nothing as gone.
    const sameWorkspace = !!workspaceId && layoutWorkspaceId === workspaceId;
    const out = new Map<string, PageScopeState>();
    for (const page of layout.pages) {
      const scope = knownScope(page.scope);
      if (!scope) {
        out.set(page.id, PLAIN);
        continue;
      }
      out.set(page.id, keep(page.id, stateOf(scope, resolveScope(scope, reads), sameWorkspace)));
    }
    last.current = out;
    return out;
  }, [layout, layoutWorkspaceId, workspaceId, store, snap, contactsKey, contacts, members, userId]);
}

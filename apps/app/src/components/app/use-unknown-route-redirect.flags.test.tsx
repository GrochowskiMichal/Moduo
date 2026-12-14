// SF-8: the redirect waits until the flag store has started, so reloading a
// flagged-on module's page keeps it; once started, a flagged-off module's URL
// bounces like any unknown route.
import { afterEach, describe, expect, it } from "@rstest/core";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";

import { useUnknownRouteRedirect } from "./use-unknown-route-redirect";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The chrome as AppChrome runs it: the flag store starts in an effect, after the first render. */
function buildApp(flagOnceStarted: boolean) {
  function Chrome() {
    const [started, setStarted] = useState(false);
    useEffect(() => setStarted(true), []);
    const nav = started && flagOnceStarted ? ["/", "/wiki"] : ["/"];
    useUnknownRouteRedirect(nav, started);
    return <Outlet />;
  }
  const rootRoute = createRootRoute({ component: Chrome });
  const routes = ["/", "/wiki"].map((path) =>
    createRoute({ getParentRoute: () => rootRoute, path, component: () => <p>{path}</p> }),
  );
  return createRouter({
    routeTree: rootRoute.addChildren(routes),
    history: createMemoryHistory({ initialEntries: ["/wiki"] }),
  });
}

let root: Root | null = null;
afterEach(() => {
  root?.unmount();
  root = null;
  document.body.innerHTML = "";
});

async function load(router: ReturnType<typeof buildApp>) {
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  root.render(<RouterProvider router={router} />);
  await sleep(50);
  return router.state.location.pathname;
}

describe("useUnknownRouteRedirect with flags", () => {
  it("keeps a reload of a flagged-on module's page", async () => {
    expect(await load(buildApp(true))).toBe("/wiki");
  });

  it("bounces a flagged-off module's URL once the store has started", async () => {
    expect(await load(buildApp(false))).toBe("/");
  });
});

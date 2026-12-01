import { afterEach, describe, expect, it } from "@rstest/core";

import type { ModuoRuntime } from "@/lib/runtime";

import { inviteAfterSignIn, JOINER_ONBOARDING_PATH } from "./accept-invite";
import {
  InviteEmailMismatchError,
  joinPath,
  PENDING_JOIN_KEY,
  setPendingJoin,
} from "./invite-join";

function runtime(join: () => Promise<unknown>, workspaces: { id: string }[] = []) {
  const order: string[] = [];
  const rt = {
    workspace: {
      list: async () => {
        order.push("list");
        return workspaces;
      },
      joinInvite: async () => {
        order.push("join");
        return join();
      },
    },
  } as unknown as ModuoRuntime;
  return { rt, order };
}

const TOKEN = "ab+cd/ef==";

afterEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("inviteAfterSignIn: where I2's code leads (AO-7 AC8)", () => {
  it("someone new joins, then the joiner's onboarding (You, then What you'll run)", async () => {
    window.sessionStorage.setItem("moduo:auth_resolving", "1");
    const { rt, order } = runtime(async () => ({ workspace_id: "w-north" }));
    expect(await inviteAfterSignIn(TOKEN)(rt, true, "u-tom")).toBe(JOINER_ONBOARDING_PATH);
    expect(JOINER_ONBOARDING_PATH).toBe("/onboarding?joined=1");
    // Their workspaces are read before the join, so the one joined doesn't count.
    expect(order).toEqual(["list", "join"]);
    expect(window.sessionStorage.getItem("moduo:auth_resolving")).toBeNull();
  });

  it("an account that already had a workspace goes straight into the one it joined", async () => {
    const { rt } = runtime(async () => ({ workspace_id: "w-north" }), [{ id: "w-own" }]);
    expect(await inviteAfterSignIn(TOKEN)(rt, false, "u-tom")).toBe("/");
  });

  it("an account with no workspace yet still gets the joiner's onboarding", async () => {
    const { rt } = runtime(async () => ({ workspace_id: "w-north" }));
    expect(await inviteAfterSignIn(TOKEN)(rt, false, "u-tom")).toBe(JOINER_ONBOARDING_PATH);
  });

  it("already a member counts as joined", async () => {
    const { rt } = runtime(async () => {
      throw new Error("You're already a member of this workspace.");
    }, [{ id: "w-north" }]);
    expect(await inviteAfterSignIn(TOKEN)(rt, false, "u-tom")).toBe("/");
  });

  it("a refused join goes back to /join with the reason; a failed one to try again", async () => {
    const cases: [Error, string][] = [
      [
        new InviteEmailMismatchError("t•••@becker.studio"),
        `${joinPath(TOKEN)}&refused=other_address`,
      ],
      [new Error("Invalid or expired invite"), `${joinPath(TOKEN)}&refused=gone`],
      [new Error("Failed to fetch"), joinPath(TOKEN)],
      // A lapsed session isn't a dead invite.
      [new Error("Not signed in"), joinPath(TOKEN)],
    ];
    for (const [err, path] of cases) {
      const { rt } = runtime(async () => {
        throw err;
      });
      expect(await inviteAfterSignIn(TOKEN)(rt, true, "u-tom")).toBe(path);
    }
  });

  it("drops a pending join left from an earlier visit, so sign-in never loops back to it", async () => {
    setPendingJoin("old-token");
    const { rt } = runtime(async () => ({ workspace_id: "w-north" }));
    await inviteAfterSignIn(TOKEN)(rt, true, "u-tom");
    expect(window.localStorage.getItem(PENDING_JOIN_KEY)).toBeNull();
  });
});

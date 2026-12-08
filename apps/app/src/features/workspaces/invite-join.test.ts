import { afterEach, describe, expect, it } from "@rstest/core";

import {
  InviteEmailMismatchError,
  isInviteEmailMismatch,
  joinPath,
  parseInvitePreview,
  PENDING_JOIN_KEY,
  PENDING_JOIN_TTL_MS,
  setPendingJoin,
  takePendingJoin,
} from "./invite-join";

afterEach(() => window.localStorage.clear());

describe("pending join", () => {
  it("is read once", () => {
    setPendingJoin("ab+cd/ef==");
    expect(takePendingJoin()).toBe("ab+cd/ef==");
    expect(takePendingJoin()).toBeNull();
    expect(window.localStorage.getItem(PENDING_JOIN_KEY)).toBeNull();
  });

  it("is dropped after a day, so an abandoned invite doesn't hijack a later sign-in", () => {
    setPendingJoin("ab+cd/ef==", 0);
    expect(takePendingJoin(PENDING_JOIN_TTL_MS + 1)).toBeNull();
    expect(window.localStorage.getItem(PENDING_JOIN_KEY)).toBeNull();
    setPendingJoin("ab+cd/ef==", 0);
    expect(takePendingJoin(PENDING_JOIN_TTL_MS)).toBe("ab+cd/ef==");
  });

  it("still reads a bare token an older build wrote", () => {
    window.localStorage.setItem(PENDING_JOIN_KEY, "ab+cd/ef==");
    expect(takePendingJoin()).toBe("ab+cd/ef==");
  });

  it("links to /join with the token encoded (invite tokens are base64)", () => {
    expect(joinPath("ab+cd/ef==")).toBe("/join?invite=ab%2Bcd%2Fef%3D%3D");
  });
});

describe("invite for another address (AC35)", () => {
  it("recognises the accept function's refusal", () => {
    expect(isInviteEmailMismatch("invite_email_mismatch")).toBe(true);
    expect(isInviteEmailMismatch("Invalid or expired invite")).toBe(false);
  });

  it("says which address the invite is for, masked", () => {
    const error = new InviteEmailMismatchError("t•••@becker.studio");
    expect(error.maskedEmail).toBe("t•••@becker.studio");
    expect(error.message).toBe(
      "This invite is for t•••@becker.studio. Sign in with that address to join.",
    );
  });

  it("never shows a hint that isn't a masked address", () => {
    for (const hint of [
      undefined,
      "",
      "tom@becker.studio",
      "<b>x</b>•••@a",
      "t•••@becker studio",
    ]) {
      const error = new InviteEmailMismatchError(hint);
      expect(error.maskedEmail).toBeNull();
      expect(error.message).toBe(
        "This invite is for a different email address. Sign in with that address to join.",
      );
    }
  });
});

describe("invite preview (AO-S2)", () => {
  const names = { workspace_name: "Northwind Studio", inviter_name: "Jamie Ross" };

  it("reads a valid invite with its role and address", () => {
    expect(
      parseInvitePreview({
        state: "valid",
        ...names,
        role_name: "Member",
        role_key: "member",
        email: "tom@becker.studio",
      }),
    ).toEqual({
      state: "valid",
      workspaceName: "Northwind Studio",
      inviterName: "Jamie Ross",
      roleName: "Member",
      roleKey: "member",
      email: "tom@becker.studio",
    });
  });

  it("keeps a custom role's name and no system key", () => {
    const preview = parseInvitePreview({
      state: "valid",
      ...names,
      inviter_name: null,
      role_name: "Designer",
      role_key: null,
      email: "tom@becker.studio",
    });
    expect(preview).toMatchObject({ roleName: "Designer", roleKey: null, inviterName: null });
  });

  it("reads another address with its masked hint only", () => {
    expect(
      parseInvitePreview({ state: "other_address", ...names, email_hint: "t•••@becker.studio" }),
    ).toEqual({
      state: "other_address",
      workspaceName: "Northwind Studio",
      inviterName: "Jamie Ross",
      maskedEmail: "t•••@becker.studio",
    });
  });

  it("reads used and expired with the names", () => {
    for (const state of ["used", "expired"] as const) {
      expect(parseInvitePreview({ state, ...names })).toEqual({
        state,
        workspaceName: "Northwind Studio",
        inviterName: "Jamie Ross",
      });
    }
  });

  it("reads not_found and rate_limited bare, whatever else came", () => {
    expect(parseInvitePreview({ state: "not_found", ...names })).toEqual({ state: "not_found" });
    expect(parseInvitePreview({ state: "rate_limited" })).toEqual({ state: "rate_limited" });
  });

  it("turns anything malformed into unavailable, never a half-filled card", () => {
    for (const raw of [
      null,
      "valid",
      {},
      { state: "joined", ...names },
      { state: "used" },
      { state: "valid", ...names, role_name: "Member" },
      { state: "other_address", ...names, email_hint: "tom@becker.studio" },
    ]) {
      expect(parseInvitePreview(raw)).toEqual({ state: "unavailable" });
    }
  });
});

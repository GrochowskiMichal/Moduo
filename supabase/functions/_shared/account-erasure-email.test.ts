import { describe, expect, it } from "@rstest/core";

import {
  deleteAccount,
  ErasureError,
  type ErasureStep,
} from "./account-erasure.ts";
import {
  ids,
  ME,
  me,
  MY_EMAIL,
  OTHER,
  world,
} from "./account-erasure.fakes.ts";

async function failedStep(run: Promise<unknown>): Promise<ErasureStep> {
  const err = await run.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ErasureError);
  return (err as ErasureError).step;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("deleteAccount — email records and the A2 email (TX-8)", () => {
  it("erases the address's outbox rows, subscription and do-not-email entry, and nobody else's", async () => {
    const { db, deps } = world();
    db.tables.email_suppressions.push({ email: "someone@example.com", reason: "complaint" });

    await deleteAccount(deps, me);

    expect(ids(db.rows("email_outbox"))).toEqual(["out-4", "out-5"]);
    expect(db.rows("email_subscriptions").map((r) => r.email)).toEqual(["other@example.com"]);
    expect(db.rows("email_suppressions").map((r) => r.email)).toEqual([
      "other@example.com",
      "someone@example.com",
    ]);
  });

  it("erases other people's emails that name the address (an invite it sent, owner and removal notices)", async () => {
    const { db, deps } = world();
    db.tables.email_outbox.push(
      { id: "invite-from-me", to_email: "guest@example.com", to_user_id: null, payload: { inviter_email: MY_EMAIL } },
      { id: "owner-by-me", to_email: "other@example.com", to_user_id: OTHER, payload: { by_email: MY_EMAIL } },
      { id: "invite-from-other", to_email: "guest@example.com", to_user_id: null, payload: { inviter_email: "other@example.com" } },
    );

    await deleteAccount(deps, me);

    expect(ids(db.rows("email_outbox"))).toEqual(["out-4", "out-5", "invite-from-other"]);
  });

  it("sends A2 once, after the auth user is gone and the email rows are erased", async () => {
    const { db, farewell, deps } = world();
    let seenAtSend: { userGone: boolean; outbox: unknown[] } | null = null;
    farewell.onSend = () => {
      seenAtSend = { userGone: !db.users.has(ME), outbox: ids(db.rows("email_outbox")) };
    };

    const result = await deleteAccount(deps, me);

    expect(result).toEqual({ status: "deleted", warnings: [] });
    expect(farewell.sent).toHaveLength(1);
    expect(farewell.sent[0]).toMatchObject({
      userId: ME,
      email: MY_EMAIL,
      zone: "Asia/Tokyo",
      hadBilling: true,
    });
    expect(Number.isNaN(Date.parse(farewell.sent[0].deletedAt))).toBe(false);
    expect(seenAtSend).toEqual({ userGone: true, outbox: ["out-4", "out-5"] });
  });

  it("sends nothing when the deletion is blocked or a step fails", async () => {
    const blocked = world();
    blocked.db.tables.workspace_members.push({ workspace_id: "ws-solo", user_id: OTHER });
    expect((await deleteAccount(blocked.deps, me)).status).toBe("blocked");
    expect(blocked.farewell.sent).toEqual([]);

    const failing = world();
    failing.db.fail = { table: "email_subscriptions", op: "delete" };
    expect(await failedStep(deleteAccount(failing.deps, me))).toBe("email");
    expect(failing.db.users.has(ME)).toBe(true);
    expect(failing.farewell.sent).toEqual([]);

    // The retry finishes, and only then is A2 sent.
    failing.db.fail = null;
    expect((await deleteAccount(failing.deps, me)).status).toBe("deleted");
    expect(failing.farewell.sent).toHaveLength(1);
  });

  it("a retry after a failed email or auth step still sees the do-not-email entry and sends no A2", async () => {
    const { db, farewell, deps } = world();
    db.tables.email_suppressions.push({ email: MY_EMAIL, reason: "complaint" });
    db.fail = { table: "email_subscriptions", op: "delete" };
    expect(await failedStep(deleteAccount(deps, me))).toBe("email");
    db.fail = null;
    const deleteUser = db.auth.admin.deleteUser;
    db.auth.admin.deleteUser = async () => ({ error: { message: "auth unavailable", status: 503 } });
    expect(await failedStep(deleteAccount(deps, me))).toBe("auth");
    expect(db.rows("email_suppressions").map((r) => r.email)).toContain(MY_EMAIL);

    db.auth.admin.deleteUser = deleteUser;
    const result = await deleteAccount(deps, me);

    expect(result).toEqual({ status: "deleted", warnings: ["farewell_skipped_suppressed"] });
    expect(farewell.sent).toEqual([]);
    expect(db.rows("email_suppressions").map((r) => r.email)).toEqual(["other@example.com"]);
  });

  it("erases the do-not-email entry after the auth user, and only warns when that fails", async () => {
    const { db, farewell, deps } = world();
    db.tables.email_suppressions.push({ email: MY_EMAIL, reason: "manual" });
    // On the list, so no A2; erasing the entry afterwards fails.
    db.fail = { table: "email_suppressions", op: "delete" };

    const result = await deleteAccount(deps, me);

    expect(result).toEqual({
      status: "deleted",
      warnings: ["farewell_skipped_suppressed", "suppression_not_erased: email_suppressions: delete email_suppressions failed"],
    });
    expect(db.users.has(ME)).toBe(false);
    expect(farewell.sent).toEqual([]);
  });

  it("still finishes the deletion when the send fails, with a warning", async () => {
    const { db, farewell, deps } = world();
    farewell.failWith = new Error("resend_http_500");

    const result = await deleteAccount(deps, me);

    expect(result).toEqual({ status: "deleted", warnings: ["farewell_failed: resend_http_500"] });
    expect(db.users.has(ME)).toBe(false);
    expect(ids(db.rows("email_outbox"))).toEqual(["out-4", "out-5"]);
  });

  it("sends no A2 to an address on the do-not-email list, but still erases the entry", async () => {
    const { db, farewell, deps } = world();
    db.tables.email_suppressions.push({ email: MY_EMAIL, reason: "complaint" });

    const result = await deleteAccount(deps, me);

    expect(result).toEqual({ status: "deleted", warnings: ["farewell_skipped_suppressed"] });
    expect(farewell.sent).toEqual([]);
    expect(db.rows("email_suppressions").map((r) => r.email)).toEqual(["other@example.com"]);
  });

  it("without a confirmed address: no A2, and only the rows tied to the account id go", async () => {
    const { db, farewell, deps } = world();

    await deleteAccount(deps, { id: ME, email: null });

    expect(farewell.sent).toEqual([]);
    // out-2 (the waitlist invite to the address) can't be told apart from someone else's.
    expect(ids(db.rows("email_outbox"))).toEqual(["out-2", "out-4", "out-5"]);
    expect(db.rows("email_subscriptions").map((r) => r.email)).toEqual(["other@example.com"]);
  });

  it("leaves the plan line out when there was no Stripe customer, and dates in UTC without a zone", async () => {
    const { db, stripe, farewell, deps } = world();
    db.tables.profiles = db.rows("profiles").map((p) => (p.id === ME ? { ...p, stripe_customer_id: null } : p));
    stripe.customersById.delete("cus_me");
    db.tables.user_preferences = [];

    await deleteAccount(deps, me);

    expect(farewell.sent[0]).toMatchObject({ hadBilling: false, zone: null });
  });

  it("warns, and still deletes, when Resend isn't configured", async () => {
    const { db, deps } = world();

    const result = await deleteAccount({ ...deps, farewell: null }, me);

    expect(result).toEqual({ status: "deleted", warnings: ["farewell_not_configured"] });
    expect(db.users.has(ME)).toBe(false);
  });
});

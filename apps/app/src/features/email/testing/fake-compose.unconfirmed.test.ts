// macro-unconfirmed-send: a send the server may already have taken waits in the Outbox as
// `unconfirmed`; the fixture port never resends it on its own, and Resend or Discard is the
// user's call, as in the Rust `mail::send` store.

import { describe, expect, it } from "@rstest/core";

import { createFakeCompose } from "./fake-compose";

describe("fixture compose: unconfirmed sends", () => {
  it("stays unconfirmed through a drain and resends only when asked", async () => {
    const compose = createFakeCompose({ scenario: ["unconfirmed"] });
    const [item] = await compose.listOutbox();
    expect(item!.state).toBe("unconfirmed");
    compose.drain();
    expect(compose.sent).toHaveLength(0);
    expect(await compose.listOutbox()).toHaveLength(1);
    await compose.resendUnconfirmed(item!.id);
    expect((await compose.listOutbox())[0]!.state).toBe("pending");
    compose.drain();
    expect(compose.sent).toHaveLength(1);
    expect(await compose.listOutbox()).toHaveLength(0);
  });

  it("discard drops the send and its draft", async () => {
    const compose = createFakeCompose({ scenario: ["unconfirmed"] });
    const [item] = await compose.listOutbox();
    const { draftId } = await compose.discardUnconfirmed(item!.id);
    expect(draftId).toBe(item!.draftId);
    expect(await compose.listOutbox()).toHaveLength(0);
    expect(await compose.getDraft(item!.draftId!)).toBeNull();
    compose.drain();
    expect(compose.sent).toHaveLength(0);
  });

  it("ignores a pending send", async () => {
    const compose = createFakeCompose({ scenario: ["outbox"] });
    const [item] = await compose.listOutbox();
    expect(await compose.discardUnconfirmed(item!.id)).toEqual({ draftId: null });
    expect(await compose.listOutbox()).toHaveLength(1);
  });
});

// CV-21 (§14): a post through a key is a named delegate, "Alex Rivera · via
// Claude", with Alex's avatar and no app badge; v1's app posts (no person)
// keep the app's name alone. The same words in search hits.
import { describe, expect, it } from "@rstest/core";

import { authorOf } from "../find/chat-search-view";
import { mapSearchHit } from "../mappers";
import type { ChatPerson } from "../model";
import { message, YOU } from "../store/testing";
import { countNewSince } from "../timeline";
import { authorName, viaDi, viaKey } from "./rows";

const alex: ChatPerson = { userId: YOU, name: "Alex Rivera", avatarUrl: null, role: "member" };
const AT = "2026-10-16T10:00:00.000000+00:00";

describe("who wrote it (CV-21)", () => {
  it("a post through a key: the person, via the key", () => {
    const m = message("m1", "c1", AT, { authorKind: "api_key", authorLabel: "Claude" });
    expect(viaKey(m)).toBe(true);
    expect(authorName(m, alex)).toBe("Alex Rivera · via Claude");
    expect(authorName(m, undefined)).toBe("Former member · via Claude");
  });

  it("v1's app post: the app's name alone", () => {
    const m = message("m2", "c1", AT, { authorId: null, authorKind: "api_key", authorLabel: "CI" });
    expect(viaKey(m)).toBe(false);
    expect(authorName(m, undefined)).toBe("CI");
  });

  it("a post through a key bound to a D.I.: the D.I., never the person (ANW-3)", () => {
    const m = message("m4", "c1", AT, {
      authorKind: "api_key",
      authorLabel: "D.I. Alex",
      diId: "di-1",
    });
    expect(viaDi(m)).toBe(true);
    expect(viaKey(m)).toBe(false);
    expect(authorName(m, alex)).toBe("D.I. Alex");
    expect(viaDi(message("m5", "c1", AT, { authorKind: "api_key", authorLabel: "Claude" }))).toBe(
      false,
    );
  });

  it("a person's own post: their name", () => {
    expect(authorName(message("m3", "c1", AT), alex)).toBe("Alex Rivera");
  });

  it("search hits read the same", () => {
    const personOf = (id: string) => (id === YOU ? alex : undefined);
    const hit = {
      messageId: "m1",
      channelId: "c1",
      channelKind: "channel" as const,
      channelName: "builds",
      parentId: null,
      replyToId: null,
      createdAt: AT,
      snippet: "",
    };
    expect(authorOf({ ...hit, authorId: YOU, authorLabel: "Claude" }, personOf)).toBe(
      "Alex Rivera · via Claude",
    );
    expect(authorOf({ ...hit, authorId: null, authorLabel: "CI" }, personOf)).toBe("CI");
    expect(authorOf({ ...hit, authorId: YOU, authorLabel: null }, personOf)).toBe("Alex Rivera");
  });

  it("a D.I.'s post in search: the D.I.'s name alone, as in the stream (ANW-3)", () => {
    const personOf = (id: string) => (id === YOU ? alex : undefined);
    const hit = mapSearchHit({
      message_id: "m1",
      channel_id: "c1",
      channel_kind: "channel",
      channel_name: "builds",
      author_id: YOU,
      author_kind: "api_key",
      author_label: "D.I. Alex",
      created_at: AT,
      snippet: "",
      di_id: "di-1",
    });
    expect(hit?.diId).toBe("di-1");
    expect(authorOf(hit!, personOf)).toBe("D.I. Alex");
  });
});

describe("a post through your key is new to you (CV-21)", () => {
  it("counts in the stream's new-messages pill; your own writing doesn't", () => {
    const rows = [
      message("a", "c1", "2026-10-16T10:00:00.000000+00:00"),
      message("b", "c1", "2026-10-16T10:01:00.000000+00:00", {
        authorKind: "api_key",
        authorLabel: "CI",
      }),
      message("c", "c1", "2026-10-16T10:02:00.000000+00:00"),
    ];
    // Every row is YOU's: only the key's post counts.
    expect(countNewSince(rows, "a", YOU)).toBe(1);
  });
});

// HV-15 variant of benchmarks/escapes/822-4-stale-derived-field: a Trello comment's day is its UTC day, not the person's. Fails until the fix lands.
// Run: MODUO_HUNT=1 bun run --cwd apps/app test src/features/tasks/importers/trello.822-4.variant.test.ts
import { describe, expect, it } from "@rstest/core";

import { readTrello } from "./trello";

const hunt = process.env.MODUO_HUNT ? describe : describe.skip;

hunt("HV-15 variant 822-4: an imported Trello comment is dated a day late in the Americas", () => {
  it("Los Angeles: a comment written at 7 PM on Oct 19 is dated Oct 19", () => {
    const board = {
      name: "Launch",
      lists: [{ id: "l1", name: "To do", closed: false, pos: 1 }],
      cards: [{ id: "c1", shortLink: "abc", name: "Ship it", idList: "l1", pos: 1 }],
      actions: [
        {
          type: "commentCard",
          // 7 PM on Oct 19 in Los Angeles (PDT, UTC-7).
          date: "2026-10-20T02:00:00.000Z",
          data: { card: { id: "c1" }, text: "Looks good" },
          memberCreator: { fullName: "Ana Lee" },
        },
      ],
    };
    const plan = readTrello(board, "launch.json", "America/Los_Angeles");
    const comment = plan.projects[0]?.tasks[0]?.comments[0];
    expect(comment?.text).toBe("Looks good");
    expect(comment?.on).toBe("2026-10-19");
  });
});

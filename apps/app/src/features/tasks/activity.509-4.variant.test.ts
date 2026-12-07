// HV-15 variant of benchmarks/escapes/509-4-stale-derived-field: the trail line
// "set the due date to …" reads the payload's `due_date`, which the server mirrors
// as noon UTC of `due_on` (20261010171000), and shows that instant's local day. At
// UTC+12 to +14 (New Zealand in summer, Tonga, Kiribati) noon UTC is already the
// next day, so the trail names the day after the one picked. The payload carries
// `due_on` beside it. Fails until the fix lands.
// Run: MODUO_HUNT=1 bun run --cwd apps/app test src/features/tasks/activity.509-4.variant.test.ts

import { afterAll, beforeAll, describe, expect, it } from "@rstest/core";

import { formatDate } from "../../lib/time-format";
import { activityLine } from "./activity";

const hunt = process.env.MODUO_HUNT ? describe : describe.skip;

hunt(
  "HV-15 variant 509-4: the trail names the day after the picked due date east of UTC+12",
  () => {
    const zoneBefore = process.env.TZ;
    beforeAll(() => {
      process.env.TZ = "Pacific/Auckland";
    });
    afterAll(() => {
      if (zoneBefore === undefined) delete process.env.TZ;
      else process.env.TZ = zoneBefore;
    });

    it("Auckland: setting the due date to Dec 10 reads 'set the due date to Dec 10'", () => {
      // What tasks_op_update logs for a due date set to 2026-12-10 (teams_routing_fixes:
      // due_date as the row's noon-UTC mirror, due_on as the day itself).
      const line = activityLine({
        op: "tasks.update",
        payload: {
          fields: ["due_date"],
          due_date: { from: null, to: "2026-12-10T12:00:00+00:00" },
          due_on: { from: null, to: "2026-12-10" },
        },
      });
      const picked = formatDate(new Date(2026, 11, 10));
      expect(line).toBe(`set the due date to ${picked}`);
    });
  },
);

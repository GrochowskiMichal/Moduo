import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { taskRowSchema } from "../../supabase/functions/_shared/contracts/rows.ts";
import {
  TASK_STATUS_CATEGORIES,
  TASK_STATUSES,
} from "../../supabase/functions/_shared/contracts/vocabularies.ts";
import { buildTasksNative, renderAll } from "./export-contracts.ts";

const root = join(import.meta.dir, "../..");

describe("tasks-native.json (NT-1, AC5)", () => {
  test("the committed tasks-native.json matches the contracts", () => {
    const outputs = renderAll();
    for (const [path, text] of Object.entries(outputs)) {
      expect(
        readFileSync(join(root, path), "utf8"),
        `${path} is stale: run bun run native:contracts`,
      ).toBe(text);
    }
  });

  test("it carries the vocabularies and every task column", () => {
    const c = buildTasksNative();
    expect(c.vocabularies.task_statuses).toEqual([...TASK_STATUSES]);
    expect(c.vocabularies.task_status_categories).toEqual([...TASK_STATUS_CATEGORIES]);
    expect(Object.keys(c.rows.task.schema.properties).sort()).toEqual(
      Object.keys(taskRowSchema.shape).sort(),
    );
    expect(c.lax.task_status_categories).toBe("todo");
  });
});

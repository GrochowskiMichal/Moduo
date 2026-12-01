import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { bridgeFrom, callKey, moduoFile, NeedCall, readCalls, record } from "./connector-bridge";

describe("connector bridge", () => {
  it("answers a recorded call whatever the key order of its args", async () => {
    const b = bridgeFrom([
      {
        tool: "tasks_list",
        args: { limit: 200, category: "open" },
        result: [1],
      },
    ]);
    expect(await b.rpc("tasks_list", { category: "open", limit: 200 })).toEqual([1]);
    expect(b.missing).toEqual([]);
  });

  it("records each missing call once, in the order asked, and throws NeedCall", async () => {
    const b = bridgeFrom([]);
    const asks = [
      b.rpc("tasks_list", { category: "open" }),
      b.rpc("tasks_list", { category: "backlog" }),
      b.rpc("tasks_list", { category: "open" }),
    ];
    for (const a of asks) await expect(a).rejects.toBeInstanceOf(NeedCall);
    expect(b.missing.map((c) => c.args.category)).toEqual(["open", "backlog"]);
  });

  it("replays a recorded connector error as an error", async () => {
    const b = bridgeFrom([
      {
        tool: "notes_get",
        args: { note_id: "x" },
        result: { error: "Not found" },
      },
    ]);
    await expect(b.rpc("notes_get", { note_id: "x" })).rejects.toThrow("Not found");
  });

  it("records into the file, replacing an earlier answer to the same call", () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "bridge-")), "calls.json");
    expect(readCalls(file)).toEqual([]);
    record(file, "projects_list", {}, [{ id: "a" }]);
    record(file, "projects_list", {}, [{ id: "b" }]);
    const calls = JSON.parse(readFileSync(file, "utf8")).calls;
    expect(calls).toEqual([{ tool: "projects_list", args: {}, result: [{ id: "b" }] }]);
    expect(callKey("t", { b: 1, a: { d: 1, c: 2 } })).toBe(
      callKey("t", { a: { c: 2, d: 1 }, b: 1 }),
    );
  });

  it("reads --moduo <file> and refuses it without a path", () => {
    expect(moduoFile(["next", "--moduo", "/tmp/x.json"])).toBe("/tmp/x.json");
    expect(moduoFile(["next"])).toBeNull();
    expect(() => moduoFile(["--moduo"])).toThrow(/needs a file/);
  });
});

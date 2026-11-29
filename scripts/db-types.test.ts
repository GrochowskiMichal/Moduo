import { keepInternals, nullableRpcArgs } from "./db-types";

describe("nullableRpcArgs", () => {
  it("makes every Args member nullable, inline and multi-line", () => {
    const src = [
      "a: { Args: { p_id: string; p_note?: string }; Returns: Json }",
      "b: {",
      "  Args: {",
      "    p_ids?: string[]",
      '    p_kind: Database["public"]["Enums"]["kind"]',
      "  }",
      "  Returns: { id: string }[]",
      "}",
    ].join("\n");
    const out = nullableRpcArgs(src);
    expect(out).toContain("Args: { p_id: string | null; p_note?: string | null }; Returns: Json }");
    expect(out).toContain("p_ids?: string[] | null\n");
    expect(out).toContain('p_kind: Database["public"]["Enums"]["kind"] | null\n');
    expect(out).toContain("Returns: { id: string }[]");
  });

  it("handles overload unions and leaves never / already-nullable alone", () => {
    const src =
      "f: { Args: | { p_a: string } | { p_b: number | null }; Returns: Json }\ng: { Args: never; Returns: Json }";
    const out = nullableRpcArgs(src);
    expect(out).toContain("Args: | { p_a: string | null } | { p_b: number | null }; Returns");
    expect(out).toContain("g: { Args: never; Returns: Json }");
  });
});

describe("keepInternals", () => {
  const current = [
    "export type Database = {",
    "  // Allows to automatically instantiate createClient with right options",
    "  __InternalSupabase: {",
    '    PostgrestVersion: "14.18"',
    "  }",
    "  public: {}",
    "}",
    'type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">',
  ].join("\n");

  it("puts the current file's block into local types that lack it", () => {
    const local =
      'export type Database = {\n  public: {}\n}\ntype X = Omit<Database, "__InternalSupabase">';
    const out = keepInternals(local, current);
    expect(out).toContain(
      'export type Database = {\n  // Allows to automatically instantiate createClient with right options\n  __InternalSupabase: {\n    PostgrestVersion: "14.18"\n  }\n  public: {}',
    );
  });

  it("leaves types that have the block, and a first run with nothing to copy, alone", () => {
    expect(keepInternals(current, "")).toBe(current);
    const local = "export type Database = {\n  public: {}\n}";
    expect(keepInternals(local, "")).toBe(local);
  });
});

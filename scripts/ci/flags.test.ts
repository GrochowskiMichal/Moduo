import { describe, expect, it } from "bun:test";

import { declaredFlagKeys, unusedFlagKeys } from "./flags";

// AC20 (SF-8, specs/ship-fast.md): a flag key declared in FLAG_KEYS
// (apps/app/src/lib/flags.ts) but referenced nowhere else fails CI, so a
// flag whose gate was removed can't linger.

const FLAGS_SOURCE = `
export const FLAG_KEYS = {
  "wiki-module": { owner: "mike", removeBy: "2027-01-31" },
  forgotten: { owner: "maciej", removeBy: "2027-02-01" },
} as const satisfies Record<string, FlagMeta>;
`;

describe("declaredFlagKeys", () => {
  it("reads quoted and bare keys from FLAG_KEYS", () => {
    expect(declaredFlagKeys(FLAGS_SOURCE)).toEqual(["wiki-module", "forgotten"]);
  });

  it("reads an empty registry", () => {
    expect(
      declaredFlagKeys("export const FLAG_KEYS = {} as const satisfies Record<string, FlagMeta>;"),
    ).toEqual([]);
  });

  it("throws when it can't find FLAG_KEYS, so the check can't pass by reading nothing", () => {
    expect(() => declaredFlagKeys("export const OTHER = {};")).toThrow();
  });
});

describe("unusedFlagKeys", () => {
  it("names a key no other file references as a string", () => {
    const files = [
      {
        path: "apps/app/src/components/app/app-chrome-constants.ts",
        text: `{ href: "/wiki", flag: "wiki-module" }`,
      },
      {
        path: "apps/app/src/features/x.tsx",
        text: `// forgotten is only in a comment, not a string`,
      },
    ];
    expect(unusedFlagKeys(FLAGS_SOURCE, files)).toEqual(["forgotten"]);
  });

  it("doesn't count a test, or a key inside a longer string", () => {
    const files = [
      {
        path: "apps/app/src/features/x.test.tsx",
        text: `useFlag("wiki-module"); useFlag("forgotten")`,
      },
      { path: "apps/app/src/features/y.tsx", text: `const s = "not-wiki-module-really";` },
    ];
    expect(unusedFlagKeys(FLAGS_SOURCE, files)).toEqual(["wiki-module", "forgotten"]);
  });

  it("holds for the repo: every declared key is used", async () => {
    const { repoUnusedFlagKeys } = await import("./flags");
    expect(await repoUnusedFlagKeys()).toEqual([]);
  });
});

describe("holes the SF-8 review found", () => {
  it("doesn't count a key in a comment or a story", () => {
    const files = [
      {
        path: "apps/app/src/features/x.tsx",
        text: `// TODO useFlag("wiki-module")\n/* useFlag("forgotten") */`,
      },
      { path: "apps/app/src/features/x.stories.tsx", text: `useFlag("forgotten")` },
    ];
    expect(unusedFlagKeys(FLAGS_SOURCE, files)).toEqual(["wiki-module", "forgotten"]);
  });

  it("reads an entry whose value isn't an object literal, and fails on one it can't read", () => {
    const meta = `export const FLAG_KEYS = { "wiki-module": META, other: { owner: "mike", removeBy: "2027-01-01" } } as const;`;
    expect(declaredFlagKeys(meta)).toEqual(["wiki-module", "other"]);
    expect(() => declaredFlagKeys("export const FLAG_KEYS = { ...MORE } as const;")).toThrow();
  });
});

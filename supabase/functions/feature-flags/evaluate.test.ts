// The feature-flags evaluator (SF-7, specs/ship-fast.md AC15, AC17): our own
// small subset of PostHog's local evaluation. Boolean flags, release
// conditions on the properties we send, the operators exact, is_not,
// icontains and is_set, and PostHog's rollout hash. Anything else is off.

import { describe, expect, it } from "@rstest/core";

import { evaluateFlag, evaluateFlags, type FlagProperties, postHogHash } from "./evaluate.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const WORKSPACE = "22222222-2222-4222-8222-222222222222";

const PROPS: FlagProperties = {
  platform: "desktop",
  environment: "production",
  workspace_id: WORKSPACE,
  build: "1.42.0",
};

/** A boolean flag with one release condition. */
function flag(group: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return { id: 1, key: "new-thing", active: true, filters: { groups: [group] }, ...extra };
}

function prop(key: string, operator: string | undefined, value: unknown, type = "person") {
  return { key, operator, value, type };
}

/**
 * PostHog's own conformance vector: posthog-node's "is consistent for simple
 * flags" (packages/node/src/__tests__/feature-flags.spec.ts in PostHog/posthog-js),
 * the flag `simple-flag` at a 45 % rollout for `distinct_id_0` … `distinct_id_99`.
 */
const SIMPLE_FLAG_45 = [
  false, true, true, false, true, false, false, true, false, true,
  false, true, true, false, true, false, false, false, true, true,
  false, true, false, false, true, false, true, true, false, false,
  false, true, true, true, true, false, false, false, false, false,
  false, true, true, false, true, true, false, false, false, true,
  true, false, false, false, false, true, false, true, false, true,
  false, true, true, false, true, false, true, false, true, true,
  false, false, true, false, false, true, false, true, false, false,
  true, false, false, false, true, true, false, true, true, false,
  true, true, true, true, true, false, true, true, false, false,
];

describe("postHogHash", () => {
  it("is sha1('<key>.<distinct id>') read as the first 15 hex digits over 0xfffffffffffffff", () => {
    const h = postHogHash("simple-flag", "distinct_id_0");
    expect(h).toBeGreaterThanOrEqual(0);
    expect(h).toBeLessThanOrEqual(1);
    // Deterministic: the same person lands in the same bucket every time.
    expect(postHogHash("simple-flag", "distinct_id_0")).toBe(h);
    expect(postHogHash("other-flag", "distinct_id_0")).not.toBe(h);
  });
});

describe("evaluateFlag: rollout", () => {
  it("matches PostHog's results for a 45 % rollout on its conformance vector", () => {
    const simple = { id: 1, key: "simple-flag", active: true, filters: { groups: [{ properties: [], rollout_percentage: 45 }] } };
    const got = SIMPLE_FLAG_45.map((_, i) => evaluateFlag(simple, `distinct_id_${i}`, {}).value);
    expect(got).toEqual(SIMPLE_FLAG_45);
  });

  it("is on for everyone at 100 % and when the condition has no rollout percentage", () => {
    expect(evaluateFlag(flag({ properties: [], rollout_percentage: 100 }), USER, PROPS).value).toBe(true);
    expect(evaluateFlag(flag({ properties: [] }), USER, PROPS).value).toBe(true);
    expect(evaluateFlag(flag({ properties: [], rollout_percentage: null }), USER, PROPS).value).toBe(true);
  });

  it("is off for everyone at 0 %", () => {
    const zero = flag({ properties: [], rollout_percentage: 0 });
    for (let i = 0; i < 50; i += 1) expect(evaluateFlag(zero, `distinct_id_${i}`, {}).value).toBe(false);
  });
});

describe("evaluateFlag: release conditions", () => {
  it("targets user ids with `id` or `distinct_id`, exact, as a list", () => {
    for (const key of ["id", "distinct_id"]) {
      const founders = flag({ properties: [prop(key, "exact", [USER, "someone-else"])], rollout_percentage: 100 });
      expect(evaluateFlag(founders, USER, PROPS).value).toBe(true);
      expect(evaluateFlag(founders, "33333333-3333-4333-8333-333333333333", PROPS).value).toBe(false);
    }
  });

  it("compares exact without regard to case, and a missing operator means exact", () => {
    expect(evaluateFlag(flag({ properties: [prop("platform", "exact", "Desktop")] }), USER, PROPS).value).toBe(true);
    expect(evaluateFlag(flag({ properties: [prop("platform", undefined, "desktop")] }), USER, PROPS).value).toBe(true);
    expect(evaluateFlag(flag({ properties: [prop("platform", "exact", "web")] }), USER, PROPS).value).toBe(false);
  });

  it("is_not is the negation of exact", () => {
    expect(evaluateFlag(flag({ properties: [prop("environment", "is_not", "production")] }), USER, PROPS).value).toBe(false);
    expect(evaluateFlag(flag({ properties: [prop("environment", "is_not", ["staging", "development"])] }), USER, PROPS).value).toBe(true);
  });

  it("icontains is a case-insensitive substring match", () => {
    expect(evaluateFlag(flag({ properties: [prop("build", "icontains", "1.42")] }), USER, PROPS).value).toBe(true);
    expect(evaluateFlag(flag({ properties: [prop("environment", "icontains", "PROD")] }), USER, PROPS).value).toBe(true);
    expect(evaluateFlag(flag({ properties: [prop("build", "icontains", "2.1")] }), USER, PROPS).value).toBe(false);
  });

  it("is_set is true only when we sent the property", () => {
    expect(evaluateFlag(flag({ properties: [prop("workspace_id", "is_set", "is_set")] }), USER, PROPS).value).toBe(true);
    const noWorkspace = { ...PROPS, workspace_id: undefined };
    expect(evaluateFlag(flag({ properties: [prop("workspace_id", "is_set", "is_set")] }), USER, noWorkspace).value).toBe(false);
  });

  it("needs every property of a condition (AND) and any one condition (OR)", () => {
    const both = flag({ properties: [prop("platform", "exact", "desktop"), prop("environment", "exact", "staging")] });
    expect(evaluateFlag(both, USER, PROPS).value).toBe(false);
    const either = {
      id: 1,
      key: "new-thing",
      active: true,
      filters: {
        groups: [
          { properties: [prop("environment", "exact", "staging")], rollout_percentage: 100 },
          { properties: [prop("workspace_id", "exact", [WORKSPACE])], rollout_percentage: 100 },
        ],
      },
    };
    expect(evaluateFlag(either, USER, PROPS).value).toBe(true);
  });

  it("applies the rollout only once the properties match", () => {
    const desktopOnly = flag({ properties: [prop("platform", "exact", "desktop")], rollout_percentage: 100 });
    expect(evaluateFlag(desktopOnly, USER, { ...PROPS, platform: "web" }).value).toBe(false);
  });
});

describe("evaluateFlag: off by default", () => {
  it("is off when the flag is inactive, deleted or has no conditions", () => {
    expect(evaluateFlag(flag({ properties: [] }, { active: false }), USER, PROPS).value).toBe(false);
    expect(evaluateFlag(flag({ properties: [] }, { deleted: true }), USER, PROPS).value).toBe(false);
    expect(evaluateFlag({ id: 1, key: "new-thing", active: true, filters: { groups: [] } }, USER, PROPS).value).toBe(false);
    expect(evaluateFlag({ id: 1, key: "new-thing", active: true }, USER, PROPS).value).toBe(false);
  });

  it("is off, and says why, for a condition outside the subset", () => {
    const cases: Array<[string, unknown]> = [
      ["cohort", flag({ properties: [{ key: "id", value: 12, type: "cohort" }] })],
      ["flag dependency", flag({ properties: [{ key: "other", value: true, type: "flag", operator: "flag_evaluates_to" }] })],
      ["group property", flag({ properties: [prop("name", "exact", "Acme", "group")] })],
      ["an operator we don't support", flag({ properties: [prop("build", "regex", "^1\\.")] })],
      ["a property we don't send", flag({ properties: [prop("email", "icontains", "@moduo.app")] })],
      ["a negated property", flag({ properties: [{ ...prop("platform", "exact", "web"), negation: true }] })],
      [
        "multivariate",
        {
          id: 1,
          key: "new-thing",
          active: true,
          filters: {
            groups: [{ properties: [], rollout_percentage: 100 }],
            multivariate: { variants: [{ key: "a", rollout_percentage: 50 }, { key: "b", rollout_percentage: 50 }] },
          },
        },
      ],
      ["a group-based flag", flag({ properties: [] }, { filters: { groups: [{ properties: [] }], aggregation_group_type_index: 0 } })],
    ];
    for (const [why, definition] of cases) {
      const result = evaluateFlag(definition, USER, PROPS);
      expect(result.value, why).toBe(false);
      expect(result.unsupported, why).toBeTruthy();
    }
  });

  it("is off when a property we support wasn't sent (no workspace yet)", () => {
    const result = evaluateFlag(flag({ properties: [prop("workspace_id", "exact", [WORKSPACE])] }), USER, {});
    expect(result.value).toBe(false);
    expect(result.unsupported).toBeFalsy();
  });
});

describe("evaluateFlags", () => {
  it("answers every defined key, skips malformed entries, and lists the unsupported ones", () => {
    const result = evaluateFlags(
      [
        flag({ properties: [] }),
        { ...flag({ properties: [] }), key: "off-thing", active: false },
        { ...flag({ properties: [{ key: "id", value: 1, type: "cohort" }] }), key: "cohort-thing" },
        { nope: true },
        null,
      ],
      USER,
      PROPS,
    );
    expect(result.flags).toEqual({ "new-thing": true, "off-thing": false, "cohort-thing": false });
    expect(result.unsupported).toEqual(["cohort-thing"]);
  });
});

describe("evaluateFlag: definitions the validator found (SF-7 review)", () => {
  it("is off, never throws, for a malformed property, and the other flags still evaluate", () => {
    const broken = { ...flag({ properties: [{ key: "platform", operator: "exact", type: "person" }] }), key: "broken" };
    const result = evaluateFlags([broken, flag({ properties: [] })], USER, PROPS);
    expect(result.flags).toEqual({ broken: false, "new-thing": true });
    expect(result.unsupported).toEqual(["broken"]);
    const weird = { ...flag({ properties: [] }), key: "weird", filters: { groups: [{ properties: [{ key: "platform", value: { a: 1 } }] }] } };
    expect(evaluateFlag(weird, USER, PROPS).value).toBe(false);
  });

  it("is off with experience continuity, which posthog-node won't evaluate locally either", () => {
    const result = evaluateFlag(flag({ properties: [], rollout_percentage: 100 }, { ensure_experience_continuity: true }), USER, PROPS);
    expect(result.value).toBe(false);
    expect(result.unsupported).toBeTruthy();
  });
});

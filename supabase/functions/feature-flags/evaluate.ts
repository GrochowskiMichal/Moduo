/**
 * The feature-flags evaluator (SF-7, specs/ship-fast.md): our own small subset
 * of PostHog's local evaluation, so the person's id never goes to PostHog.
 *
 * Supported: boolean flags whose release conditions (`filters.groups`) test
 * person properties from the list below with the operators exact, is_not,
 * icontains and is_set, and PostHog's rollout hash. A condition matches when
 * all its properties match and the person falls inside its rollout; a flag is
 * on when any condition matches.
 *
 * Anything else (cohorts, flag dependencies, group or other property types,
 * negation, other operators, properties we don't send, multivariate, group
 * aggregation, holdouts, early access enrollment, experience continuity, or a
 * malformed definition) makes the whole flag off
 * and is reported as `unsupported`, so the function can log it.
 *
 * The rules mirror posthog-python's `feature_flags.py` (`_hash`,
 * `is_condition_match`, `_match_exact_property`, `_match_text_property`); the
 * rollout is checked against posthog-node's conformance vector in
 * evaluate.test.ts. `node:crypto` keeps the hash synchronous and runs in
 * both Deno and the Node tests.
 */

import { createHash } from "node:crypto";

/** The properties the app sends about the request. `id` / `distinct_id` is always the user id. */
export type FlagProperties = {
  platform?: string;
  environment?: string;
  workspace_id?: string;
  build?: string;
};

export type FlagResult = { value: boolean; unsupported?: string };

/** The person properties a release condition may test. */
const SUPPORTED_PROPERTIES = new Set(["id", "distinct_id", "platform", "environment", "workspace_id", "build"]);
const SUPPORTED_OPERATORS = new Set(["exact", "is_not", "icontains", "is_set"]);

/** PostHog's 0xFFFFFFFFFFFFFFF (15 hex digits). */
const LONG_SCALE = 0xfffffffffffffff;

/** PostHog's bucket for a person on a flag: sha1("<key>.<distinct id>"), first 15 hex digits, over LONG_SCALE. */
export function postHogHash(key: string, distinctId: string, salt = ""): number {
  const hex = createHash("sha1").update(`${key}.${distinctId}${salt}`, "utf8").digest("hex").slice(0, 15);
  return Number.parseInt(hex, 16) / LONG_SCALE;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A filter value as PostHog compares it: strings as they are, everything else JSON. */
function asText(value: unknown): string {
  return typeof value === "string" ? value : (JSON.stringify(value) ?? "");
}

/** ASCII-only lowercasing, as posthog-python's `_ascii_lower` (icontains). */
function asciiLower(text: string): string {
  return text.replace(/[A-Z]/g, (c) => c.toLowerCase());
}

class Unsupported extends Error {}

function propertyValue(key: string, distinctId: string, props: FlagProperties): string | undefined {
  if (key === "id" || key === "distinct_id") return distinctId;
  const value = props[key as keyof FlagProperties];
  return typeof value === "string" && value !== "" ? value : undefined;
}

type PropertyFilter = { key: string; operator: string; value: unknown };

/** The filter's key, operator and value; throws Unsupported for anything outside the subset. */
function checkedFilter(filter: unknown): PropertyFilter {
  if (!isRecord(filter)) throw new Unsupported("malformed property");
  const type = filter.type ?? "person";
  if (type !== "person") throw new Unsupported(`property type ${asText(type)}`);
  if (filter.negation) throw new Unsupported("negated property");
  const key = filter.key;
  if (typeof key !== "string" || !SUPPORTED_PROPERTIES.has(key)) throw new Unsupported(`property ${asText(key)}`);
  const operator = filter.operator ?? "exact";
  if (typeof operator !== "string" || !SUPPORTED_OPERATORS.has(operator)) {
    throw new Unsupported(`operator ${asText(operator)}`);
  }
  if (operator !== "is_set" && (filter.value === undefined || filter.value === null)) {
    throw new Unsupported("property without a value");
  }
  return { key, operator, value: filter.value };
}

/** Whether one property filter matches; throws Unsupported for anything outside the subset. */
function matchProperty(raw: unknown, distinctId: string, props: FlagProperties): boolean {
  const { key, operator, value } = checkedFilter(raw);
  const actual = propertyValue(key, distinctId, props);
  if (operator === "is_set") return actual !== undefined;
  // A property we support but didn't get (no workspace yet): the condition just doesn't match.
  if (actual === undefined) return false;

  if (operator === "icontains") return asciiLower(actual).includes(asciiLower(asText(value)));

  const wanted = Array.isArray(value) ? value : [value];
  const exact = wanted.some((candidate) => asText(candidate).toLowerCase() === actual.toLowerCase());
  return operator === "exact" ? exact : !exact;
}

function matchCondition(flagKey: string, condition: unknown, distinctId: string, props: FlagProperties): boolean {
  if (!isRecord(condition)) throw new Unsupported("malformed condition");
  if (condition.variant != null) throw new Unsupported("variant override");
  if (condition.aggregation_group_type_index != null) throw new Unsupported("group condition");
  const properties = condition.properties ?? [];
  if (!Array.isArray(properties)) throw new Unsupported("malformed properties");
  // Every property is checked (not short-circuited), so an unsupported one is found
  // even when an earlier one already fails.
  const results = properties.map((p) => matchProperty(p, distinctId, props));
  if (results.some((r) => !r)) return false;
  const rollout = condition.rollout_percentage;
  if (rollout === undefined || rollout === null) return true;
  if (typeof rollout !== "number" || !Number.isFinite(rollout)) throw new Unsupported("malformed rollout");
  return postHogHash(flagKey, distinctId) <= rollout / 100;
}

/** Throws Unsupported for a flag-level feature outside the subset. */
function assertSupportedFlag(definition: Record<string, unknown>, filters: Record<string, unknown>): void {
  if (definition.bucketing_identifier != null && definition.bucketing_identifier !== "distinct_id") {
    throw new Unsupported("device bucketing");
  }
  if (filters.aggregation_group_type_index != null) throw new Unsupported("group flag");
  const variants = isRecord(filters.multivariate) ? filters.multivariate.variants : undefined;
  if (Array.isArray(variants) && variants.length > 0) throw new Unsupported("multivariate");
  if (filters.holdout != null && filters.holdout !== false) throw new Unsupported("holdout");
  if (filters.super_groups != null || filters.feature_enrollment) throw new Unsupported("early access");
  // posthog-node won't evaluate these locally either: it needs the server's stored hash overrides.
  if (definition.ensure_experience_continuity) throw new Unsupported("experience continuity");
}

/** One flag definition (an entry of /flags/definitions' `flags`) for one person. */
export function evaluateFlag(definition: unknown, distinctId: string, props: FlagProperties): FlagResult {
  if (!isRecord(definition)) return { value: false, unsupported: "malformed flag" };
  if (definition.deleted === true || definition.active !== true) return { value: false };
  const key = typeof definition.key === "string" ? definition.key : "";
  const filters = definition.filters;
  if (!isRecord(filters)) return { value: false };
  try {
    assertSupportedFlag(definition, filters);
    const groups = Array.isArray(filters.groups) ? filters.groups : [];
    // Every condition is checked, so an unsupported one turns the flag off even
    // when another condition matches.
    const matches = groups.map((group) => matchCondition(key, group, distinctId, props));
    return { value: matches.some(Boolean) };
  } catch (error) {
    // A malformed definition is off too: one bad flag in the project never stops the others.
    return { value: false, unsupported: error instanceof Unsupported ? error.message : "malformed flag" };
  }
}

/** Every well-formed flag in the definitions, evaluated for one person. */
export function evaluateFlags(
  definitions: unknown,
  distinctId: string,
  props: FlagProperties,
): { flags: Record<string, boolean>; unsupported: string[] } {
  const flags: Record<string, boolean> = {};
  const unsupported: string[] = [];
  for (const definition of Array.isArray(definitions) ? definitions : []) {
    if (!isRecord(definition) || typeof definition.key !== "string" || definition.key === "") continue;
    const result = evaluateFlag(definition, distinctId, props);
    flags[definition.key] = result.value;
    if (result.unsupported) unsupported.push(definition.key);
  }
  return { flags, unsupported };
}

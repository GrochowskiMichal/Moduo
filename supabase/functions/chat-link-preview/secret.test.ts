// Links the preview reader never opens (CF-7): one-time and secret links. A
// plain GET can spend them (a sign-in link, an unsubscribe, an invite) or
// tell their sender the message was read, so they get no preview at all.

import { describe, expect, it } from "@rstest/core";

import { looksSecret, randomLooking } from "./secret.ts";

const secret = (raw: string) => looksSecret(new URL(raw));

describe("looksSecret", () => {
  it.each([
    "https://app.example/login?token=abc",
    "https://app.example/x?Code=1234",
    "https://api.example/file?key=k",
    "https://cdn.example/a.pdf?X-Amz-Signature=abc&sig=1",
    "https://cdn.example/a.pdf?signature=abc",
    "https://app.example/?auth=1",
    "https://app.example/?otp=123456",
    "https://app.example/?magic=1",
    "https://app.example/?verify=1",
    "https://app.example/?confirm=yes",
    "https://app.example/?reset=1",
    "https://news.example/?unsubscribe=1",
    "https://app.example/?invite=x",
    "https://app.example/?session=x",
    "https://app.example/?access_token=abc",
    "https://app.example/?ACCESS_TOKEN=abc",
    "https://app.example/?refresh_token=abc",
  ])("a secret-named parameter: %s", (raw) => {
    expect(secret(raw)).toBe(true);
  });

  it.each([
    "https://app.example/verify/abc",
    "https://app.example/account/confirm",
    "https://app.example/magic/x",
    "https://app.example/password/reset",
    "https://news.example/unsubscribe",
    "https://team.example/invite",
    "https://app.example/login",
    "https://app.example/signin",
    "https://app.example/auth/start",
    "https://app.example/oauth/callback",
    "https://app.example/email/verify-address",
    "https://app.example/reset-password",
  ])("a one-time path: %s", (raw) => {
    expect(secret(raw)).toBe(true);
  });

  it.each([
    "https://files.example/s/kq3ZbN8xR2vT7mPw5LcY9dHf",
    "https://files.example/d/7f3a9c2e8b1d4f6a0e5c9b2a7d4e1f8c",
    "https://app.example/share?id=Zx9Qm2LpR7tVb4Nc8KwYs3Hd",
  ])("a long random secret in the path or a value: %s", (raw) => {
    expect(secret(raw)).toBe(true);
  });

  it.each([
    "https://acmecorp.com/brand",
    "https://blog.example/how-we-built-our-design-system-in-2026",
    "https://www.example.com/products/Northwind-Hero-Version-3-Final",
    "https://shop.example/item/550e8400-e29b-41d4-a716-446655440000",
    "https://example.com/search?q=design+tokens&page=2",
    "https://example.com/docs/authoring-guide",
    "https://example.com/keynote?topic=security",
  ])("an ordinary page: %s", (raw) => {
    expect(secret(raw)).toBe(false);
  });

  it.each([
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://www.loom.com/share/0123456789abcdef0123456789abcdef?sid=3f2a1b9c-8d7e-4f6a-9b0c-1d2e3f4a5b6c",
    "https://www.figma.com/design/AbC123xyzQ8wLmN2pR4tVb/Northwind-hero-v3?node-id=1-2",
    "https://github.com/acme/site/commit/7f3a9c2e8b1d4f6a0e5c9b2a7d4e1f8c0a1b2c3d",
    "https://docs.google.com/document/d/1Zx9Qm2LpR7tVb4Nc8KwYs3HdQ8wLmN2pR4tVbAbCdEf/edit?usp=sharing",
  ])("a known rich site with its own ids: %s", (raw) => {
    expect(secret(raw)).toBe(false);
  });

  it("a known site still refuses a secret-named parameter", () => {
    expect(secret("https://docs.google.com/document/d/1AbC/edit?token=abc")).toBe(true);
  });
});

describe("randomLooking", () => {
  it("long hex with digits and letters, or mixed-case base64url with high entropy", () => {
    expect(randomLooking("7f3a9c2e8b1d4f6a0e5c9b2a")).toBe(true);
    expect(randomLooking("kq3ZbN8xR2vT7mPw5LcY9dHf")).toBe(true);
  });
  it("not words, short strings, uuids or a repeated character", () => {
    expect(randomLooking("how-we-built-our-design-system")).toBe(false);
    expect(randomLooking("kq3ZbN8xR2vT")).toBe(false);
    expect(randomLooking("550e8400-e29b-41d4-a716-446655440000")).toBe(false);
    expect(randomLooking("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1")).toBe(false);
    expect(randomLooking("Northwind-Hero-Version-3-Final")).toBe(false);
  });
});

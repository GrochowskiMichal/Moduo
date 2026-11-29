import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// AC10 (Harness v3): a session in this repo gets one Moduo server, at mcp.moduo.app, and one Supabase server.
// 2026-11-29: plus one server per business service (Cloudflare, Stripe, Resend, PostHog), each
// the vendor's own remote server signing in with OAuth, so no key ever sits in the file.
// What each is for and when an agent reaches for it: .claude/skills/stack/SKILL.md.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
type McpJson = {
  mcpServers: Record<string, { type?: string; url?: string; headers?: Record<string, string> }>;
};
const read = (rel: string): McpJson => JSON.parse(readFileSync(path.join(ROOT, rel), "utf8"));

describe(".mcp.json", () => {
  const servers = read(".mcp.json").mcpServers;

  it("has exactly one server per service", () => {
    expect(Object.keys(servers).sort()).toEqual([
      "cloudflare",
      "moduo",
      "posthog",
      "resend",
      "stripe",
      "supabase",
    ]);
    const urls = Object.values(servers).map((s) => s.url ?? "");
    expect(urls.filter((u) => u.includes("moduo"))).toHaveLength(1);
    expect(urls.filter((u) => u.includes("mcp.supabase.com"))).toHaveLength(1);
  });

  it("points each business service at its vendor's remote server, OAuth only", () => {
    expect(servers.cloudflare).toEqual({ type: "http", url: "https://mcp.cloudflare.com/mcp" });
    expect(servers.stripe).toEqual({ type: "http", url: "https://mcp.stripe.com" });
    expect(servers.resend).toEqual({ type: "http", url: "https://mcp.resend.com/mcp" });
    expect(servers.posthog).toEqual({ type: "http", url: "https://mcp.posthog.com/mcp" });
  });

  it("carries no key or header on any server", () => {
    for (const server of Object.values(servers)) expect(server.headers).toBeUndefined();
  });

  it("points moduo at https://mcp.moduo.app with no key: the connector signs in with OAuth", () => {
    expect(servers.moduo).toEqual({ type: "http", url: "https://mcp.moduo.app" });
  });

  it("matches the moduo-agent plugin's copy", () => {
    expect(read("tools/claude-plugins/moduo-agent/.mcp.json").mcpServers.moduo).toEqual(
      servers.moduo,
    );
  });
});

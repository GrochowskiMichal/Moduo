/**
 * Turn ANW on or off for one workspace (specs/anw-v1.md decision 2).
 *
 *   MODUO_PROD_SERVICE_ROLE_KEY=… bun run anw:enable <workspace-id> [--note "why"]
 *   MODUO_PROD_SERVICE_ROLE_KEY=… bun run anw:disable <workspace-id>
 *   bun run anw:enable|anw:disable <workspace-id> --local
 *
 * Writes the one workspace_features row with the service role after asking
 * first (rule 11). The cloud project's URL comes from MODUO_PROD_SUPABASE_URL,
 * else from .env.cloud.local (the parked cloud values, scripts/local/env.ts);
 * its service-role key only from MODUO_PROD_SERVICE_ROLE_KEY in the
 * environment, never from a file that env.ts rewrites. --local uses the local
 * stack's own URL and key from `supabase status`. Enabling then runs ANW's enable hook (anw__enable_workspace, ANW-7) when
 * it exists. Disabling deletes the switch row only: every other ANW row stays,
 * so turning it back on restores it.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Outcome = "enabled" | "disabled" | "cancelled";

export async function switchAnw(opts: {
  client: SupabaseClient;
  workspaceId: string;
  on: boolean;
  confirm: (question: string) => Promise<boolean>;
  note?: string;
}): Promise<Outcome> {
  const { client, workspaceId, on, confirm, note } = opts;
  if (!UUID.test(workspaceId)) throw new Error(`Not a workspace id: ${workspaceId}`);

  const found = await client
    .from("workspaces")
    .select("id, name")
    .eq("id", workspaceId)
    .maybeSingle();
  if (found.error) throw new Error(`Couldn't read the workspace: ${found.error.message}`);
  if (!found.data) throw new Error(`No workspace with id ${workspaceId}`);
  const name = (found.data as { name: string }).name;

  const question = `Turn ANW ${on ? "on" : "off"} for workspace "${name}" (${workspaceId})?`;
  if (!(await confirm(question))) return "cancelled";

  if (!on) {
    const del = await client
      .from("workspace_features")
      .delete()
      .eq("workspace_id", workspaceId)
      .eq("feature", "anw");
    if (del.error) throw new Error(`Couldn't turn ANW off: ${del.error.message}`);
    return "disabled";
  }

  // Re-enabling keeps the first enabled_at, and the note unless a new one is given.
  const row = {
    workspace_id: workspaceId,
    feature: "anw",
    ...(note === undefined ? {} : { note }),
  };
  const up = await client
    .from("workspace_features")
    .upsert(row, { onConflict: "workspace_id,feature" });
  if (up.error) throw new Error(`Couldn't turn ANW on: ${up.error.message}`);

  // ANW-7's hook; until it exists the switch alone is enough.
  const hook = await client.rpc("anw__enable_workspace", { p_workspace_id: workspaceId });
  if (hook.error && hook.error.code !== "PGRST202") {
    throw new Error(`ANW is on, but its enable hook failed: ${hook.error.message}`);
  }
  return "enabled";
}

/** KEY=value lines of a dotenv file. */
async function readEnvFile(path: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const f = Bun.file(path);
  if (!(await f.exists())) return out;
  for (const line of (await f.text()).split("\n")) {
    const m = /^([A-Z_][A-Z0-9_]*)="?(.*?)"?$/.exec(line.trim());
    if (m) out[m[1]] = m[2];
  }
  return out;
}

async function connection(
  local: boolean,
  root: string,
): Promise<{ url: string; key: string; where: string }> {
  if (local) {
    const status = Bun.spawnSync(["supabase", "status", "-o", "env", "--workdir", root], {
      cwd: "/",
    });
    const env: Record<string, string> = {};
    for (const line of status.stdout.toString().split("\n")) {
      const m = /^([A-Z_]+)="?(.*?)"?$/.exec(line.trim());
      if (m) env[m[1]] = m[2];
    }
    if (!env.API_URL || !(env.SERVICE_ROLE_KEY || env.SECRET_KEY)) {
      throw new Error("The local stack isn't running. Run `bun run local:up`.");
    }
    return {
      url: env.API_URL,
      key: env.SERVICE_ROLE_KEY || env.SECRET_KEY,
      where: "the LOCAL stack",
    };
  }
  // Names Bun never loads from .env.local, so a local-mode .env.local can't
  // slip a local URL in beside the cloud key.
  const parked = await readEnvFile(`${root}/.env.cloud.local`);
  const url =
    process.env.MODUO_PROD_SUPABASE_URL || parked.MODUO_SUPABASE_URL || parked.PUBLIC_SUPABASE_URL;
  const key = process.env.MODUO_PROD_SERVICE_ROLE_KEY;
  if (!url) {
    throw new Error("No cloud URL: set MODUO_PROD_SUPABASE_URL (or keep .env.cloud.local).");
  }
  if (/\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(url)) {
    throw new Error(`${url} is a local address: use --local for the local stack.`);
  }
  if (!key) {
    throw new Error("Set MODUO_PROD_SERVICE_ROLE_KEY in the environment for this one command.");
  }
  return { url, key, where: `PRODUCTION (${url})` };
}

async function askYes(question: string): Promise<boolean> {
  process.stdout.write(`${question} Type "yes" to go on: `);
  for await (const line of console) return line.trim() === "yes";
  return false;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const mode = args[0];
  const workspaceId = args[1];
  const noteAt = args.indexOf("--note");
  const noteArg = noteAt >= 0 ? args[noteAt + 1] : undefined;
  const note = noteArg && !noteArg.startsWith("--") ? noteArg : undefined;
  if ((mode !== "on" && mode !== "off") || !workspaceId) {
    console.error(
      "Usage: bun scripts/anw/enable.ts on|off <workspace-id> [--note <text>] [--local]",
    );
    process.exit(2);
  }
  try {
    const { createClient } = await import("@supabase/supabase-js");
    const { url, key, where } = await connection(
      args.includes("--local"),
      `${import.meta.dir}/../..`,
    );
    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const result = await switchAnw({
      client,
      workspaceId,
      on: mode === "on",
      note,
      confirm: (q) => askYes(`[${where}] ${q}`),
    });
    console.log(result === "cancelled" ? "Nothing changed." : `ANW ${result}.`);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
